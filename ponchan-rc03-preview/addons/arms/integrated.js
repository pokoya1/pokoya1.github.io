// addons/arms/integrated.js - Integrated actor (face state), Stage camera, Sequence clip.
const Integrated = (() => {
  const model=window.PAWN_MODEL, {pose:rigPose,transform}=window.PawnRig;
  const {curve,clamp,ease,hair,isolated,neutral}=window.PawnMotion;
  const artboard={x:-180,y:-190,width:1384,height:1384};
  const rig={...model.rig,body:{...model.rig.body,leanMax:3.8}};
  const d={...model,rig};
  function inverse([a,b,c,d,x,y]){
    const det=a*d-b*c;
    return [d/det,-b/det,-c/det,a/det,(c*y-d*x)/det,(b*x-a*y)/det];
  }
  function bodyAt(t,{motion,follow}){
    if(!motion)return {roll:0,nod:0,breath:0,shoulder:0};
    t=Math.max(0,t);
    const u=t%8;
    const roll=curve([[0,0],[1.55,-3.8],[3.4,-3.8],[5.45,3.7],[6.7,3.7],[8,0]],u);
    const nod=PawnMotion.pulse(u,3.25,1.25)*.78;
    const breath=(1-Math.cos(t*2*Math.PI/4))*.38*follow;
    return {roll,nod,breath,shoulder:clamp(roll/3.8*follow,-1,1)};
  }
  function sample(t,opt){
    const b=bodyAt(t,opt);
    const brow=opt.face==='smile'?'raised':opt.face==='focus'?'focus':'neutral';
    return {...neutral(),...b,...hair(b,delay=>bodyAt(t-delay,opt),rig),
      gaze:opt.gaze,brow,browTarget:brow,browMix:1,
      smile:opt.face==='smile'&&opt.gaze==='center',
      eye:opt.blink?isolated(t,'eyes',rig).eye:0,
      mouth:opt.talk?isolated(t,'mouth',rig).mouth:opt.face==='smile'?.35:0};
  }
  function sameNeutral(p){
    return !p.wristBend&&Arm.distance(p.wrist,Arm.neutral)<1e-6&&Arm.distance(p.elbow,Arm.restElbow)<1e-6;
  }
  class Actor extends PawnRenderer {
    constructor(newCanvas,images,armArt,torsoMask){
      super(newCanvas(artboard.width,artboard.height),d);
      this.images=images;
      this.rig={...this.rig,camera:artboard};
      // The sleeve's fixed matte maps to precisely the same body coordinates
      // as RC04's moving clothes. The live neck is composited separately.
      this.sleeve=Sleeve.prepare({arm:armArt,mask:torsoMask,head:torsoMask,base:torsoMask},newCanvas,{liveHead:true});
      this.masked=newCanvas(1,1);
      this.raisedTile=newCanvas(1,1);
      this.legs=new Set([d.upper.legwear,d.upper.bottomwear]);
    }
    sprite(s){
      if(this.legs.has(s)){this.withMatrix(this.scene.body,()=>super.sprite(s));return;}
      super.sprite(s);
    }
    modelPose(s){return this.scene=rigPose(s,this.rig);}
    drawArms(s,p){
      if(sameNeutral(this.arm)){super.drawArms(s,p);return;}
      this.withMatrix(p.body,()=>this.sprite(this.d.upper['handwear-l']));
    }
    drawClothing(s,p){
      super.drawClothing(s,p);
      if(sameNeutral(this.arm))return;
      const art=this.sleeve, {x,y}=Sleeve.raster(art,this.arm);
      const c=this.masked.getContext('2d'),{width,height}=art.tile;
      if(this.masked.width!==width||this.masked.height!==height){this.masked.width=width;this.masked.height=height;}
      c.setTransform(1,0,0,1,0,0);
      c.clearRect(0,0,width,height);
      c.drawImage(art.tile,0,0);
      // Subtract the neck in sleeve-local coordinates, then let RC04 paint
      // the face and fringe over the sleeve in its normal render pass.
      c.save();c.globalCompositeOperation='destination-out';c.translate(-x,-y);c.transform(...inverse(p.body));
      const stage=this.ctx;this.ctx=c;
      try{super.drawNeck(s,p);}finally{this.ctx=stage;c.restore();}
      this.armTileOrigin=[x,y];
      this.withMatrix(p.body,()=>this.ctx.drawImage(this.masked,x,y));
    }
    drawFrontModel(s,p,mouth,frame){
      const weight=this.arm.raisedFront||0;
      if(weight<.002||sameNeutral(this.arm))return;
      const [x,y]=this.armTileOrigin, tile=this.raisedTile;
      const {width,height}=this.masked;
      if(tile.width!==width||tile.height!==height){tile.width=width;tile.height=height;}
      const c=tile.getContext('2d');
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,width,height);
      c.save();c.translate(-x,-y);c.transform(...inverse(p.body));
      const stage=this.ctx;this.ctx=c;
      try{this.drawHeadLayers(s,p,mouth,frame);}finally{this.ctx=stage;c.restore();}
      c.save();c.globalCompositeOperation='source-in';c.drawImage(this.masked,0,0);c.restore();
      if(weight<.999){
        const [sx,sy]=Arm.shoulder,[ex,ey]=this.arm.elbow;
        const norm=Math.hypot(ex-sx,ey-sy),ux=(ex-sx)/norm,uy=(ey-sy)/norm;
        const gate=540-600*weight;
        const g=c.createLinearGradient(sx-x+ux*(gate-11),sy-y+uy*(gate-11),sx-x+ux*(gate+11),sy-y+uy*(gate+11));
        g.addColorStop(0,'transparent');g.addColorStop(1,'#000');
        c.save();c.globalCompositeOperation='destination-in';c.fillStyle=g;c.fillRect(0,0,width,height);c.restore();
      }
      this.withMatrix(p.body,()=>{this.ctx.drawImage(tile,x,y);});
    }
    drawEyes(eyes,s,frame){
      if(!s.smile||frame===0){super.drawEyes(eyes);return;}
      const c=this.ctx, blink=ease(frame/6);
      if(blink===1){super.drawEyes(this.d.frames[s.gaze][frame]);return;}
      c.save();c.globalAlpha=1-blink;super.drawEyes(eyes);
      c.globalAlpha=blink;super.drawEyes(this.d.frames[s.gaze][frame]);c.restore();
    }
    paint(arm,t,opt){
      this.arm=arm;this.face=sample(t,opt);
      this.render(this.face);
      return this.scene;
    }
  }
  return {Actor,artboard,inverse,transform,sample,rig,pose:s=>rigPose(s,rig)};
})();

