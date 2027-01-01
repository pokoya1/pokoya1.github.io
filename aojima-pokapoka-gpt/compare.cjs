// node compare.cjs [directory] [first seed] [count]
// All strategies use the same buy rule and the same team selection rule.
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const dir=require.main===module&&process.argv[2]||__dirname,first=Number(process.argv[3]||0),n=Number(process.argv[4]||1000);
const core=["economy.js","game.js"].map(f=>readFileSync(join(dir,f),"utf8")).join("\n");
const model=new Function(core+"\nreturn {start,plan,generateGame,marketPrice,operate,allocation,closeWeek,rankFor,NEWS_TEXT,sectorById,regionById,reservePlan:typeof reservePlan==='function'?reservePlan:null,comboFor,effectiveMult}")();
const {start,plan,generateGame,marketPrice,operate,allocation,closeWeek,rankFor,NEWS_TEXT,sectorById,regionById}=model;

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
    if(typeof mode==="function"){
      b.chips=mode(b,g,signal);
    }else if(mode!=="order"){
      const {team,max}=allocation(b,g);
      const scores=team.map(p=>signal(p,t));
      const best=scores.indexOf(Math.max(...scores));
      const weak=team.every((p,i)=>!target(p)||scores[i]<=scores[best]-2);
      if(mode==="news"||(weak&&mode==="mixed")){
        b.chips=team.map(()=>2);
        b.chips[best]=max;
        if(team.length===2)b.chips[1-best]=3;
      }else if(mode==="spread"&&weak){
        b.chips=team.map((_,i)=>i===best?(team.length===3?4:7):3);
      }else if(mode==="read"||mode==="reverse"){
        // Move one chip only when this retains both the order and combo efficiency.
        const floor=team.length===3?Math.min(...b.chips):3;
        const direction=mode==="read"?1:-1;
        let move,edge=0;
        for(let i=0;i<team.length;i++)for(let j=0;j<team.length;j++){
          if(b.chips[i]<=floor||b.chips[j]>=max)continue;
          if(target(team[i])&&!target(team[j])&&allocation(b,g).count<=s.order.n)continue;
          const gain=direction*(scores[j]-scores[i]);
          if(gain>edge){edge=gain;move=[i,j]}
        }
        if(move){b.chips[move[0]]--;b.chips[move[1]]++}
      }
    }
    if(!allocation(b,g).valid)throw Error("Invalid allocation");
    s=closeWeek(b,g);
    if(["order","read","reverse"].includes(mode)&&s.stamps!==week+1)throw Error("Missed order");
  }
  return {total:s.history.at(-1).total,stamps:s.stamps};
}
module.exports={run,model,signal};
if(require.main===module){
const strategies=["order","news","mixed","spread","read","reverse"];
const results=strategies.map(k=>Array.from({length:n},(_,i)=>run(String(first+i),k)));
for(const [j,rows] of results.entries()){
  const a=rows.map(x=>x.total).sort((x,y)=>x-y);
  console.log(strategies[j],{
    median:Math.round((a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2),
    S:a.filter(x=>Math.round(x)>=4100).length,D:a.filter(x=>rankFor(Math.round(x)).grade==="D級").length,
    stamps:(rows.reduce((v,r)=>v+r.stamps,0)/n).toFixed(2),
    vsOrder:["gt","eq","lt"].map((_,k)=>rows.filter((r,i)=>Math.sign(Math.round(r.total)-Math.round(results[0][i].total))===1-k).length)
  });
}
}
