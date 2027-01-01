// node combos.cjs [first seed] [number of islands] [--examples]
"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const core=["economy.js","game.js"].map(f=>fs.readFileSync(path.join(__dirname,f),"utf8")).join("\n");
const {start,generateGame,plan,marketPrice,operate,closeWeek,allocation,catalog,portfolio,balanced,makeRng}=
 new Function(core+"\nreturn {start,generateGame,plan,marketPrice,operate,closeWeek,allocation,catalog,portfolio,balanced,makeRng}")();
const first=Number(process.argv[2]||0),n=Number(process.argv[3]||3000);
assert.equal(catalog.length,30);
assert.equal(new Set(catalog.map(c=>c.id)).size,30);
const stats=catalog.map(c=>({id:c.id,order:0,rotate:0,tour:0,applied:0}));
const examples=new Map();
function play(g,init,mode,old){
 let s=old?{...init,rules:"1.2",economyRev:2}:init;
 const rng=makeRng("tour/"+g.seed),actions=[];
 for(let w=0;w<8;w++){
   if(w)s=plan({...s,week:w},g);
   if(mode==="rotate"&&w%2&&s.owned.length>=3)s.sell=[s.owned[0].id];
   const book=portfolio(s,g);
   const market=g.turns[w].market.filter(p=>marketPrice(p,book.list)<book.cash);
   const target=p=>p.sector===s.order.target;
   const buy=mode==="order"?(s.owned.some(target)?null:market.find(target)):market.length?rng.pick(market):null;
   let b=operate(s,g,buy?.id??null,"order");
   if(mode!=="order"){
     const pool=portfolio(b,g).list;
     const team=rng.shuffle(pool.slice()).slice(0,3);
     const total=10+s.carry-(mode==="rotate"&&w%2===0?3:0);
     b=balanced(b,team,"combo",total);
     if(mode==="tour"&&team.length===3&&w%2){
       b.chips=[6,2,2];
     }
   }
   assert(allocation(b,g).valid);
   actions.push([b.sell,b.buy,b.ids,b.chips]);
   s=closeWeek(b,g);
   const h=s.history.at(-1);
   assert.equal(h.matched.length,new Set(h.matched).size);
   if(old){assert(h.matched.every(id=>catalog.find(c=>c.id===id).no<=14));continue}
   if(h.mult>1&&h.combo?.hidden)stats.find(r=>r.id===h.combo.id).applied++;
   for(const c of h.found){
     stats.find(r=>r.id===c.id)[mode]++;
     if(!examples.has(c.id))examples.set(c.id,{seed:g.seed,mode,actions:actions.slice()});
   }
 }
 return s.history.at(-1).total;
}
const modes=["order","rotate","tour"];
const scores=modes.map(()=>[[],[]]);
for(let i=first;i<first+n;i++){
 const g=generateGame(String(i)),init=start(g.seed);
 modes.forEach((mode,k)=>{
   for(const old of [true,false])scores[k][old?0:1].push(play(g,init,mode,old));
 });
}
console.log("islands",first,n,"median S D");
for(const [k,[old,now]] of scores.entries()){
 const diffs=old.map((v,i)=>Math.round(now[i])-Math.round(v));
 console.log("paired",modes[k],...[1,0,-1].map(v=>diffs.filter(d=>Math.sign(d)===v).length),Math.min(...diffs),Math.max(...diffs));
}
scores.forEach((pair,k)=>pair.forEach((a,j)=>{
 a.sort((x,y)=>x-y);
 console.log(modes[k],j?"1.5":"1.4",Math.round((a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2),
   a.filter(x=>Math.round(x)>=4100).length,a.filter(x=>Math.round(x)<1600).length);
}));
console.log("id order rotate tour applied-weeks first-example");
for(const a of stats)console.log(a.id,a.order,a.rotate,a.tour,a.applied,examples.get(a.id)?.seed??"-");
if(process.argv.includes("--examples"))console.log(JSON.stringify(Object.fromEntries(examples)));
