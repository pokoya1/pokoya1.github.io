/* Canvas renderer: no motion timing, no image selection for neck/body. */
(function(root){
  'use strict';
  const {pose,neckRow}=root.PawnRig;
  const {clamp,mix,ease}=root.PawnMotion;
  const loadImage=async path=>{
    const i=new Image();
    // load event fallback is used where decode() is not implemented.
    await new Promise((resolve,reject)=>{
      i.onload=resolve;
      i.onerror=()=>reject(new Error('画像を読み込めません: '+path));
      i.src=path;
    });
    return i;
  };
  class Renderer {
    constructor(canvas,d){
      this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:true});this.d=d;this.images=new Map();
      this.rig=d.rig;this.full=false;this.diagnostics=false;this.hairBuffers={};
    }
    async load(){
      const paths=new Set();
      function visit(v){
        if(typeof v==='string'&&v.endsWith('.png'))paths.add(v);
        else if(v&&typeof v==='object')Object.values(v).forEach(visit);
      }
      visit(this.d);
      await Promise.all([...paths].map(async p=>this.images.set(p,await loadImage(p))));
      return paths.size;
    }
    sprite(s){this.ctx.drawImage(this.images.get(s.src),s.x,s.y);}
    withMatrix(m,draw){const c=this.ctx;c.save();c.transform(...m);draw();c.restore();}
    headSpace(p,draw){
      const a=this.d.alignment;
      this.withMatrix(p.head,()=>{const c=this.ctx;c.translate(a.tx,a.ty);c.scale(a.scale,a.scale);draw();});
    }
    // Draw contiguous cropped strips; all adjacent strips share the same
    // rounded destination y, preventing geometric gaps between strips.
    strips(sprite,step,row,centerX,sx=1,c=this.ctx){
      const im=this.images.get(sprite.src);
      const x=sprite.x,y=sprite.y,ww=im.width;let sy=0;
      while(sy<im.height){
        const sy2=Math.min(im.height,sy+step),a=row(y+sy),b=row(y+sy2);
        const y0=Math.round(a[1]),y1=Math.round(b[1]);
        if(y1>y0){
          const dy=y1-y0,sh=sy2-sy;
          const left0=a[0]+(x-centerX)*sx,left1=b[0]+(x-centerX)*sx;
          c.save();c.transform(sx,0,(left1-left0)/dy,1,left0,y0);
          c.drawImage(im,0,sy,ww,sh,0,0,ww,dy);c.restore();
        }
        sy=sy2;
      }
    }
    drawNeck(s,p){
      const neck=this.d.upper.neck,rig=this.rig;
      // One exact texture throughout; at rest no resampling is necessary.
      if(Math.abs(s.roll)+s.nod+s.breath+Math.abs(s.shoulder||0)<1e-8){this.sprite(neck);return;}
      const centerX=rig.neck.top[0],sx=Math.hypot(p.body[0],p.body[1]);
      this.strips(neck,rig.neck.stripPx,y=>neckRow(y,p,rig),centerX,sx);
    }
    drawHair(s,key,dx,dy){
      if(Math.abs(dx)+Math.abs(dy)<1e-6){this.sprite(s);return;}
      const h=this.rig.hair[key],w=y=>ease((y-h.startY)/(h.endY-h.startY));
      // Warp in the unrotated local image, then draw it as one layer.
      // This avoids seams where rotated strip boundaries meet on the stage.
      const im=this.images.get(s.src),pad=16;
      let buf=this.hairBuffers[key];
      if(!buf){
        buf=document.createElement('canvas');buf.width=im.width+2*pad;buf.height=im.height+2*pad;this.hairBuffers[key]=buf;
      }
      const bc=buf.getContext('2d');bc.setTransform(1,0,0,1,0,0);bc.clearRect(0,0,buf.width,buf.height);
      const local={...s,x:pad,y:pad},weight=y=>w(s.y+y-pad);
      this.strips(local,this.rig.hair.stripPx,y=>[pad+dx*weight(y),y+dy*weight(y)],pad,1,bc);
      this.ctx.drawImage(buf,s.x-pad,s.y-pad);
    }
    drawBrows(s){
      const d=this.d,c=this.ctx;
      d.brows.forEach((sp,i)=>{
        const a=d.browPresets[s.brow][i],b=d.browPresets[s.browTarget][i],im=this.images.get(sp.src);
        const dy=mix(a[0],b[0],s.browMix),deg=mix(a[1],b[1],s.browMix);
        c.save();c.translate(sp.x+im.width/2,sp.y+im.height/2+dy);c.rotate(deg*Math.PI/180);
        c.drawImage(im,-im.width/2,-im.height/2);c.restore();
      });
    }
    modelPose(s){return pose(s,this.rig);}
    drawRear(s,p){
      this.headSpace(p,()=>this.drawHair(this.d.motion.back,'back',s.backX,s.backY));
    }
    drawArms(s,p){
      this.withMatrix(p.body,()=>{this.sprite(this.d.upper['handwear-l']);this.sprite(this.d.upper['handwear-r']);});
    }
    drawClothing(s,p){this.withMatrix(p.body,()=>this.sprite(this.d.upper.topwear));}
    drawFront(s,p){
      const d=this.d;
      const neutralBrow=(s.brow==='neutral'&&s.browTarget==='neutral')||(s.browTarget==='neutral'&&s.browMix===1);
      if(neutralBrow&&Math.abs(s.frontX)+Math.abs(s.frontY)<1e-6)this.sprite(d.neutralTop);
      else{this.drawBrows(s);this.drawHair(d.top,'front',s.frontX,s.frontY);}
    }
    drawFrontModel(s,p){}
    render(s){
      const c=this.ctx,d=this.d,p=this.modelPose(s);
      const camera=this.full?{x:0,y:0,width:1024,height:1024}:this.rig.camera;
      const scale=Math.min(this.canvas.width/camera.width,this.canvas.height/camera.height);
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,this.canvas.width,this.canvas.height);
      c.save();c.translate((this.canvas.width-camera.width*scale)/2,(this.canvas.height-camera.height*scale)/2);
      c.scale(scale,scale);c.translate(-camera.x,-camera.y);
      this.drawRear(s,p);
      this.drawArms(s,p);
      this.sprite(d.upper.bottomwear);this.sprite(d.upper.legwear);
      this.drawNeck(s,p);
      this.drawClothing(s,p);
      const mouth=s.mouth<.22?'rest':s.mouth<.64?'small':'wide';
      const frame=Math.round(clamp(s.eye,0,12));
      this.headSpace(p,()=>{
        this.sprite(d.motion.face);this.sprite(d.mouth[mouth]);
        const eyes=s.smile?d.smile:d.frames[s.gaze][frame];
        eyes.forEach((path,i)=>c.drawImage(this.images.get(path),...d.rects[i]));
        this.drawFront(s,p);
      });
      this.drawFrontModel(s,p);
      if(this.diagnostics){
        c.save();c.lineWidth=1.5;c.strokeStyle='#0a825a';c.beginPath();c.moveTo(...p.base);c.lineTo(...p.top);c.stroke();
        for(const [pt,color] of [[p.base,'#08a36d'],[p.top,'#ee7046']]){
          c.fillStyle=color;c.beginPath();c.arc(...pt,3.3,0,Math.PI*2);c.fill();
        }c.restore();
      }
      c.restore();
      return {mouth,frame,neckAngle:p.neckAngle,headAngle:p.roll,top:p.top,base:p.base};
    }
  }
  root.PawnRenderer=Renderer;
})(typeof window!=='undefined'?window:globalThis);
