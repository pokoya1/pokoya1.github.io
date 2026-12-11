// addons/arms/bilateral.js - Bilateral actor: both arms, left arm mirrored about x=510.25.
const Bilateral = (() => {
  // Evaluate both arms in outward-left coordinates. The left reflection is
  // centered at x=510.25 so RC04's measured shoulder maps exactly to the rig.
  const mirrorX=1020.5;
  const mirror=[-1,0,0,1,mirrorX,0],identity=[1,0,0,1,0,0];
  const reflect=([x,y])=>[mirrorX-x,y];
  const leftArm=createArm(reflect([631,400]),reflect([716.5,610]),reflect([794,806]));
  const leftComfort=createComfort(leftArm),leftRaise=createRaise(leftArm,leftComfort);
  const leftOrigin=[mirrorX-583-292,359];
  const arms={
    R:{Arm,Raise,Wrist,mesh:Sleeve,map:identity,point:p=>p},
    L:{Arm:leftArm,Raise:leftRaise,Wrist:createWrist(leftArm),
      mesh:createSleeve(leftArm,leftOrigin,leftRaise.project),map:mirror,point:reflect}
  };
  const ids=['L','R'];
  function flipped(source,canvas,translate=source.width){
    const out=canvas(source.width,source.height),c=out.getContext('2d');
    c.setTransform(-1,0,0,1,translate,0);c.drawImage(source,0,0);
    return out;
  }
  function neutral(id,p){
    const a=arms[id].Arm;
    return !p.wristBend&&a.distance(p.wrist,a.neutral)<1e-6&&a.distance(p.elbow,a.restElbow)<1e-6;
  }
  class Actor extends Integrated.Actor {
    constructor(newCanvas,images,right,matte,left=images.get('assets/upper_handwear-l_image.png')){
      super(newCanvas,images,right,matte);
      const reflection=flipped(matte,newCanvas,mirrorX);
      this.order=ids;
      this.layers={
        R:{sleeve:this.sleeve,masked:this.masked,over:this.raisedTile},
        L:{sleeve:arms.L.mesh.prepare({arm:flipped(left,newCanvas),mask:reflection,head:reflection,base:reflection},newCanvas,{liveHead:true}),
          masked:newCanvas(1,1),over:newCanvas(1,1)}
      };
    }
    paintArms(poses,t,opt,face=Integrated.sample(t,opt)){
      this.arms=poses;this.face=face;this.render(this.face);return this.scene;
    }
    drawArms(s,p){
      this.withMatrix(p.body,()=>{
        for(const id of ids)if(neutral(id,this.arms[id]))this.sprite(this.d.upper['handwear-'+id.toLowerCase()]);
      });
    }
    drawClothing(s,p){
      this.withMatrix(p.body,()=>this.sprite(this.d.upper.topwear));
      for(const id of this.order){
        const pose=this.arms[id];
        if(neutral(id,pose))continue;
        const cfg=arms[id], layer=this.layers[id],{sleeve,masked}=layer;
        const tile=cfg.mesh.raster(sleeve,pose),{x,y}=tile;
        const {width,height}=sleeve.tile;
        const c=this.clean(masked,width,height);
        c.drawImage(sleeve.tile,0,0);
        c.globalCompositeOperation='destination-out';
        this.maskInWorld(c,p,x,y,cfg,()=>this.drawNeck(s,p));
        this.maskRestingFront(c,id,x,y);
        c.globalCompositeOperation='source-over';
        layer.origin=[x,y];
        this.place(p,cfg,masked,x,y);
      }
    }
    maskRestingFront(){}
    clean(canvas,w,h){
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      const c=canvas.getContext('2d');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,w,h);
      return c;
    }
    maskInWorld(c,p,x,y,cfg,paint){
      c.save();c.translate(-x,-y);c.transform(...cfg.map);c.transform(...Integrated.inverse(p.body));
      const old=this.ctx;this.ctx=c;
      try{paint();}finally{this.ctx=old;c.restore();}
    }
    place(p,cfg,tile,x,y){
      this.withMatrix(p.body,()=>this.withMatrix(cfg.map,()=>this.ctx.drawImage(tile,x,y)));
    }
    drawFrontModel(s,p,mouth,frame){
      for(const id of this.order){
        const pose=this.arms[id],weight=pose.raisedFront||0;
        if(weight<.002||neutral(id,pose))continue;
        const cfg=arms[id],{masked,over,origin:[x,y]}=this.layers[id];
        const {width,height}=masked,c=this.clean(over,width,height);
        this.maskInWorld(c,p,x,y,cfg,()=>this.drawHeadLayers(s,p,mouth,frame));
        c.globalCompositeOperation='source-in';c.drawImage(masked,0,0);
        if(weight<.999){
          const [sx,sy]=cfg.Arm.shoulder,[ex,ey]=pose.elbow;
          const norm=Math.hypot(ex-sx,ey-sy),ux=(ex-sx)/norm,uy=(ey-sy)/norm;
          const gate=540-600*weight;
          const g=c.createLinearGradient(sx-x+ux*(gate-11),sy-y+uy*(gate-11),sx-x+ux*(gate+11),sy-y+uy*(gate+11));
          g.addColorStop(0,'transparent');g.addColorStop(1,'#000');
          c.globalCompositeOperation='destination-in';c.fillStyle=g;c.fillRect(0,0,width,height);
        }
        c.globalCompositeOperation='source-over';
        this.place(p,cfg,over,x,y);
      }
    }
  }
  return {ids,arms,Actor,neutral};
})();

// Work in body coordinates so that breathing and camera zoom cannot change depth.
