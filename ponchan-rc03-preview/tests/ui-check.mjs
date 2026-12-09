/* Non-browser DOM/RAF simulation, to test the application lifecycle. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const require=createRequire(import.meta.url),M=require('../motion.js'),R=require('../rig.js');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file=n=>fs.readFileSync(path.join(root,n),'utf8');
class Element{
  constructor(id){this.id=id;this.disabled=true;this.value='0';this.textContent='';this.style={};this.dataset={};this.listeners={};this.classList={toggle(){},add(){}};}
  addEventListener(name,f){this.listeners[name]=f;}
  setAttribute(k,v){this[k]=v;}
  fire(event,value){if(value!==undefined)this.value=value;this.listeners[event]?.({target:this});}
}
const names=[...file('index.html').matchAll(/id="([^"]+)"/g)].map(m=>m[1]);
const elements=new Map(names.map(k=>[k,new Element(k)]));
const tests=['neck','nod','hair','breath','eyes','mouth'].map(k=>Object.assign(new Element(k),{dataset:{test:k}}));
const events={};
const document={hidden:false,getElementById:k=>elements.get(k),querySelectorAll:q=>q==='[data-test]'?tests:[...elements.values(),...tests],addEventListener:(k,f)=>{events[k]=f;}};
let frames=new Map(),seq=0,clock=1000,renders=0;
const requestAnimationFrame=f=>{frames.set(++seq,f);return seq;};
const cancelAnimationFrame=id=>frames.delete(id);
const window={PawnMotion:M,PawnRig:R,addEventListener:(k,f)=>{events[k]=f;}};
const context=vm.createContext({document,window,requestAnimationFrame,cancelAnimationFrame,console});
vm.runInContext(file('model-data.js'),context);
window.PawnRenderer=class{
  async load(){return 139;}
  render(s){renders++;const p=R.pose(s,window.PAWN_MODEL.rig);return {frame:Math.round(s.eye),neckAngle:p.neckAngle,headAngle:p.roll,top:p.top,base:p.base};}
};
vm.runInContext(file('app.js'),context);
await new Promise(resolve=>setImmediate(resolve));
assert.ok(window.pawnTest.ready);
const e=id=>elements.get(id),click=id=>e(id).fire('click');
assert.ok(!e('play').disabled);
function tick(ms){clock+=ms;const run=[...frames.values()];frames.clear();for(const f of run)f(clock);assert.ok(frames.size<=1,'duplicate RAF');}
click('play');click('play');assert.equal(frames.size,1);
tick(16);for(let i=0;i<60;i++)tick(16.67);
assert.ok(window.pawnState.elapsed>.99);
click('pause');assert.equal(frames.size,0);
const paused=window.pawnState.elapsed;tick(300);assert.equal(window.pawnState.elapsed,paused);
click('play');tick(17);tick(500);assert.ok(window.pawnState.elapsed>paused);
e('seek').fire('input','13.5');assert.equal(window.pawnState.elapsed,13.5);assert.equal(frames.size,0);
click('play');tick(17);for(let i=0;i<17;i++)tick(1000);
assert.equal(window.pawnState.elapsed,30);assert.equal(window.pawnState.running,false);assert.equal(frames.size,0);
for(const b of tests){b.fire('click');tick(16);tick(500);assert.equal(window.pawnState.mode,'test');assert.equal(frames.size,1);}
e('roll').fire('input','4');assert.equal(window.pawnState.mode,'manual');assert.equal(window.pawnState.roll,4);assert.equal(frames.size,0);
e('expr').fire('change','smile');assert.equal(window.pawnState.smile,true);
e('eye').fire('input','6');assert.equal(window.pawnState.smile,false);
click('reset');assert.equal(window.pawnState.roll,0);assert.equal(window.pawnState.eye,0);assert.equal(window.pawnState.mouth,0);
click('play');document.hidden=true;events.visibilitychange();assert.equal(frames.size,0);assert.equal(window.pawnState.running,false);
assert.equal(window.pawnTest.renderAt(8).elapsed,8);
console.log(JSON.stringify({lifecycle:'PASS',singleRAF:'PASS',pauseResume:'PASS',seek:'PASS',sceneAutoStop:'PASS',individualTests:6,manualAndReset:'PASS',visibilityPause:'PASS',renderCalls:renders},null,2));