// A shared fit transform handles both the backing-store size and letterboxing.
const Stage = (() => {
  const views = {wide:[-223,-220,1467,1290], near:[-65,-180,1151,1100]};
  function camera(w,h,name) {
    const [x,y,width,height]=views[name], scale=Math.min(w/width,h/height);
    return {scale, tx:(w-width*scale)/2-x*scale, ty:(h-height*scale)/2-y*scale};
  }
  const toModel=(v,x,y)=>[(x-v.tx)/v.scale,(y-v.ty)/v.scale];
  function paint(c,actor,p,view,showRange,wire=false,targetVisible=true) {
    const {width:w,height:h}=c.canvas, v=camera(w,h,view);
    c.setTransform(1,0,0,1,0,0); c.fillStyle='#faf6ef';c.fillRect(0,0,w,h);
    c.setTransform(v.scale,0,0,v.scale,v.tx,v.ty);
    if(actor){
      const b=Integrated.artboard;
      c.drawImage(actor.canvas,b.x,b.y);
      c.transform(...actor.scene.body);
    }
    const unit=views[view][2]/1000;
    function circle(pt,r,fill,stroke='',width=1){
      c.beginPath();c.arc(...pt,r*unit,0,Math.PI*2);
      if(fill){c.fillStyle=fill;c.fill();}
      if(stroke){c.strokeStyle=stroke;c.lineWidth=width*unit;c.stroke();}
    }
    function line(points,color,width){
      c.beginPath();points.forEach((pt,i)=>i?c.lineTo(...pt):c.moveTo(...pt));
      c.strokeStyle=color;c.lineWidth=width*unit;c.stroke();
    }
    c.lineCap='round';c.lineJoin='round';
    for(const id of actor?.order||Bilateral.ids){
      const cfg=Bilateral.arms[id],pose=p.poses[id],selected=id===p.active;
      const [s,e,a,t]=[cfg.Arm.shoulder,pose.elbow,pose.wrist,pose.target].map(cfg.point);
      const color=id==='R'?'#175d58':'#414c86';
      if(selected&&showRange){
        c.setLineDash([6*unit,9*unit]);
        for(const r of [cfg.Arm.min,cfg.Arm.max])circle(s,r/unit,null,color,1.6);
        c.setLineDash([]);
      }
      if(wire||!actor){
        line([s,e,a],'#fff',12);line([s,e,a],color,6);
        for(const q of [s,e,a])circle(q,selected?10:7,color,'#fff',3);
      }
      if(selected&&targetVisible&&Arm.distance(a,t)>3){
        c.setLineDash([7*unit,7*unit]);line([a,t],'#794d35',2);c.setLineDash([]);
        circle(t,10,null,'#86412b',3);
      }
    }
    c.setTransform(1,0,0,1,0,0);
  }
  return {camera,toModel,paint};
})();

const Sequence = (() => {
  const {curve, ease}=PawnMotion;
  // Positions are in RC04 body coordinates. The right elbow uses the same
  // fixed bend side as direct manipulation.
  const keys=[
    [0,229,806],[.45,229,806],[1.35,302,693],[2.5,512,450],[3.2,512,450],
    [4.0,456,554],[4.75,343,646],[5.5,207,602],[6.25,65,470],[6.95,65,470],
    [7.65,112,602],[8.4,163,701],[9.35,229,806],[9.8,229,806]
  ];
  const xKeys=keys.map(([t,x])=>[t,x]),yKeys=keys.map(([t,,y])=>[t,y]);
  const center=Arm.shoulder;
  const angle=([x,y])=>Math.atan2(y-center[1],x-center[0]);
  function at(t){
    const goal=[curve(xKeys,t),curve(yKeys,t)];
    return solve(goal);
  }
  function solve(goal){return Arm.solve(goal,angle(goal),Infinity);}
  function transition(from,to){
    const a=angle(from), b=angle(to);
    const rotation=Math.atan2(Math.sin(b-a),Math.cos(b-a));
    const r=Arm.distance(from,center),end=Arm.distance(to,center);
    const duration=Math.max(.55,Math.abs(rotation)*.42,Arm.distance(from,to)/410);
    return {duration,at(time){
      if(time<=0)return solve(from);
      if(time>=duration)return solve(to);
      const w=ease(time/duration),theta=a+rotation*w, radius=r+(end-r)*w;
      return solve([center[0]+radius*Math.cos(theta),center[1]+radius*Math.sin(theta)]);
    }};
  }
  return {at,transition,duration:keys[keys.length-1][0]};
})();

// Front-facing right arm, in RC04 body coordinates. These are drawing limits
// for this character, not human joint measurements.
