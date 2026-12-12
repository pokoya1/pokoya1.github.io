// addons/arms/depth.js - Crossing depth order (front-arm designation, auto hold while overlapped).
const Crossing = (() => {
  const order={R:['L','R'],L:['R','L']};
  const targets={R:[540,500],L:[540,500]};
  const cell=8;
  class Depth {
    constructor(){this.front='R';this.intent='R';this.mode='auto';}
    resolve(clear){
      const wanted=this.mode==='auto'?this.intent:this.mode;
      if(wanted!==this.front&&(this.mode!=='auto'||clear()))this.front=wanted;
      return order[this.front];
    }
  }
  class Actor extends Bilateral.Actor {
    constructor(newCanvas,...assets){
      super(newCanvas,...assets);
      this.crossDepth=new Depth();
      this.order=order.R;
      this.probe=newCanvas(1,1);
      this.rest={};
      this.handOverlay=newCanvas(1,1);this.handStencil=newCanvas(1,1);
      for(const layer of Object.values(this.layers)){
        layer.sleeve.partTile=newCanvas(1,1);
        layer.sleeve.partCtx=layer.sleeve.partTile.getContext('2d');
      }
      for(const id of Bilateral.ids){
        const d=this.d.upper,sp=d['handwear-'+id.toLowerCase()],im=this.images.get(sp.src);
        const visible=newCanvas(im.width,im.height),ctx=visible.getContext('2d');
        ctx.drawImage(im,0,0);
        ctx.globalCompositeOperation='destination-out';
        for(const item of [d.topwear,d.legwear,d.bottomwear]){
          ctx.drawImage(this.images.get(item.src),item.x-sp.x,item.y-sp.y);
        }
        this.rest[id]={canvas:visible,x:sp.x,y:sp.y,flip:false};
        if(id==='R'){
          const reflected=newCanvas(im.width,im.height),mirror=reflected.getContext('2d');
          mirror.setTransform(-1,0,0,1,im.width,0);mirror.drawImage(visible,0,0);
          this.rest[id].mask={canvas:reflected,x:Bilateral.arms.L.point([sp.x+im.width,sp.y])[0],y:sp.y};
        }else this.rest[id].mask=this.rest[id];
      }
    }
    silhouette(id){
      const pose=this.arms[id],cfg=Bilateral.arms[id];
      if(Bilateral.neutral(id,pose))return this.rest[id];
      const art=this.layers[id].sleeve,{x,y}=cfg.mesh.raster(art,pose);
      const flip=id==='L';
      return {canvas:art.tile,x:flip?cfg.point([x+art.tile.width,y])[0]:x,y,flip};
    }
    separated(){
      const a=this.silhouette('L'),b=this.silhouette('R');
      // One cell of clearance around both silhouettes avoids switching at a grazing contact.
      const x=Math.floor(Math.max(a.x,b.x)/cell)-1,y=Math.floor(Math.max(a.y,b.y)/cell)-1;
      const w=Math.ceil(Math.min(a.x+a.canvas.width,b.x+b.canvas.width)/cell)-x+1;
      const h=Math.ceil(Math.min(a.y+a.canvas.height,b.y+b.canvas.height)/cell)-y+1;
      if(w<2||h<2)return true;
      const ctx=this.clean(this.probe,w,h);
      const samples=part=>{
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
        ctx.setTransform((part.flip?-1:1)/cell,0,0,1/cell,(part.x+(part.flip?part.canvas.width:0))/cell-x,part.y/cell-y);
        ctx.drawImage(part.canvas,0,0);
        return ctx.getImageData(0,0,w,h).data;
      };
      const left=samples(a),right=samples(b);
      for(let row=0;row<h;row++)for(let col=0;col<w;col++){
        if(left[4*(row*w+col)+3]<4)continue;
        for(let j=Math.max(0,row-1);j<=Math.min(h-1,row+1);j++){
          for(let i=Math.max(0,col-1);i<=Math.min(w-1,col+1);i++){
            if(right[4*(j*w+i)+3]>=4)return false;
          }
        }
      }
      return true;
    }
    paintArms(poses,t,opt,face){
      this.arms=poses;
      this.order=this.crossDepth.resolve(()=>{
        if(this.checked?.L!==poses.L||this.checked?.R!==poses.R){
          this.checked={...poses,clear:this.separated()};
        }
        return this.checked.clear;
      });
      // When hands reach across the chest, fingertips can rest on the
      // opposite upper sleeves while the forearms still have a clear order.
      const coverage=id=>{
        const [x,y]=poses[id].wrist,unit=n=>Math.min(1,Math.max(0,n));
        return unit((x-475)/38)*unit((y-360)/55)*unit((700-y)/60);
      };
      this.chestContact=coverage('L')*coverage('R');
      for(const id of this.order){
        this.layers[id].sleeve.part=this.chestContact>0?(id===this.order[1]?'upper':'hand'):null;
      }
      return super.paintArms(poses,t,opt,face);
    }
    drawClothing(s,p){
      super.drawClothing(s,p);
      if(this.chestContact<=0)return;
      const [rear,front]=this.order;
      const back=this.layers[rear],near=this.layers[front],cfg=Bilateral.arms[front];
      const [bx,by]=back.origin,[fx,fy]=near.origin;
      const mirrorX=Bilateral.arms.L.point([0,0])[0];
      const w=back.masked.width,h=back.masked.height;
      const hand=this.clean(this.handStencil,w,h);
      hand.drawImage(back.masked,0,0);
      hand.globalCompositeOperation='destination-in';hand.drawImage(back.sleeve.partTile,0,0);
      hand.globalCompositeOperation='source-over';
      const c=this.clean(this.handOverlay,near.masked.width,near.masked.height);
      c.drawImage(near.sleeve.partTile,0,0);
      c.globalCompositeOperation='source-in';
      c.save();c.globalAlpha=this.chestContact;
      c.setTransform(-1,0,0,1,mirrorX-bx-fx,by-fy);
      c.drawImage(this.handStencil,0,0);c.restore();c.globalCompositeOperation='source-over';
      this.place(p,cfg,this.handOverlay,fx,fy);
    }
    // A resting arm is drawn under the jacket by RC04. Where that exposed
    // sleeve is in front, remove its silhouette only from the moving rear arm.
    maskRestingFront(c,id,x,y){
      const front=this.order[1];
      if(id===front||!Bilateral.neutral(front,this.arms[front]))return;
      const rest=this.rest[front].mask;
      c.save();c.setTransform(1,0,0,1,0,0);c.globalCompositeOperation='destination-out';
      c.drawImage(rest.canvas,rest.x-x,rest.y-y);
      c.restore();
    }
  }
  return {Depth,Actor,targets,order};
})();
