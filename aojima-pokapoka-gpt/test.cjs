// node test.cjs — no packages, no network, no writes
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const vm=require("node:vm");
const {join}=require("node:path");
const src=file=>readFileSync(join(__dirname,file),"utf8");
const core=["economy.js","game.js"].map(src).join("\n");
const model=new Function(core+"\nreturn {start,plan,portfolio,operate,balanced,suggest,allocation,closeWeek,generateGame,marketPrice,worth,applyGainCap,comboEffectiveness}")();
const {start,plan,portfolio,operate,balanced,suggest,allocation,closeWeek,generateGame,marketPrice,worth}=model;
assert.equal(model.applyGainCap(400,1000),310);
assert.equal(model.comboEffectiveness([3,3,4]),1);
function run(seed,strategy){
  const g=generateGame(seed);
  let s=start(seed);
  for(let w=0;w<8;w++){
    if(w)s=plan({...s,week:w},g);
    const t=g.turns[w], target=s.order.target;
    const can=p=>marketPrice(p,s.owned)<s.cash;
    const pick=t.market.find(p=>p.sector===target&&can(p));
    assert(pick||s.owned.some(p=>p.sector===target));
    if(strategy==="trade"&&s.owned.length>=4&&w%2)s.sell=[s.owned[0].id];
    let buy=t.market.find(can);
    if(strategy==="order")buy=s.owned.some(p=>p.sector===target)?null:pick;
    if(strategy==="skip")buy=null;
    const a=operate(s,g,buy?.id??null);
    const {list}=portfolio(a,g);
    const b=strategy==="order"?balanced(a,suggest(a,g,list,null,"order"),"order"):a;
    if(strategy==="trade"&&w%2===0)b.chips[0]-=Math.min(3,b.chips[0]-1);
    const q=allocation(b,g);
    assert(q.valid&&q.cash>0);
    assert.equal(q.reserve+b.chips.reduce((a,c)=>a+c),10+s.carry);
    assert(!allocation({...b,chips:b.chips.map(()=>1)},g).valid);
    const next=closeWeek(b,g);
    if(seed==="0")assert.deepEqual(next,closeWeek(JSON.parse(JSON.stringify(b)),generateGame(seed)));
    if(strategy==="order")assert.equal(next.stamps,w+1);
    const h=next.history.at(-1);
    assert(Math.abs(h.total-h.before-h.trades-h.growth-h.gain-h.reward)<1e-7);
    assert.equal(h.before,worth(s.owned,s.cash));
    assert(next.cash>=10&&next.owned.every(p=>p.fatigue>=0&&p.fatigue<=3));
    assert.equal(next.carry,w===7?0:q.reserve);
    s=next;
  }
  assert.equal(s.phase,"final");
  return s.history.at(-1).total;
}
for(const k of ["skip","trade","order","first"]){
  const scores=Array.from({length:1000},(_,i)=>run(String(i),k)).sort((a,b)=>a-b);
  console.log(k,"median",Math.round((scores[499]+scores[500])/2),"S",scores.filter(x=>Math.round(x)>=4100).length);
}
// Minimal DOM double for event wiring, rendering and reloading. No browser required.
const data=new Map(),els={};
const env=vm.createContext({
  document:{addEventListener(){},querySelectorAll(){return []},getElementById(id){
    return els[id]??={close(){this.open=false},showModal(){this.open=true}}
  }},window:{addEventListener(){},scrollTo(){}},location:{search:"?seed=20270101"},
  localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)},
  history:{replaceState(){}},URLSearchParams,Intl,navigator:{},setTimeout(){},clearTimeout(){}
});
for(const f of ["economy.js","game.js","art.js","app.js"])vm.runInContext(src(f),env,{filename:f});
const play=x=>vm.runInContext(x,env);
const click=x=>play('action('+JSON.stringify(x.split(":"))+')');
for(const act of ["guide","album","menu","records","port","news","holdings","owned:0","close","detail:2","buy:2","back","skip","back"])click(act);
for(let w=0;w<8;w++){
  if(w)click("next");
  if(w===1){click("sell:0");click("undo")}
  const card=play('g.turns[s.week].market.find(p=>marketPrice(p,s.owned)<s.cash)');click(card?'buy:'+card.id:'skip');
  click("auto:combo");click("auto:rest");click("auto:order");
  click("even");click("minus:0");click("plus:1");
  if(w===1)play('action(["select",s.ids[0]]);action(["select",s.owned.find(p=>!s.ids.includes(p.id))?.id??s.ids[0]])');
  assert(play("JSON.stringify(s)===JSON.stringify(restore())"));
  click("closeWeek");click("records");click("close");
  assert(!els.app.innerHTML.includes("NaN"));
}
assert(play('s.phase==="final"&&records.length===1'));
click("retry");
assert(play('s.phase==="market"&&s.week===0&&records.length===1'));
console.log("OK");
