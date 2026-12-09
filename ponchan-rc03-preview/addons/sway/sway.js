/* RC03 independent presentation sway. No image/rig edits, DOM or animation loop. */
(function(root){
  'use strict';
  const config=Object.freeze({
    xAmplitude:3.2, yAmplitude:1.4, rollAmplitude:0.8,
    xPeriod:9.1, xSecondaryPeriod:13.7,
    yPeriod:4.9, ySecondaryPeriod:8.3,
    rollPeriod:8.4, rollSecondaryPeriod:12.1,
    pivotX:512,pivotY:365,fadeSeconds:1.1,
    closeup:Object.freeze({x:294,y:-18,width:436,height:406})
  });
  const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
  const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
  const identity=()=>({x:0,y:0,roll:0});
  const wave=(t,p,q,phase)=>.73*Math.sin(t*2*Math.PI/p+phase)+.27*Math.sin(t*2*Math.PI/q-phase);
  // Scene time is provided by RC02; no clock or random state is introduced.
  function sample(t,{strength=1,enabled=true,scene=true}={}){
    if(!enabled||!Number.isFinite(t)||!Number.isFinite(strength)||t<=0||(scene&&t>=30))return identity();
    const fade=ease(t/config.fadeSeconds)*(scene?ease((30-t)/config.fadeSeconds):1);
    const gain=clamp(strength,0,1.5)*fade;
    if(gain===0)return identity();
    return {
      x:config.xAmplitude*gain*wave(t,config.xPeriod,config.xSecondaryPeriod,.3),
      y:config.yAmplitude*gain*wave(t,config.yPeriod,config.ySecondaryPeriod,1.1),
      roll:config.rollAmplitude*gain*wave(t,config.rollPeriod,config.rollSecondaryPeriod,-.4)
    };
  }
  // Transform in model/world coordinates, then apply the fixed viewport.
  function matrix(s,camera,width,height){
    const k=Math.min(width/camera.width,height/camera.height);
    const a=s.roll*Math.PI/180,c=Math.cos(a),n=Math.sin(a),px=config.pivotX,py=config.pivotY;
    const x=(width-camera.width*k)/2-camera.x*k;
    const y=(height-camera.height*k)/2-camera.y*k;
    return [k*c,k*n,-k*n,k*c,
      x+k*(px+s.x-c*px+n*py),y+k*(py+s.y-n*px-c*py)];
  }
  const api={config,identity,sample,matrix};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.PawnSway=api;
})(typeof window!=='undefined'?window:globalThis);
