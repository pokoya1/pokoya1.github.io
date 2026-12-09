import {createRequire} from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read=n=>fs.readFileSync(path.join(root,n),'utf8');
const require=createRequire(import.meta.url);
const M=require('../motion.js'), R=require('../rig.js');
const env={window:{}};
vm.runInNewContext(read('model-data.js'),env);
const d=env.window.PAWN_MODEL,rig=d.rig,manifest=JSON.parse(read('asset-manifest.json'));
const assets=new Map(manifest.map(m=>[m.path,m]));
assert.equal(assets.size,139);
for(const m of manifest){
  const data=fs.readFileSync(path.join(root,m.path));
  assert.equal(crypto.createHash('sha256').update(data).digest('hex'),m.sha256);
}
function near(a,b){assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);}
function checkPose(s){
  const p=R.pose(s,rig);
  const [tx,ty]=rig.neck.top,[bx,by]=rig.neck.base;
  const top=R.neckRow(ty,p,rig),base=R.neckRow(by,p,rig);
  top.forEach((v,i)=>near(v,p.top[i]));base.forEach((v,i)=>near(v,p.base[i]));
  R.transform(p.head,tx,ty).forEach((v,i)=>near(v,p.top[i]));
  R.transform(p.body,bx,by).forEach((v,i)=>near(v,p.base[i]));
  let last=-Infinity;
  for(let y=d.upper.neck.y;y<=d.upper.neck.y+102;y++){
    const row=R.neckRow(y,p,rig);
    assert.ok(row.every(Number.isFinite));assert.ok(row[1]>last,'neck folds over');last=row[1];
  }
  return p;
}
let poses=0;
for(let i=0;i<=900;i++){
  let s=M.scene(i/30,rig);
  assert.deepEqual(s,M.scene(i/30,rig));assert.ok(s.eye>=0&&s.eye<=12&&s.mouth>=0&&s.mouth<=1);
  assert.ok(Math.abs(s.roll)<=4);
  checkPose(s);poses++;
}
for(let roll=-4;roll<=4;roll+=.5)for(let nod=0;nod<=1;nod+=.25)for(let breath=0;breath<=1;breath+=.25)for(const shoulder of [-.25,0,.25]){
  checkPose({...M.neutral(),roll,nod,breath,shoulder});poses++;
}
const zero=M.neutral(),p=R.pose(zero,rig);
for(const m of [p.head,p.body])m.forEach((v,i)=>near(v,[1,0,0,1,0,0][i]));
assert.equal(Math.round(M.scene(30,rig).eye),0);
assert.equal(M.scene(30,rig).mouth,0);
assert.equal(M.scene(30,rig).roll,0);
assert.equal(M.scene(30,rig).breath,0);
const l=R.pose({...zero,roll:-4},rig),r=R.pose({...zero,roll:4},rig);
assert.ok(Math.abs(l.top[0]-r.top[0])>2);
console.log(JSON.stringify({assetHashes:139,sceneFrames:901,poseChecks:poses,neckEndpoints:'pass',neckRowMonotonic:'pass',deterministic:'pass',neutralTransform:'identity',result:'PASS'},null,2));
// Executes renderer.js in a non-browser mock canvas and validates image draw calls.
function mul(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
class Context{
  constructor(){this.m=[1,0,0,1,0,0];this.stack=[];this.calls=[];}
  save(){this.stack.push([...this.m]);} restore(){assert.ok(this.stack.length);this.m=this.stack.pop();}
  transform(...m){this.m=mul(this.m,m);assert.ok(this.m.every(Number.isFinite));}
  setTransform(...m){this.m=m;}
  scale(x,y){this.transform(x,0,0,y,0,0);}
  translate(x,y){this.transform(1,0,0,1,x,y);}
  rotate(v){this.transform(Math.cos(v),Math.sin(v),-Math.sin(v),Math.cos(v),0,0);}
  clearRect(){this.calls=[];}
  drawImage(im,...args){
    assert.ok(im&&(assets.has(im.path)||im._context),'missing image');
    assert.ok(args.every(Number.isFinite));
    const source=im.path||{w:im.width,h:im.height,calls:im._context.calls};
    this.calls.push([source,this.m.slice(),args]);
  }
}
const ctx=new Context(),canvas={width:520,height:590,getContext:()=>ctx};
env.window.PawnRig=R;env.window.PawnMotion=M;
env.document={createElement(tag){
  assert.equal(tag,'canvas');const _context=new Context();
  return {_context,width:0,height:0,getContext:()=>_context};
}};
vm.runInNewContext(read('renderer.js'),env);
const renderer=new env.window.PawnRenderer(canvas,d);
for(const a of manifest)renderer.images.set(a.path,{path:a.path,width:a.size[0],height:a.size[1]});
function draw(s){const p=renderer.render(s);assert.equal(ctx.stack.length,0);assert.ok(ctx.calls.some(a=>a[0]===d.upper.neck.src));return {calls:ctx.calls,p,s};}
for(let i=0;i<=900;i++)draw(M.scene(i/30,rig));
const neutralDraw=draw(zero),endDraw=draw(M.scene(30,rig));
assert.equal(JSON.stringify(neutralDraw.calls),JSON.stringify(endDraw.calls),'30s end not exact neutral draw');
assert.equal(JSON.stringify(draw(zero).calls),JSON.stringify(neutralDraw.calls));
console.log('Renderer command validation: 901 frames; balanced canvas stack; all paths exist; exact neutral draw command restoration.');
if(process.argv.includes('--export')){
  const file=process.argv[process.argv.indexOf('--export')+1];
  const frames=[];
  for(let i=0;i<720;i++)frames.push(draw(M.scene(i/24,rig)).calls);
  const stills={neutral:draw(zero).calls,left:draw({...zero,roll:-4}).calls,right:draw({...zero,roll:4}).calls,nod:draw({...zero,nod:1}).calls,combined:draw({...zero,roll:4,nod:1,breath:1,shoulder:.23}).calls,scene12:draw(M.scene(12.65,rig)).calls};
  fs.writeFileSync(file,JSON.stringify({frames,stills,width:520,height:590}));
}
