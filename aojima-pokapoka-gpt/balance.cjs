// node balance.cjs [first seed] [count] — isolate thresholds and cash awards.
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const src=["economy.js","game.js"].map(f=>readFileSync(join(__dirname,f),"utf8")).join("\n");
const {start,generateGame,plan,operate,marketPrice,closeWeek}=new Function(src+"\nreturn {start,generateGame,plan,operate,marketPrice,closeWeek}")();
const first=Number(process.argv[2]||0),n=Number(process.argv[3]||1000);
function play(g,award){
  let s=start(g.seed);
  for(let week=0;week<8;week++){
    if(week)s=plan({...s,week},g);
    if(s.order.portBonus)s.order.portBonus=award;
    const target=p=>p.sector===s.order.target;
    const buy=s.owned.some(target)?null:g.turns[week].market.find(p=>target(p)&&marketPrice(p,s.owned)<s.cash);
    s=closeWeek(operate(s,g,buy?.id??null,"order"),g);
  }
  return s.history.at(-1).total;
}
for(const award of [10,15,20]){
  const scores=Array.from({length:n},(_,i)=>play(generateGame(String(first+i)),award)).sort((a,b)=>a-b);
  const count=k=>scores.filter(x=>Math.round(x)<k).length;
  console.log({award,median:Math.round((scores[Math.floor(n/2)]+scores[Math.floor((n-1)/2)])/2),
    D1700:count(1700),D1650:count(1650),D1600:count(1600),S:n-count(4100)});
}
