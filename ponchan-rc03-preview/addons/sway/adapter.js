/* Optional RC03 renderer adapter. Load after RC02 renderer.js, before app.js.
   Original RC02 files and source motion state are never modified. */
(function(root){
  'use strict';
  const S=root.PawnSway, originalMotion=root.PawnMotion, OriginalRenderer=root.PawnRenderer;
  const times=new WeakMap();
  root.PawnMotion={
    ...originalMotion,
    scene(t,rig){const s=originalMotion.scene(t,rig);times.set(s,{t,scene:true});return s;},
    isolated(t,kind,rig){const s=originalMotion.isolated(t,kind,rig);if(kind==='sway')times.set(s,{t,scene:false});return s;}
  };
  const controls={enabled:true,strength:1,closeup:true};
  const $=id=>document.getElementById(id);
  let active=null;
  function dimensions(canvas,w,h){
    if(canvas.width!==w)canvas.width=w;
    if(canvas.height!==h)canvas.height=h;
    canvas.style.aspectRatio=w+'/'+h;
  }
  function updateUI(){
    $('swayToggle').setAttribute('aria-pressed',String(controls.enabled));
    $('swayToggle').textContent='揺れ '+(controls.enabled?'ON':'OFF');
    $('closeupToggle').setAttribute('aria-pressed',String(controls.closeup));
    $('closeupToggle').textContent=controls.closeup?'鎖骨より上':'通常バスト';
    $('swayStrength').value=String(Math.round(controls.strength*100));
    $('swayValue').textContent=Math.round(controls.strength*100)+'%';
  }
  function report(s,full){
    $('swayInfo').textContent=full?'全体表示では揺れを停止':('左右 '+s.x.toFixed(1)+'px / 上下 '+s.y.toFixed(1)+'px / 回転 '+s.roll.toFixed(2)+'°');
  }
  class SwayRenderer extends OriginalRenderer{
    constructor(canvas,d){
      super(canvas,d);
      this.world=document.createElement('canvas');this.world.width=1024;this.world.height=1024;
      this.worldCtx=this.world.getContext('2d',{alpha:true});
      this.lastState=null;active=this;
    }
    render(s){
      this.lastState=s;
      const full=this.full,closeup=!full&&controls.closeup;
      const time=times.get(s);
      const sway=!full&&time?S.sample(time.t,{...controls,scene:time.scene}):S.identity();
      const camera=closeup?S.config.closeup:this.rig.camera;
      dimensions(this.canvas,full?1024:520,full?1024:closeup?Math.round(520*camera.height/camera.width):590);
      report(sway,full);
      // Exact original path when no presentation change is needed.
      if(full||(!closeup&&sway.x===0&&sway.y===0&&sway.roll===0))return super.render(s);
      const output=this.canvas,ctx=this.ctx;
      let result;
      // Render the unchanged RC02 character once in full model space before
      // applying a common transform. Crop after transform; all seams move together.
      try{
        this.canvas=this.world;this.ctx=this.worldCtx;this.full=true;
        result=super.render(s);
      }finally{
        this.canvas=output;this.ctx=ctx;this.full=full;
      }
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,output.width,output.height);
      ctx.save();
      try{ctx.setTransform(...S.matrix(sway,camera,output.width,output.height));ctx.drawImage(this.world,0,0);}
      finally{ctx.restore();}
      return result;
    }
  }
  root.PawnRenderer=SwayRenderer;
  const refresh=()=>{updateUI();if(active&&active.lastState)active.render(active.lastState);};
  $('swayToggle').addEventListener('click',()=>{controls.enabled=!controls.enabled;refresh();});
  $('closeupToggle').addEventListener('click',()=>{controls.closeup=!controls.closeup;refresh();});
  $('swayStrength').addEventListener('input',e=>{controls.strength=Math.max(0,Math.min(1.5,Number(e.target.value)/100));refresh();});
  // Respect reduced motion initially; the explicit switch remains available.
  if(root.matchMedia&&root.matchMedia('(prefers-reduced-motion: reduce)').matches)controls.enabled=false;
  updateUI();
})(window);
