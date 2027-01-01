// Targeted acquisition, using only today's offers to choose what to buy.
// Run from any directory with node tune.cjs [number of islands].
"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const src=["economy.js","game.js"].map(f=>fs.readFileSync(path.join(__dirname,f),"utf8")).join("\n");
const {generateGame,start,plan,marketPrice,operate,allocation,closeWeek,balanced,portfolio,catalog}=
 new Function(src+"\nreturn {generateGame,start,plan,marketPrice,operate,allocation,closeWeek,balanced,portfolio,catalog}")();
const n=Number(process.argv[2]||2000);
const small=catalog.find(c=>c.id==="small-growth"),fish=catalog.find(c=>c.id==="seafood");
const original=small.test;
const scenarios=[
 ["200-current","small-growth",200,false],["220-current","small-growth",220,false],
 ["200-at-entry","small-growth",200,true],["220-at-entry","small-growth",220,true],
 ["discount-old","deep-value"],["discount-new","deep-value"],
 ["fish-275","seafood"],["fish-285","seafood"]
];
const results=scenarios.map(()=>({found:0,paid:0,scores:[]}));
function role(p,id,limit,entry){
 if(id===small.id)return p.type==="growth"&&(entry?p.acquiredAsset??p.asset:p.asset)<=limit?"growth":null;
 if(id==="deep-value")return p.buyRatio<=.95?"cheap":null;
 const title=p.title.split("・").at(-1).split("（")[0];
 if(["漁船団","漁港市場"].includes(title))return "fish";
 if(["缶詰工場","食品工場"].includes(title))return "factory";
 return p.sector==="service"?"shop":null;
}
function hunt(g,init,[name,id,limit,entry],out){
 let s=name==="discount-old"?{...init,rules:"1.5",economyRev:3}:init;
 small.test=id===small.id&&name!=="220-at-entry"?({cards})=>cards.every(p=>role(p,id,limit,entry)):original;
 fish.mult=name==="fish-275"?2.75:2.85;
 for(let w=0;w<8;w++){
   if(w)s=plan({...s,week:w},g);
   const picks=[],roles=new Set();
   function wanted(p){
     const r=role(p,id,limit,entry);
     return r&&(id!==fish.id||!roles.has(r))&&picks.length<3;
   }
   for(const p of s.owned)if(wanted(p)){
     picks.push(p);roles.add(role(p,id,limit,entry));
   }
   const buy=g.turns[w].market.map(p=>{
     const price=marketPrice(p,s.owned);
     return {...p,price,buyRatio:price/p.asset};
   }).filter(p=>p.price<s.cash&&wanted(p)).sort((a,b)=>a.price-b.price)[0];
   let b=operate(s,g,buy?.id??null);
   const list=portfolio(b,g).list;
   if(buy)picks.push(list.at(-1));
   const team=[...picks,...list.filter(p=>!picks.some(x=>x.id===p.id))].slice(0,3);
   b=balanced(b,team);
   assert(allocation(b,g).valid);
   s=closeWeek(b,g);
 }
 out.found+=Number(!!s.discoveries[id]);
 out.paid+=Number(s.history.some(h=>h.combo?.id===id&&h.mult>1&&h.net>0));
 out.scores.push(Math.round(s.history.at(-1).total));
}
// For GARP, one of three must be both growth and cheap. Count distinct
// weekly slots, treating each initial store as a slot of its own.
function possibleGarp(g){
 const slots=[...g.initialOwned.map(p=>[p]),...g.turns.map(t=>t.market)];
 const growth=p=>p.type==="growth",cheap=p=>p.price/p.asset<=.98;
 return slots.some((slot,i)=>slot.some(p=>growth(p)&&cheap(p))&&
   slots.some((a,j)=>j!==i&&a.some(growth)&&slots.some((b,k)=>k!==i&&k!==j&&b.some(cheap))));
}
let supply=[0,0],guard=0,garp=0,deep=0;
for(let i=0;i<n;i++){
 const g=generateGame(String(i)),init=start(g.seed);
 garp+=Number(possibleGarp(g));
 deep+=Number(g.turns.filter(t=>t.market.some(p=>p.price/p.asset<=.95)).length>=3);
 for(const p of g.turns.flatMap(t=>t.market)){
   const r=p.price/p.asset;
   if(r>.95&&(100*r).toFixed(1)==="95.0")guard++;
 }
 [200,220].forEach((limit,k)=>{
   const ok=p=>p.type==="growth"&&p.asset<=limit;
   supply[k]+=Number(g.initialOwned.filter(ok).length+g.turns.filter(t=>t.market.some(ok)).length>=3);
 });
 scenarios.forEach((cfg,k)=>hunt(g,init,cfg,results[k]));
}
console.log({n,supply,guard,garp,deep});
console.log("hunt / discoveries / paid islands / median rounded wealth / S / D");
results.forEach(({found,paid,scores:a},k)=>{
 const b=a.slice().sort((x,y)=>x-y);
 console.log(scenarios[k][0],found,paid,(b[Math.floor((n-1)/2)]+b[Math.floor(n/2)])/2,b.filter(x=>x>=4100).length,b.filter(x=>x<1600).length);
});
for(const k of [4,6]){
 const d=results[k+1].scores.map((x,i)=>x-results[k].scores[i]);
 console.log(scenarios[k+1][0],"win/tie/loss, min/max",...[1,0,-1].map(s=>d.filter(x=>Math.sign(x)===s).length),Math.min(...d),Math.max(...d));
}

// Reproduce the two outliers without using future data to pick a team.
fish.mult=2.85;
small.test=original;
for(const [seed,rules,rev] of [["2127","1.2",2],["2127","1.5",3],["1084","1.5",3],["1084","1.6",4]]){
 const g=generateGame(seed);
 let s={...start(seed),rules,economyRev:rev};
 for(let w=0;w<8;w++){
   if(w)s=plan({...s,week:w},g);
   const target=p=>p.sector===s.order.target;
   const buy=s.owned.some(target)?null:g.turns[w].market.find(p=>target(p)&&marketPrice(p,s.owned)<s.cash);
   s=closeWeek(operate(s,g,buy?.id??null,"order"),g);
 }
 console.log(seed,rules,s.history.map(h=>[Math.round(h.total),h.combo?.id||h.combo?.type,h.rows.map(r=>r.id).join("/")]));
}
