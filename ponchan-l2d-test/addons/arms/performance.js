// addons/arms/performance.js - PerformanceRig: manual/trial motion, torso lean, lateral-reach target selection.
const PerformanceRig = (() => {
  const {clamp,ease}=PawnMotion;

  function armInfluence(poses){
    let lean=0,lift=0;
    for(const id of Bilateral.ids){
      const {Arm:a}=Bilateral.arms[id],p=poses[id], [sx,sy]=a.shoulder;
      const high=ease((sy-p.elbow[1]+10)/240);
      const out=ease((sx-p.wrist[0]-110)/264)*ease((sy+260-p.wrist[1])/210);
      lean+=(id==='L'?1:-1)*Math.max(high,.72*out);
      lift+=high;
    }
    // Use the displayed arms so a clamped drag cannot pull the torso farther.
    return {lean, lift:lift/2};
  }
  function sample(t,opt,poses){
    const state=Integrated.sample(t,opt);
    if(!opt.motion||!opt.follow)return state;
    const {lean,lift}=armInfluence(poses);
    const armLean=.95*lean*opt.follow;
    return {...state,armLean,breath:Math.min(1,state.breath+.12*lift*opt.follow)};
  }
  function stepArm(c,dt,limited){
    const {cfg}=c;
    if(c.dirty||c.raw.turning){
      c.raw=cfg.Arm.solve(c.target,c.raw.angle,dt);
      c.dirty=false;
    }
    if(limited){
      if(c.sampled!==c.raw||c.shown.turning){
        c.shown=cfg.Raise.move(c.raw,c.shown,dt);
        c.sampled=c.raw;
      }
    }else c.shown=c.raw;
    const old=c.hand,hand=cfg.Wrist.next(c.shown,old,dt,c.mode,c.manual);
    c.hand=hand;
    c.wristActive=Math.abs(hand.velocity)>.08||Math.abs(hand.goal-hand.bend)>.04;
    if(c.pose.base!==c.shown||c.pose.wristBend!==hand.bend){
      c.pose={...c.shown,wristBend:hand.bend,base:c.shown};
    }
  }
  function home(id){
    const cfg=Bilateral.arms[id],raw=cfg.Arm.home();
    return {cfg,raw,shown:raw,target:raw.target,dirty:false,mode:'auto',manual:0,hand:null,pose:raw};
  }
  function target(c,goal){
    c.target=goal;c.dirty=false;
    c.raw=c.cfg.Arm.solve(goal,c.raw.angle,Infinity);
  }

  function trial(seed){
    // A seeded sequence can be replayed in the demo and in regression checks.
    let state=seed>>>0;
    function random(){
      state=(Math.imul(1664525,state)+1013904223)>>>0;
      return state/4294967296;
    }
    let index=0;
    const choices=['neutral','side','chest','extend','above','high'];
    function next(){
      // Alternate leading arm, with the other arm sometimes holding its pose.
      const id=index++%2?'R':'L',other=id==='R'?'L':'R';
      const targets={[id]:pick(id)};
      if(random()<.45)targets[other]=pick(other);
      return {id,targets,duration:1.45+1.05*random()};
    }
    function pick(id){
      const {Arm:a,Raise:r}=Bilateral.arms[id];
      const key=choices[Math.floor(random()*choices.length)];
      if(key==='above')return r.at;
      if(key==='extend')return r.side;
      const [x,y]=a.poses[key];
      if(key==='neutral')return [x,y];
      const u=random(),v=random();
      if(key==='side'){
        // A short reach near shoulder height can hit the shoulder limit and
        // leave the upper arm raised while the hand hangs below the elbow.
        // Sample longer, slightly lowered diagonal reaches for this gesture.
        const radius=a.max*(.978+.022*u);
        const angle=(148+22*v)*Math.PI/180;
        return [a.shoulder[0]+radius*Math.cos(angle),a.shoulder[1]+radius*Math.sin(angle)];
      }
      return [x+(u-.5)*58,y+(v-.5)*76];
    }
    return {next};
  }
  return {sample,stepArm,home,target,trial};
})();
