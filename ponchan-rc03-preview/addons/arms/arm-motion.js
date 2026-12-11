// addons/arms/arm-motion.js - Comfort / Wrist / Raise factories.
function createComfort(Arm) {
  const [sx,sy]=Arm.shoulder, a=Arm.upper,b=Arm.fore, deg=Math.PI/180;
  const {ease,clamp}=PawnMotion;
  const cache=new WeakMap();
  const upperLimit=bend=>(185-23*ease((bend/deg-38)/72))*deg;
  function fromAngles(upper,bend){
    const r=Math.sqrt(a*a+b*b+2*a*b*Math.cos(bend));
    const alpha=Math.acos(clamp((a*a+r*r-b*b)/(2*a*r),-1,1));
    const angle=upper-alpha;
    return Arm.solve([sx+r*Math.cos(angle),sy+r*Math.sin(angle)],angle,Infinity);
  }
  function apply(raw){
    if(cache.has(raw))return cache.get(raw);
    // Favor a forward reach along the chest. Keep raised reaches outside the fringe.
    const x=Math.min(raw.wrist[0],572);
    const y=Math.max(raw.wrist[1],245+185*ease((x-145)/210));
    const distance=Math.hypot(x-sx,y-sy);
    const dir=Math.atan2(y-sy,x-sx);
    const angle=dir < -Math.PI/2 ? dir+2*Math.PI : dir;
    const r=clamp(distance,131,Arm.max);
    const alpha=Math.acos(clamp((a*a+r*r-b*b)/(2*a*r),-1,1));
    const bend=Math.PI-Math.acos(clamp((a*a+b*b-r*r)/(2*a*b),-1,1));
    // A nearly extended arm can rise farther than a bent, dangling arm.
    const upperMax=upperLimit(bend);
    const upper=clamp(angle+alpha,60*deg,upperMax);
    const corrected=upper-alpha;
    const result=Arm.solve([sx+r*Math.cos(corrected),sy+r*Math.sin(corrected)],corrected,Infinity);
    const pose={...result,target:raw.target,angle:raw.angle,turning:raw.turning,
      radial:Arm.distance(result.wrist,raw.wrist)>1?'姿勢の制限':raw.radial};
    cache.set(raw,pose);return pose;
  }
  function heading(p){
    const v=Math.atan2(p.elbow[1]-sy,p.elbow[0]-sx);
    return v<0?v+2*Math.PI:v;
  }
  function move(raw,prior,seconds){
    const desired=apply(raw);
    if(!prior||Arm.distance(desired.wrist,prior.wrist)<.02)return desired;
    const t=clamp(seconds,0,.05), cap=128*deg*t;
    const upper=heading(prior),fold=prior.bend*deg;
    const bend=fold+clamp(desired.bend*deg-fold,-cap*1.2,cap*1.2);
    const next=clamp(upper+clamp(heading(desired)-upper,-cap,cap),60*deg,upperLimit(bend));
    return {...fromAngles(next,bend),target:raw.target,angle:raw.angle,radial:desired.radial,turning:true};
  }
  return {apply,move};
}
const Comfort=createComfort(Arm);

// Screen-plane wrist articulation. Elbow and wrist positions are supplied by IK.
function createWrist(Arm) {
  const {clamp,ease}=PawnMotion;
  const deg=Math.PI/180,limit=24;
  const toAngle=p=>Math.atan2(p.wrist[1]-p.elbow[1],p.wrist[0]-p.elbow[0]);
  function next(p,previous,seconds,mode,manual=0){
    const heading=toAngle(p);
    
    const dt=clamp(seconds,0,.05);
    const turn=previous?Math.atan2(Math.sin(heading-previous.heading),Math.cos(heading-previous.heading)):0;
    const v=previous?.velocity??0;
    const filtered=mode==='auto'?(dt?v+(clamp(turn/dt/deg,-250,250)-v)*(1-Math.exp(-dt/.12)):v):0;
    const velocity=Math.abs(filtered)<.08?0:filtered;
    const rest=ease(Arm.distance(p.wrist,Arm.neutral)/95);
    const inFront=ease((p.wrist[0]-365)/150)*ease((p.bend-35)/94);
    const outside=ease((315-p.wrist[0])/155)*ease((p.bend-28)/62);
    const desired=clamp(mode==='manual'?manual:mode==='locked'?0:rest*(14*inFront-7*outside)-.10*velocity,-limit,limit);
    const old=previous?.bend??desired;
    const blend=dt?old+(desired-old)*(1-Math.exp(-dt/.095)):old;
    return {heading,velocity,bend:Math.abs(blend-desired)<.04?desired:blend,goal:desired};
  }
  return {next,limit};
}
const Wrist=createWrist(Arm);

