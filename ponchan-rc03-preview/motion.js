/* Pure motion tracks, seconds. No timers, renderer, image references, or DOM. */
(function (root) {
  'use strict';
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const mix=(a,b,w)=>a+(b-a)*w;
  const ease=u=>{u=clamp(u,0,1);return u*u*(3-2*u)};
  const curve=(keys,t)=>{
    if(t<=keys[0][0])return keys[0][1];
    for(let i=1;i<keys.length;i++){
      if(t<=keys[i][0]){
        const [a,x]=keys[i-1],[b,y]=keys[i];
        return mix(x,y,ease((t-a)/(b-a)));
      }
    }
    return keys[keys.length-1][1];
  };
  const pulse=(t,start,duration)=>t<start||t>start+duration?0:Math.sin(Math.PI*(t-start)/duration)**2;
  const neutral=()=>({roll:0,nod:0,breath:0,shoulder:0,eye:0,gaze:'center',brow:'neutral',browTarget:'neutral',browMix:0,mouth:0,smile:false,frontX:0,frontY:0,backX:0,backY:0});
  const rollKeys=[[0,0],[2,0],[4,-2.4],[6,-2.4],[8,0.3],[11,0],[13,2.1],[15,2.1],[17,-1.2],[19,-1.2],[22,2.7],[24,2.7],[27,-.8],[29,0],[30,0]];
  const eyeKeys=[[0,0],[9.5,0],[11,2.5],[16,2.5],[18,0],[23,0],[25.5,1.1],[28,0],[30,0]];
  const browKeys=[[0,'neutral'],[3.2,'raised'],[7.2,'neutral'],[10.4,'focus'],[15.8,'concern'],[18.5,'neutral'],[21,'raised'],[26.4,'neutral']];
  const blinks=[1.9,5.8,9.65,13.8,17.6,21.1,25.5,28.5];
  const nods=[[6.6,.78,.65],[12.2,.95,1],[19.5,.88,.68],[26.6,.9,.8]];
  const phrases=[[2.65,8.45],[10.45,16.85],[19.2,25.75],[26.35,27.85]];
  // Deterministic speech syllables: variable durations, openings, and short rests.
  const syllables=[];
  let seed=92113;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(const [begin,end] of phrases){
    let t=begin;
    while(t<end-.10){
      const dur=Math.min(.13+rand()*.17,end-t);
      syllables.push([t,dur,.38+rand()*.62]);
      t+=dur+(rand()<.22?.10+rand()*.13:.012+rand()*.04);
    }
  }
  function bodyAt(t){
    t=clamp(t,0,30);
    const fade=ease(t/.65)*ease((30-t)/.65);
    const breath=(1-Math.cos(t*2*Math.PI/4.5))*.5*fade;
    return {roll:curve(rollKeys,t),
      nod:Math.min(1,nods.reduce((v,[start,dur,amp])=>v+amp*pulse(t,start,dur),0)),
      breath,shoulder:Math.sin(t*2*Math.PI/7.3)*.23*breath};
  }
  function blinkAmount(t,times=blinks){
    for(const start of times){
      const u=t-start;
      if(u>=0&&u<.265){
        if(u<.085)return ease(u/.085);
        if(u<.13)return 1;
        return 1-ease((u-.13)/.135);
      }
    }
    return 0;
  }
  function speechAt(t){
    for(const [start,dur,amp] of syllables){
      if(t>=start&&t<=start+dur){
        const u=(t-start)/dur;
        return amp*Math.min(ease(u/.25),ease((1-u)/.25));
      }
    }
    return 0;
  }
  function browAt(t){
    let i=0;
    while(i+1<browKeys.length&&t>=browKeys[i+1][0])i++;
    return {brow:i?browKeys[i-1][1]:browKeys[0][1],browTarget:browKeys[i][1],browMix:ease((t-browKeys[i][0])/.45)};
  }
  function hair(out,previous,rig){
    const h=rig.hair;
    const values={};
    for(const key of ['front','back']){
      const p=h[key],old=previous(p.delay);
      values[key+'X']=clamp((old.roll-out.roll)*p.gainX,-p.maxX,p.maxX);
      values[key+'Y']=clamp(((old.nod-out.nod)*1.15+(out.breath-old.breath)*.5)*p.gainY,-p.maxY,p.maxY);
    }
    return values;
  }
  function scene(t,rig){
    t=clamp(t,0,30);
    if(t===30)return neutral();
    const b=bodyAt(t),blink=blinkAmount(t),eye=curve(eyeKeys,t);
    const lag=hair(b,delay=>bodyAt(t-delay),rig);
    const fade=ease((30-t)/.45);
    for(const key of Object.keys(lag))lag[key]*=fade;
    return {...neutral(),...b,...browAt(t),eye:mix(eye,12,blink),mouth:speechAt(t),
      gaze:t>=9.78&&t<13.93?'right':t>=17.73&&t<21.23?'left':'center',
      ...lag};
  }
  function isolated(t,kind,rig){
    t=Math.max(0,t);
    const movement=time=>{
      const n=neutral();time=Math.max(0,time);
      if(kind==='neck'||kind==='hair')n.roll=curve([[0,0],[.7,-4],[1.4,-4],[2.4,4],[3.1,4],[4,0],[4.6,0]],time%5);
      if(kind==='nod')n.nod=pulse(time%2.4,.45,1.1);
      if(kind==='breath'){n.breath=(1-Math.cos(time*2*Math.PI/4.5))/2;n.shoulder=.22*n.breath;}
      return n;
    };
    const n=movement(t);
    if(kind==='eyes')n.eye=12*blinkAmount(t%2.6,[.5,1.7]);
    if(kind==='mouth')n.mouth=speechAt(2.65+t%5.8);
    return {...n,...(kind==='hair'?hair(n,d=>movement(t-d),rig):{})};
  }
  const api={clamp,mix,ease,curve,pulse,neutral,scene,isolated,hair,speechAt};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.PawnMotion=api;
})(typeof window!=='undefined'?window:globalThis);
