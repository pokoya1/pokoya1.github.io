// node carry.cjs [first seed] [count]
// The purchase and team logic and public signals match compare.cjs.
const {run,model:{allocation,reservePlan,comboFor,effectiveMult}}=require("./compare.cjs");
const first=Number(process.argv[2]||3000),n=Number(process.argv[3]||3000);
function policy(mode){
  return (s,g,signal)=>{
    if(s.week===7)return s.chips;
    const a=allocation(s,g);
    if(mode==="alternate"){
      if(s.week%2)return s.chips;
    }else if(a.team.reduce((v,p)=>v+signal(p,g.turns[s.week]),0)>=0)return s.chips;
    const mult=comboFor(s,g,a.team)?.mult||1;
    for(let k=mode==="one"?1:3;k>0;k--){
      const plan=reservePlan(s,a,k);
      if(!plan)continue;
      if(mode==="protect"&&effectiveMult(mult,plan)<effectiveMult(mult,s.chips))continue;
      return plan;
    }
    return s.chips;
  };
}
let baseline;
for(const mode of ["order","alternate","one","protect","three"]){
  const strategy=mode==="order"?mode:policy(mode);
  const rows=Array.from({length:n},(_,i)=>{
    const r=run(String(first+i),strategy);
    if(r.stamps!==8)throw Error("order missed");
    return r.total;
  });
  baseline??=rows;
  const sorted=rows.slice().sort((x,y)=>x-y);
  const median=Math.round((sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2);
  const vsOrder=[1,0,-1].map(k=>rows.filter((x,i)=>Math.sign(Math.round(x)-Math.round(baseline[i]))===k).length);
  console.log(mode,{median,vsOrder,S:rows.filter(x=>Math.round(x)>=4100).length,D:rows.filter(x=>Math.round(x)<1600).length});
}
