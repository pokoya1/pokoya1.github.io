/* One requestAnimationFrame loop. All states are sampled from a single clock. */
(function(){
  'use strict';
  const D=window.PAWN_MODEL,M=window.PawnMotion,I=window.PawnIntegration,$=id=>document.getElementById(id);
  const renderer=new window.PawnRenderer($('stage'),D);
  let mode='manual',running=false,raf=0,elapsed=0,last=null,ready=false,manual=M.neutral(),hairOn=true,activeTest='';
  const keys=['roll','nod','breath','eye','mouth'];
  const armKeys=['armR','elbowR','liftR','armL','elbowL','liftL'];
  function sample(t){
    let s=mode==='scene'?M.scene(t,D.rig):mode==='test'?M.isolated(t,activeTest,D.rig):{...manual};
    Object.assign(s,I.neutral(),mode==='manual'?manual:mode==='scene'?I.channels(t,'scene'):I.channels(t,activeTest));
    if(!hairOn)Object.assign(s,{frontX:0,frontY:0,backX:0,backY:0});
    return s;
  }
  function draw(){
    const s=sample(elapsed),p=renderer.render(s);
    $('poseInfo').textContent='首 '+p.neckAngle.toFixed(1)+'° / 頭 '+p.headAngle.toFixed(1)+'°';
    $('seek').value=mode==='scene'?elapsed:0;
    $('time').textContent=(mode==='scene'?elapsed:0).toFixed(1)+' / 30秒';
    for(const k of keys){
      $(k).value=s[k];$(k+'Val').textContent=k==='roll'?s[k].toFixed(1)+'°':k==='eye'?p.frame+'/12':Math.round(s[k]*100)+'%';
    }
    for(const k of armKeys){
      $(k).value=s[k];$(k+'Val').textContent=s[k].toFixed(1)+(k.startsWith('lift')?' px':'°');
    }
    $('expr').value=s.smile?'smile':s.browMix>.5?s.browTarget:s.brow;
    $('gaze').value=s.gaze;
    $('status').textContent=mode==='scene'?(running?'30秒シーン再生中':'30秒シーン停止中'):mode==='test'?(running?'単独試験中':'単独試験停止中'):'手動・正面調整';
    $('pause').disabled=!running;
    $('play').textContent=mode==='scene'&&elapsed>0&&elapsed<30&&!running?'▶ 続きから':'▶ 30秒再生';
    document.querySelectorAll('[data-test]').forEach(b=>b.classList.toggle('active',mode==='test'&&activeTest===b.dataset.test));
    window.pawnState={mode,running,elapsed,...s,...p};
  }
  function stop(){running=false;cancelAnimationFrame(raf);raf=0;last=null;}
  function tick(now){
    raf=0;if(!running)return;
    if(last===null)last=now;
    // Real elapsed time; visibilitychange explicitly pauses background playback.
    elapsed+=Math.max(0,(now-last)/1000);last=now;
    if(mode==='scene'&&elapsed>=30){elapsed=30;stop();draw();return;}
    draw();raf=requestAnimationFrame(tick);
  }
  function start(newMode,kind){
    stop();
    if(newMode==='scene'&&(mode!=='scene'||elapsed>=30))elapsed=0;
    if(newMode==='test'){elapsed=0;activeTest=kind;}
    mode=newMode;running=true;last=null;draw();raf=requestAnimationFrame(tick);
  }
  function enterManual(){
    const current=sample(elapsed);stop();mode='manual';elapsed=0;manual={...M.neutral(),...current,frontX:0,frontY:0,backX:0,backY:0};
    if(manual.browMix>.5)manual.brow=manual.browTarget;manual.browTarget=manual.brow;manual.browMix=0;
  }
  function reset(){renderer.split=false;renderer.wantHair=false;renderer.syncOptions();stop();mode='manual';elapsed=0;manual=M.neutral();activeTest='';draw();}
  function toggle(id,on,txt){$(id).setAttribute('aria-pressed',String(on));$(id).textContent=txt;}
  $('play').addEventListener('click',()=>start('scene'));
  $('pause').addEventListener('click',()=>{stop();draw();});
  $('reset').addEventListener('click',reset);
  $('seek').addEventListener('input',e=>{stop();mode='scene';elapsed=Number(e.target.value);draw();});
  document.querySelectorAll('[data-test]').forEach(b=>b.addEventListener('click',()=>start('test',b.dataset.test)));
  for(const k of [...keys,...armKeys])$(k).addEventListener('input',e=>{const v=Number(e.target.value);enterManual();manual[k]=v;if(k==='eye')manual.smile=false;draw();});
  $('expr').addEventListener('change',e=>{const k=e.target.value;enterManual();manual.smile=k==='smile';manual.brow=manual.browTarget=k==='smile'?'raised':k;manual.browMix=0;draw();});
  $('gaze').addEventListener('change',e=>{const v=e.target.value;enterManual();manual.gaze=v;draw();});
  $('hairOn').addEventListener('click',()=>{hairOn=!hairOn;toggle('hairOn',hairOn,'髪追従 '+(hairOn?'ON':'OFF'));draw();});
  $('anchors').addEventListener('click',()=>{renderer.diagnostics=!renderer.diagnostics;toggle('anchors',renderer.diagnostics,renderer.diagnostics?'接続点表示中':'接続点を表示');draw();});
  $('full').addEventListener('click',()=>{renderer.full=!renderer.full;$('stage').width=renderer.full?1024:520;$('stage').height=renderer.full?1024:590;$('stage').style.aspectRatio=renderer.full?'1':'520/590';toggle('full',renderer.full,renderer.full?'バスト表示へ':'全体表示');draw();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&running){stop();draw();}});
  window.addEventListener('pagehide',stop);
  $('modeToggle').addEventListener('click',()=>{
    if(!renderer.available)return;
    renderer.mode=renderer.mode==='integrated'?'rc03':'integrated';
    renderer.syncOptions();draw();
  });
  $('splitHair').addEventListener('click',async()=>{
    await renderer.requestHair();draw();
  });
  // Inspection API for regression tests (same renderer and state as UI).
  window.pawnTest={
    renderAt(t,kind='scene'){stop();mode=kind==='scene'?'scene':'test';activeTest=kind;elapsed=Math.max(0,t);draw();return window.pawnState;},
    setManual(s){stop();mode='manual';elapsed=0;manual={...M.neutral(),...s};draw();return window.pawnState;},
    reset, get ready(){return ready;}
  };
  renderer.load().then(n=>{
    ready=true;
    document.querySelector('.stage').classList.add('ready');
    document.querySelectorAll('button,input,select').forEach(e=>e.disabled=false);
    reset();$('status').textContent=n+'画像 / 読み込み完了';
  }).catch(e=>{$('status').textContent=e.message;$('status').classList.add('error');});
})();
