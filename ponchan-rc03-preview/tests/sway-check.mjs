import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),M=require('../motion.js'),R=require('../rig.js'),S=require('../addons/sway/sway.js');
const dir=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read=n=>fs.readFileSync(path.join(dir,n),'utf8');
assert.deepEqual(S.sample(0),S.identity());assert.deepEqual(S.sample(30),S.identity());
let max=[0,0,0];
for(let i=0;i<=900;i++){
  const t=i/30,s=S.sample(t);
  assert.deepEqual(s,S.sample(t));
  assert.deepEqual(S.sample(t,{strength:0}),S.identity());
  assert.deepEqual(S.sample(t,{enabled:false}),S.identity());
  const vals=[s.x,s.y,s.roll];
  max=max.map((v,j)=>Math.max(v,Math.abs(vals[j])));
  assert.ok(Math.abs(s.x)<=3.2&&Math.abs(s.y)<=1.4&&Math.abs(s.roll)<=.8);
  assert.ok(S.matrix(s,S.config.closeup,520,484).every(Number.isFinite));
}
assert.ok(max.every(x=>x>0));
class Node{
  constructor(){this.disabled=true;this.style={};this.value='';this.listeners={};this.classList={toggle(){},add(){}};this.dataset={};}
  addEventListener(n,f){(this.listeners[n]??=[]).push(f);}
  setAttribute(k,v){this[k]=v;}
  fire(n,v){if(v!==undefined)this.value=v;for(const f of this.listeners[n]||[])f({target:this});}
}
class Canvas extends Node{
  constructor(){super();this.width=520;this.height=590;this.ctx=new Context();}
  getContext(){return this.ctx;}
}
class Context{
  constructor(){this.depth=0;this.draws=[];this.matrix=[];}
  save(){this.depth++;}restore(){assert.ok(this.depth>0);this.depth--;}
  transform(...m){assert.ok(m.every(Number.isFinite));}
  setTransform(...m){assert.ok(m.every(Number.isFinite));this.matrix=m;}
  clearRect(){this.draws=[];}
  translate(){}scale(){}rotate(){}
  drawImage(img,...args){assert.ok(img);assert.ok(args.every(Number.isFinite));this.draws.push({img,args,matrix:this.matrix});}
}
const names=[...read('rc03.html').matchAll(/id="([^"]+)"/g)].map(m=>m[1]);
const els=new Map(names.map(k=>[k,new Node()]));
els.set('stage',new Canvas());
const testNodes=['neck','nod','hair','breath','eyes','mouth','sway'].map(k=>Object.assign(new Node(),{dataset:{test:k}}));
const events={};
const document={hidden:false,getElementById:k=>els.get(k),querySelectorAll:q=>q==='[data-test]'?testNodes:[...els.values(),...testNodes],addEventListener:(k,f)=>{events[k]=f;},createElement:()=>new Canvas()};
let frames=new Map(),seq=0,clock=1000;
const window={PawnMotion:M,PawnRig:R,PawnSway:S,addEventListener:(k,f)=>{events[k]=f;}};
const context=vm.createContext({document,window,console,requestAnimationFrame:f=>{frames.set(++seq,f);return seq;},cancelAnimationFrame:id=>frames.delete(id)});
for(const n of ['model-data.js','renderer.js'])vm.runInContext(read(n),context);
const manifest=JSON.parse(read('asset-manifest.json'));
const Old=window.PawnRenderer;
// Replace loading only: all real renderer draw calls still execute.
Old.prototype.load=async function(){for(const a of manifest)this.images.set(a.path,{path:a.path,width:a.size[0],height:a.size[1]});return manifest.length;};
const originalScene=M.scene;
for(const n of ['addons/sway/adapter.js','app.js'])vm.runInContext(read(n),context);
await new Promise(r=>setImmediate(r));
assert.ok(window.pawnTest.ready);assert.equal(M.scene,originalScene);
const e=id=>els.get(id),click=id=>e(id).fire('click'),stage=e('stage');
assert.equal(stage.height,484);assert.equal(stage.ctx.draws.length,1);
const pose=window.pawnTest.renderAt(8),transformed=[...stage.ctx.matrix];
// render restores real canvas transform stack; captured matrix on final draw
const drawM=()=>stage.ctx.draws.at(-1).matrix;
const onM=[...drawM()];
assert.notDeepEqual(onM,S.matrix(S.identity(),S.config.closeup,520,484));
assert.equal(stage.ctx.depth,0);
click('swayToggle');assert.deepEqual(drawM(),S.matrix(S.identity(),S.config.closeup,520,484));
assert.deepEqual(window.pawnState,pose,'presentation must not alter original motion state');
click('swayToggle');assert.deepEqual(drawM(),onM);
e('swayStrength').fire('input','0');assert.deepEqual(drawM(),S.matrix(S.identity(),S.config.closeup,520,484));
e('swayStrength').fire('input','100');assert.deepEqual(drawM(),onM);
click('closeupToggle');assert.equal(stage.height,590);assert.equal(stage.ctx.draws.length,1);
click('swayToggle');assert.ok(stage.ctx.draws.length>1,'bypass must use original render path');
click('full');assert.equal(stage.width,1024);assert.equal(stage.height,1024);assert.ok(stage.ctx.draws.length>1);
click('full');assert.equal(stage.height,590);click('closeupToggle');click('swayToggle');
assert.equal(stage.height,484);
window.pawnTest.renderAt(4,'neck');assert.deepEqual(drawM(),S.matrix(S.identity(),S.config.closeup,520,484));
window.pawnTest.renderAt(4,'sway');assert.notDeepEqual(drawM(),S.matrix(S.identity(),S.config.closeup,520,484));assert.equal(window.pawnState.roll,0);
click('reset');assert.deepEqual(drawM(),S.matrix(S.identity(),S.config.closeup,520,484));
click('play');click('play');assert.equal(frames.size,1);
const tick=ms=>{clock+=ms;const list=[...frames.values()];frames.clear();for(const f of list)f(clock);assert.ok(frames.size<=1);};
tick(16);tick(2000);click('pause');const before=[...drawM()];tick(500);assert.deepEqual(drawM(),before);assert.equal(frames.size,0);
e('seek').fire('input','8');assert.deepEqual(drawM(),onM);
e('seek').fire('input','30');assert.deepEqual(drawM(),S.matrix(S.identity(),S.config.closeup,520,484));
console.log(JSON.stringify({sampleFrames:901,maxAmplitude:max,determinism:true,zeroStrength:true,unchangedOriginalState:true,normalBustBypass:true,closeup:true,fullViewBypass:true,isolatedSway:true,otherTestsUnaffected:true,oneRAF:true,pauseSeekReset:true,result:'PASS'},null,2));
