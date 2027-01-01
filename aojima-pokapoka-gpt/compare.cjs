// node compare.cjs [directory] [first seed] [count]
// All strategies use the same buy rule and the same team selection rule.
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const dir=process.argv[2]||__dirname,first=Number(process.argv[3]||0),n=Number(process.argv[4]||1000);
const core=["economy.js","game.js"].map(f=>readFileSync(join(dir,f),"utf8")).join("\n");
const {start,plan,generateGame,marketPrice,operate,allocation,closeWeek,NEWS_TEXT,sectorById,regionById}=
  new Function(core+"\nreturn {start,plan,generateGame,marketPrice,operate,allocation,closeWeek,NEWS_TEXT,sectorById,regionById}")();

// Only public clues. One point for each positive signal, minus one per negative.
// Direction from headlines, not the hidden factor or realized sector return.
function signal(p,{newspaper,local,rumor,momentum}){
  const sector=sectorById(p.sector),news=newspaper.replace("【速報】","");
  const weights={
    weather:{tourism:1,transport:1,agriculture:1,service:-1},
    trade:{industry:1,transport:1},festival:{tourism:1,transport:1}
  };
  let score=0;
  for(const [k,text] of Object.entries(NEWS_TEXT)){
    score+=(weights[k][p.sector]||0)*(Number(news===text.pos)-Number(news===text.neg));
  }
  if(rumor.includes(sector.rumor))score++;
  if(local.startsWith(regionById(p.region).place))score+=local.includes("好調")?1:-1;
  if(Math.abs(momentum[p.sector])>=.03)score+=Math.sign(momentum[p.sector]);
  return score;
}
function run(seed,mode){
  const g=generateGame(seed);
  let s=start(seed);
  for(let week=0;week<8;week++){
    if(week)s=plan({...s,week},g);
    const t=g.turns[week],target=p=>p.sector===s.order.target;
    const buy=s.owned.some(target)?null:t.market.find(p=>target(p)&&marketPrice(p,s.owned)<s.cash);
    const b=operate(s,g,buy?.id??null,"order");
    if(mode!=="order"){
      const {team,max}=allocation(b,g);
      const scores=team.map(p=>signal(p,t));
      const best=scores.indexOf(Math.max(...scores));
      const weak=Math.max(...scores.filter((_,i)=>target(team[i])))<scores[best];
      // Skip the request only if every target trails the best by at least two.
      if(mode==="news"||(weak&&team.every((p,i)=>!target(p)||scores[i]<=scores[best]-2))){
        b.chips=team.map(()=>2);
        b.chips[best]=max;
        if(team.length===2)b.chips[1-best]=3;
      }
    }
    s=closeWeek(b,g);
  }
  return {total:s.history.at(-1).total,stamps:s.stamps};
}
const strategies=["order","news","mixed"];
const results=strategies.map(k=>Array.from({length:n},(_,i)=>run(String(first+i),k)));
for(const [j,rows] of results.entries()){
  const a=rows.map(x=>x.total).sort((x,y)=>x-y);
  console.log(strategies[j],{
    median:Math.round((a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2),
    S:a.filter(x=>Math.round(x)>=4100).length,D:a.filter(x=>Math.round(x)<1700).length,
    stamps:(rows.reduce((v,r)=>v+r.stamps,0)/n).toFixed(2),
    vsOrder:["gt","eq","lt"].map((_,k)=>rows.filter((r,i)=>Math.sign(Math.round(r.total)-Math.round(results[0][i].total))===1-k).length)
  });
}