function createRaise(Arm,Comfort) {
  const [sx,sy]=Arm.shoulder, a=Arm.upper, b=Arm.fore, deg=Math.PI/180;
  const {ease,clamp,mix}=PawnMotion;
  const heading=p=>{const [x,y]=p.fullElbow||p.elbow;const v=Math.atan2(y-sy,x-sx);return v<0?v+2*Math.PI:v;};
  const absAngle=(x,y)=>{const d=Math.atan2(y-sy,x-sx);return d<0?d+2*Math.PI:d;};
  const extension=Arm.max;
  const at=[sx,sy-extension], side=[sx-extension,sy];
  function project(x,y,axis,scale){
    if(scale===1)return [x,y];
    const shift=((x-sx)*axis[0]+(y-sy)*axis[1])*(scale-1);
    return [x+axis[0]*shift,y+axis[1]*shift];
  }
  function forward(upper,fold,scale,raw){
    const r=Math.sqrt(a*a+b*b+2*a*b*Math.cos(fold));
    const alpha=Math.acos(clamp((a*a+r*r-b*b)/(2*a*r),-1,1));
    const d=upper-alpha,axis=[Math.cos(d),Math.sin(d)];
    const p=Arm.solve([sx+r*axis[0],sy+r*axis[1]],d,Infinity);
    const wrist=project(...p.wrist,axis,scale),elbow=project(...p.elbow,axis,scale);
    const altered=Arm.distance(wrist,raw.target)>1;
    return {...p,fullElbow:p.elbow,fullWrist:p.wrist,elbow,wrist,axis,scale,
      target:raw.target,angle:raw.angle,turning:raw.turning,
      raisedFront:ease((upper/deg-217)/38),radial:altered?(raw.radial||'姿勢の制限'):''};
  }
  function desired(raw){
    const ordinary=Comfort.apply(raw);
    const [x,y]=raw.target,span=Arm.distance(raw.target,Arm.shoulder);
    const lift=ease((310-y)/161)*ease((sx+58-x)/58)*ease((span-205)/102);
    if(lift===0)return ordinary;
    const r=extension;
    const alpha=Math.acos(clamp((a*a+r*r-b*b)/(2*a*r),-1,1));
    const fold=Math.acos(clamp((r*r-a*a-b*b)/(2*a*b),-1,1));
    const reach=clamp(absAngle(x,y),192*deg,270*deg);
    // Apparent shortening along the raised arm simulates a reach in depth
    // and avoids forcing a large in-plane elbow bend at intermediate heights.
    const scale=mix(1,clamp(span/extension,.72,1),lift);
    return forward(mix(heading(ordinary),reach+alpha,lift),mix(ordinary.bend*deg,fold,lift),scale,raw);
  }
  function move(raw,old,seconds){
    const goal=desired(raw);
    if(!old||Arm.distance(goal.wrist,old.wrist)<.02&&Arm.distance(goal.elbow,old.elbow)<.02)return goal;
    const dt=clamp(seconds,0,.10);
    const before=old.speeds||[0,0,0];
    const from=[heading(old),old.bend*deg,old.scale??1];
    const to=[heading(goal),goal.bend*deg,goal.scale??1];
    const caps=[128*deg,154*deg,1],acceleration=[490*deg,600*deg,4.8];
    const speeds=[],values=from.map((position,i)=>{
      const distance=to[i]-position, a=acceleration[i];
      const speed=Math.sign(distance)*Math.min(caps[i],Math.sqrt(2*a*Math.abs(distance)));
      const velocity=before[i]+clamp(speed-before[i],-a*dt,a*dt);
      const advance=velocity*dt;
      if(distance===0||advance*distance>=distance*distance){
        speeds.push(0);return to[i];
      }
      speeds.push(velocity);return position+advance;
    });
    return {...forward(...values,raw),turning:true,speeds};
  }
  return {at,side,move,desired,project};
}
const Raise=createRaise(Arm,Comfort);
