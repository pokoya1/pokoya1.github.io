(() => {
  const el=id=>document.getElementById(id), canvas=el('board'), ctx=canvas.getContext('2d');
  const motion=el('motion'),follow=el('follow'),gaze=el('gaze'),blink=el('blink'),talk=el('talk');
  const wire=el('wire'),range=el('range'),comfort=el('comfort'),play=el('play');
  const wristMode=el('wristMode'),wristAngle=el('wristAngle'),wristValue=el('wristValue');
  const newCanvas=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;};
  let actor=null, active='R', face='neutral', view='wide', pointer=null;
  let frame=0,last=0,elapsed=0,playing=false,clipTime=0,bridge=null,trial=null;
  const controls=Object.fromEntries(Bilateral.ids.map(id=>[id,PerformanceRig.home(id)]));
  const currentPoses=()=>({L:controls.L.pose,R:controls.R.pose});
  const opts=()=>({face,motion:motion.checked,follow:Number(follow.value)/100,gaze:gaze.value,blink:blink.checked,talk:talk.checked,...(window.FaceControl?FaceControl.opts():{})});
  const body=()=>actor?.scene?.body||[1,0,0,1,0,0];
  function toBody(point,matrix){
    const box=canvas.getBoundingClientRect(),v=Stage.camera(canvas.width,canvas.height,view);
    const world=Stage.toModel(v,(point[0]-box.left)*canvas.width/box.width,(point[1]-box.top)*canvas.height/box.height);
    return Integrated.transform(Integrated.inverse(matrix),...world);
  }
  function input(c,point){c.target=point;c.dirty=true;}
  function settle(c){
    c.dirty=false;c.target=c.raw.target;
    if(c.raw.turning)c.raw={...c.raw,turning:false};
  }
  const depth=new Crossing.Depth();
  function draw(opt=opts(),state){
    const poses=currentPoses();
    if(actor)actor.paintArms(poses,elapsed,opt,state??PerformanceRig.sample(elapsed,opt,poses));
    el('front').textContent=depth.front==='L'?'手前：左腕':'手前：右腕';
    Stage.paint(ctx,actor,{poses,active},view,range.checked,wire.checked);
    const selected=controls[active],p=selected.pose,[x,y]=selected.cfg.point(p.wrist);
    el('status').textContent=p.radial||(p.turning?'追従中':'到達');
    el('coords').textContent=Math.round(x)+' / '+Math.round(y)+'　·　肘 '+p.bend.toFixed(1)+'°';
    wristValue.textContent=Math.round((selected.hand?.bend||0)*(active==='L'?-1:1))+'°';
    play.textContent=playing?'一時停止':clipTime>0&&clipTime<Sequence.duration?'続きから':'再生';
    el('playtime').textContent=clipTime.toFixed(1)+' / '+Sequence.duration.toFixed(1)+' 秒';
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(tick);}
  function tick(now){
    frame=0;
    if(last&&now-last<30){schedule();return;}
    const dt=last?Math.min((now-last)/1000,.1):1/30;
    last=now;
    const opt=opts(),live=opt.motion||opt.blink||opt.talk;
    if(live)elapsed+=dt;
    if(trial){
      trial.remaining-=dt;
      if(trial.remaining<=0)trialStep();
    }else if(bridge){
      bridge.age=Math.min(bridge.path.duration,bridge.age+dt);
      controls.R.raw=bridge.path.at(bridge.age);
      if(bridge.age>=bridge.path.duration)bridge=null;
    }else if(playing){
      clipTime=Math.min(Sequence.duration,clipTime+dt);controls.R.raw=Sequence.at(clipTime);
      if(clipTime>=Sequence.duration)playing=false;
    }
    const state=PerformanceRig.sample(elapsed,opt,currentPoses());
    if(pointer?.screen){
      const c=controls[pointer.arm],matrix=Integrated.pose(state).body;
      const [x,y]=c.cfg.point(toBody(pointer.screen,matrix));
      const target=[x+pointer.grab[0],y+pointer.grab[1]];
      if(Arm.distance(c.target,target)>.005)input(c,target);
    }
    for(const c of Object.values(controls))PerformanceRig.stepArm(c,dt,comfort.checked);
    draw(opt,state);
    if(live||trial||playing||bridge||pointer||Object.values(controls).some(c=>c.raw.turning||c.shown.turning||c.wristActive))schedule();
    else last=0;
  }
  function resize(){
    const box=canvas.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,2);
    const w=Math.max(1,Math.round(box.width*dpr)),h=Math.max(1,Math.round(box.height*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}draw();
  }
  function select(id){
    active=id;
    el('right-arm').setAttribute('aria-pressed',String(id==='R'));
    el('left-arm').setAttribute('aria-pressed',String(id==='L'));
    wristMode.value=controls[id].mode;
    wristAngle.value=controls[id].manual*(id==='L'?-1:1);
    wristAngle.disabled=controls[id].mode!=='manual';
    draw();
  }
  el('right-arm').addEventListener('click',()=>select('R'));
  el('left-arm').addEventListener('click',()=>select('L'));
  function release(){
    const p=pointer;pointer=null;
    if(p&&canvas.hasPointerCapture(p.id))canvas.releasePointerCapture(p.id);
  }
  function stopPlayback(){playing=false;bridge=null;settle(controls.R);}
  function start(restart){
    stopTrial();depth.intent='R';
    if(pointer?.arm==='R')release();
    stopPlayback();
    const c=controls.R;
    if(restart||clipTime>=Sequence.duration)clipTime=0;
    const goal=Sequence.at(clipTime);
    if(Arm.distance(c.shown.wrist,goal.wrist)>.001)bridge={path:Sequence.transition(c.shown.wrist,goal.wrist),age:0};
    playing=true;draw();schedule();
  }
  play.addEventListener('click',()=>{if(playing){stopPlayback();draw();}else start(false);});
  el('restart').addEventListener('click',()=>start(true));
  const trialButton=el('trial');
  function trialStep(){
    const {id,targets,duration}=trial.plan.next();
    depth.intent=id;trial.remaining=duration;
    for(const [arm,goal] of Object.entries(targets))PerformanceRig.target(controls[arm],goal);
  }
  function stopTrial(){
    if(!trial)return;
    trial=null;
    for(const c of Object.values(controls)){
      // Hold the displayed joints when the automatic sequence gives back control.
      const {speeds,...shown}=c.shown;
      c.raw=c.shown={...shown,turning:false};
      c.target=c.raw.target;c.sampled=c.raw;c.dirty=false;
    }
    trialButton.textContent='ランダム試走';trialButton.setAttribute('aria-pressed','false');
    schedule();
  }
  trialButton.addEventListener('click',()=>{
    if(trial){stopTrial();return;}
    release();stopPlayback();
    trial={plan:PerformanceRig.trial(Date.now()),remaining:0};
    trialButton.textContent='試走を停止';trialButton.setAttribute('aria-pressed','true');
    schedule();
  });
  function choose(point){
    let near=34, id=active;
    for(const key of [active,active==='R'?'L':'R']){
      const c=controls[key],d=Arm.distance(c.cfg.point(c.shown.wrist),point);
      if(d<near){id=key;near=d;}
    }
    return {id,near:near<34};
  }
  canvas.addEventListener('pointerdown',ev=>{
    if(pointer||ev.button!==0)return;
    stopTrial();
    const screen=[ev.clientX,ev.clientY],local=toBody(screen,body()),choice=choose(local);
    select(choice.id);
    const selected=controls[active],point=selected.cfg.point(local);
    if(active==='R')stopPlayback();else settle(selected);
    const grab=choice.near?[selected.shown.wrist[0]-point[0],selected.shown.wrist[1]-point[1]]:[0,0];
    canvas.setPointerCapture(ev.pointerId);ev.preventDefault();canvas.focus({preventScroll:true});
    if(!choice.near)depth.intent=active;
    pointer={id:ev.pointerId,arm:active,grab,screen:choice.near?null:screen};
    schedule();
  });
  canvas.addEventListener('pointermove',ev=>{
    if(pointer?.id===ev.pointerId){depth.intent=pointer.arm;pointer.screen=[ev.clientX,ev.clientY];schedule();}
  });
  canvas.addEventListener('pointerup',ev=>{
    if(pointer?.id!==ev.pointerId)return;
    if(pointer.screen){
      const c=controls[pointer.arm],[x,y]=c.cfg.point(toBody([ev.clientX,ev.clientY],body()));
      input(c,[x+pointer.grab[0],y+pointer.grab[1]]);
    }
    release();schedule();
  });
  function cancel(){
    if(!pointer)return;
    settle(controls[pointer.arm]);release();schedule();
  }
  for(const type of ['pointercancel','lostpointercapture'])canvas.addEventListener(type,ev=>{if(pointer?.id===ev.pointerId)cancel();});
  window.addEventListener('blur',cancel);
  function preset(key){
    stopTrial();depth.intent=active;
    const c=controls[active],{Arm:a,Raise:r}=c.cfg;
    if(pointer?.arm===active)release();
    if(active==='R'){stopPlayback();if(key==='neutral')clipTime=0;}
    const goal=key==='above'?r.at:key==='extend'?r.side:a.poses[key];
    PerformanceRig.target(c,goal);schedule();
  }
  document.querySelectorAll('[data-pose]').forEach(b=>b.addEventListener('click',()=>preset(b.dataset.pose)));
  document.querySelectorAll('[data-face]').forEach(b=>b.addEventListener('click',()=>{
    face=b.dataset.face;document.querySelectorAll('[data-face]').forEach(n=>n.setAttribute('aria-pressed',String(n===b)));draw();
  }));
  el('camera').addEventListener('click',ev=>{
    view=view==='wide'?'near':'wide';ev.currentTarget.setAttribute('aria-pressed',String(view==='near'));draw();
  });
  function settings(){el('followValue').textContent=follow.value+'%';follow.disabled=!motion.checked;draw();schedule();}
  for(const control of [motion,gaze,blink,talk,range,wire])control.addEventListener('change',settings);
  follow.addEventListener('input',settings);
  comfort.addEventListener('change',()=>{
    for(const id of Bilateral.ids){const c=controls[id];c.sampled=null;c.shown=comfort.checked?c.cfg.Raise.desired(c.raw):c.raw;}
    schedule();
  });
  el('depth').addEventListener('change',()=>{
    depth.mode=el('depth').value;
    if(depth.mode==='auto')depth.intent=depth.front;
    draw();schedule();
  });
  function both(cross){
    stopTrial();release();stopPlayback();clipTime=0;depth.intent=active;
    for(const id of Bilateral.ids){
      const c=controls[id],a=c.cfg.Arm,goal=cross?Crossing.targets[id]:a.neutral;
      PerformanceRig.target(c,goal);
    }
    schedule();
  }
  el('cross').addEventListener('click',()=>both(true));
  el('uncross').addEventListener('click',()=>both(false));
  function handSettings(){
    const c=controls[active];c.mode=wristMode.value;c.manual=Number(wristAngle.value)*(active==='L'?-1:1);
    wristAngle.disabled=c.mode!=='manual';schedule();
  }
  wristMode.addEventListener('change',handSettings);wristAngle.addEventListener('input',handSettings);
  const arrows={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
  canvas.addEventListener('keydown',ev=>{
    if(ev.key==='Home'){ev.preventDefault();preset('neutral');return;}
    const d=arrows[ev.key];if(!d)return;ev.preventDefault();stopTrial();depth.intent=active;
    if(active==='R')stopPlayback();
    const c=controls[active],step=ev.shiftKey?20:4,[x,y]=c.cfg.point(c.shown.wrist);
    input(c,c.cfg.point([x+step*d[0],y+step*d[1]]));schedule();
  });
  function image(src){
    const img=new Image();
    return new Promise((resolve,reject)=>{img.onload=()=>resolve(img);img.onerror=reject;img.src=src;});
  }
  const loader=new PawnRenderer(newCanvas(1,1),window.PAWN_MODEL);
  Promise.all([loader.load(),image(Sources.arm),image(Sources.torso)]).then(([,tex,matte])=>{
    actor=new Crossing.Actor(newCanvas,loader.images,tex,matte);actor.crossDepth=depth;
    el('loading').hidden=true;settings();
  }).catch(()=>{el('loading').textContent='素材を読み込めませんでした。骨格を操作できます。';});
  if(window.ResizeObserver)new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize',resize);resize();schedule();
})();
