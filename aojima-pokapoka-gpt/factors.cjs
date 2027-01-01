// node factors.cjs [first seed] [count] [scenario ...]
// Run each experiment in its own JS closure. No changes to the saved game.
"use strict";
const fs=require("node:fs"),path=require("node:path");
const {signal}=require("./compare.cjs");
const src=["economy.js","game.js"].map(f=>fs.readFileSync(path.join(__dirname,f),"utf8")).join("\n");
const first=Number(process.argv[2]||0),N=Number(process.argv[3]||1500);
const scenarios={
  base:{}, prices:{growth:1.07,stable:.95}, linkage:{linkage:1.03},
  cap:{cap:.30,keep:.30}, higher:{cap:.32,keep:.30},
  both:{growth:1.07,stable:.95,linkage:1.03,cap:.30,keep:.30}
};
const styles=["order","blend","custom","growth","stable","linkage"];
function engine(params){
  return new Function("params",src+`
    for(const k of Object.keys(PROP_TYPES))if(params[k])PROP_TYPES[k].priceFactor=params[k];
    if(params.cap){GAIN_SOFT_CAP_RATE=params.cap;GAIN_SOFT_CAP_KEEP=params.keep}
    return {start,plan,generateGame,marketPrice,operate,allocation,closeWeek,comboFor,
      effectiveMult,propertyRate,assetGrowthRate,clamp};`)(params);
}
// Test every property at every week's climate. No fatigue or previous growth.
function standalone(m){
  const types={};
  for(let i=0;i<500;i++){
    const g=m.generateGame(String(i));
    for(const p of [...g.initialOwned,...g.turns.flatMap(t=>t.market)]){
      const a=types[p.type]??={n:0,sum:0,sq:0,pos:0,high:0,low:0,growth:0};
      g.turns.forEach((t,w)=>{
        const base=t.sectorReturns[p.sector]+t.regionMods[p.region]+g.noise[p.id][w];
        const r=m.propertyRate(p,m.clamp(base,-.6,1.2),g.growthDraw[p.id][w]);
        a.n++;a.sum+=r;a.sq+=r*r;a.pos+=r>0;a.high+=r>=.25;a.low+=r<=-.15;
        if(r>0)a.growth+=m.assetGrowthRate(p,r);
      });
    }
  }
  console.log("type n mean sd positive high low growth (%)");
  for(const [type,a] of Object.entries(types)){
    const avg=a.sum/a.n;
    console.log(type,a.n,...[avg,Math.sqrt(a.sq/a.n-avg*avg),a.pos/a.n,a.high/a.n,a.low/a.n,a.growth/a.n].map(x=>(x*100).toFixed(2)));
  }
}
function play(m,g,initial,style){
  let s=initial;
  for(let week=0;week<8;week++){
    if(week)s=m.plan({...s,week},g);
    const t=g.turns[week],target=p=>p.sector===s.order.target,price=p=>m.marketPrice(p,s.owned);
    const offers=t.market.filter(p=>price(p)<s.cash);
    // All use only known data. The type preferences affect purchases only.
    const quality=p=>signal(p,t)+10*(p.efficiency-1)+Number(price(p)/p.asset<=.98);
    const need=!s.owned.some(target);
    let buy=need?offers.find(target):null;
    if(style==="custom"){
      const best=offers.filter(p=>!need||target(p)).sort((x,y)=>quality(y)-quality(x))[0];
      if(best&&(need||(quality(best)>=2&&price(best)<=s.cash*.30)))buy=best;
    }else if(style==="blend"){
      const preference=s.owned.some(p=>p.type==="stable")?"growth":"stable";
      if(need)buy=offers.find(p=>target(p)&&p.type===preference)||buy;
    }else if(style!=="order"){
      buy=s.owned.length<5?offers.find(p=>p.type===style):null;
    }
    const b=m.operate(s,g,buy?.id??null,"order");
    if(style==="custom"){
      const a=m.allocation(b,g),mult=m.comboFor(b,g,a.team)?.mult||1;
      const score=a.team.map(p=>signal(p,t)+10*(p.efficiency-1)-[0,0,.4,1.2][p.fatigue]);
      // At most two moves. Preserve a fulfilled order and the displayed multiplier.
      for(let k=0;k<2;k++){
        let edge=0,choice;
        a.team.forEach((p,i)=>a.team.forEach((q,j)=>{
          if(score[j]-score[i]<=edge||b.chips[i]<=1||b.chips[j]>=a.max)return;
          const chips=b.chips.slice();chips[i]--;chips[j]++;
          if(m.effectiveMult(mult,chips)<m.effectiveMult(mult,b.chips))return;
          if(m.allocation({...b,chips},g).count<s.order.n)return;
          edge=score[j]-score[i];choice=chips;
        }));
        if(!choice)break;
        b.chips=choice;
      }
    }
    s=m.closeWeek(b,g);
  }
  return s.history.at(-1).total;
}
const requested=process.argv.slice(4);
if(!requested.length||requested.includes("base"))standalone(engine({}));
console.log("scenario style median p10 p90 S D (counts)",first,N);
for(const key of requested.length?requested:Object.keys(scenarios)){
  if(!Object.hasOwn(scenarios,key))throw Error(key);
  const m=engine(scenarios[key]),scores=styles.map(()=>[]);
  for(let i=first;i<first+N;i++){
    const g=m.generateGame(String(i)),s=m.start(String(i));
    styles.forEach((style,k)=>scores[k].push(play(m,g,s,style)));
  }
  scores.forEach((a,j)=>{
    a.sort((x,y)=>x-y);
    const med=Math.round((a[Math.floor((N-1)/2)]+a[Math.floor(N/2)])/2);
    console.log(key,styles[j],med,...[.1,.9].map(q=>Math.round(a[Math.ceil(q*N)-1])),
      a.filter(x=>Math.round(x)>=4100).length,a.filter(x=>Math.round(x)<1600).length);
  });
}
