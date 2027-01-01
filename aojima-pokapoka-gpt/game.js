"use strict";
// Only plain data goes into the save file. A week's purchases and sales stay
// provisional until closeWeek, so changing one's mind never rerolls the island.
const sum = a => a.reduce((x,y)=>x+y,0);
const worth = (list,cash) => cash + sum(list.map(p=>p.asset));
const tired = [0,0,.04,.12];
const stages = ["小さな船着き場","朝市オープン","風車が完成","定期船が就航","港まつり開催"];
function start(seed) {
  const island = generateGame(seed);
  return plan({
    seed, rules:"1.1", cash:INITIAL_FUNDS, owned:island.initialOwned.map(cloneProperty),
    week:0, history:[], carry:0, streak:0, region:null, discoveries:{}, stamps:0
  }, island);
}
function plan(s,g){
  const t = g.turns[s.week];
  const pool = [...s.owned, ...t.market.filter(p=>marketPrice(p,s.owned)<s.cash)];
  const sectors = [...new Set(pool.map(p=>p.sector))];
  const random = makeRng(s.seed+"/order/"+s.week);
  const target = random.pick(sectors);
  const n = random.pick([4,5,6]);
  // A game already in progress keeps its original payouts until the next start.
  const order = s.rules==="1.1"
    ? {target,n,reward:3*n+s.week,profitBonus:6*n+2*s.week,portBonus:s.stamps%2?10:0}
    : {target,n,reward:10*n+3*s.week};
  return {...s, phase:"market", order, sell:[], buy:null, ids:[], chips:[]};
}
function portfolio(s,g) {
  const sold=s.owned.filter(p=>s.sell.includes(p.id));
  const list=s.owned.filter(p=>!s.sell.includes(p.id));
  let cash=s.cash+sum(sold.map(sellValue));
  const offer=g.turns[s.week]?.market.find(p=>p.id===s.buy);
  if (offer) {
    const price=marketPrice(offer,list);
    cash-=price;
    list.push(cloneProperty({...offer,price}));
  }
  return {list,cash,sold,total:worth(list,cash)};
}
function groups(list) {
  if(list.length<=3) return [list];
  const out=[];
  for(let a=0;a<list.length-2;a++)
    for(let b=a+1;b<list.length-1;b++)
      for(let c=b+1;c<list.length;c++) out.push([list[a],list[b],list[c]]);
  return out;
}
function comboFor(s,g,team,preview=true) {
  return evaluateCombo(team,preview?s.discoveries:null,s,g.turns[s.week]);
}
function suggest(s,g,list,must,goal="combo"){
  const options=groups(list).filter(team=>must==null||team.some(p=>p.id===must));
  const score=team=>{
    const mult=comboFor(s,g,team)?.mult||1;
    const order=team.some(p=>p.sector===s.order.target);
    const wear=sum(team.map(p=>tired[p.fatigue]));
    return mult + (order?(goal==="order"?5:0.03):0) - wear*(goal==="rest"?30:0.05)
      + groupBonus(list,team).amount/100000;
  };
  return options.sort((a,b)=>score(b)-score(a))[0];
}
function balanced(s,team,goal="combo"){
  const ids=team.map(p=>p.id);
  const total=CHIPS+s.carry;
  const chips=team.map((_,i)=>Math.floor(total/team.length)+Number(i<total%team.length));
  if(goal==="order"){
    const isTarget=team.map(p=>p.sector===s.order.target);
    const k=isTarget.indexOf(true);
    let count=sum(chips.map((n,i)=>isTarget[i]?n:0));
    // Two targets already have at least six chips. Move only the shortfall.
    while(k>=0 && count<s.order.n){
      const top=Math.max(...chips.map((n,i)=>isTarget[i]?0:n));
      const j=chips.findIndex((n,i)=>!isTarget[i]&&n===top);
      chips[j]--; chips[k]++; count++;
    }
  }
  return {...s,ids,chips};
}
function operate(s,g,buy,goal="combo"){
  if(!g.turns[s.week].market.some(p=>p.id===buy)&&buy!==null) return s;
  const next={...s,buy,phase:"operate"};
  const {list,cash}=portfolio(next,g);
  if(cash<=0) return s;
  return balanced(next,suggest(next,g,list,buy,goal),goal);
}
function allocation(s,g) {
  const p=portfolio(s,g);
  const team=s.ids.map(id=>p.list.find(x=>x.id===id));
  const reserve=CHIPS+s.carry-sum(s.chips);
  const required=Math.min(3,p.list.length);
  const max=(required===3?6:7)+s.carry;
  const valid=s.phase==="operate" && p.cash>0 && required>=2 &&
    team.length===required && new Set(team).size===required && team.every(Boolean) &&
    s.chips.length===required && s.chips.every(n=>Number.isInteger(n)&&n>=1&&n<=max) &&
    reserve>=0 && reserve<=RESERVE_CAP;
  const count=sum(team.map((x,i)=>x?.sector===s.order.target?s.chips[i]:0));
  return {...p,team,reserve,required,max,valid,count};
}
function closeWeek(s,g){
  const {list,cash,team,reserve,valid,count,sold}=allocation(s,g);
  if(!valid) throw Error("配分を確認してください");
  const w=s.week,t=g.turns[w];
  const rows=team.map((p,i)=>{
    const base=t.sectorReturns[p.sector]+t.regionMods[p.region]+g.noise[p.id][w];
    const rate=propertyRate(p,clamp(base,-.6,1.2),g.growthDraw[p.id][w])-tired[p.fatigue];
    const profit=s.chips[i]*cash/CHIPS*rate;
    const growth=rate>0?p.asset*assetGrowthRate(p,rate):0;
    return {id:p.id,title:p.title,sector:p.sector,chips:s.chips[i],rate,profit,growth};
  });
  const net=sum(rows.map(r=>r.profit));
  const combo=comboFor(s,g,team,false);
  const failed=!!combo?.requiresAllProfit&&rows.some(r=>r.rate<=0);
  const mult=net>0&&!failed&&combo?effectiveMult(combo.mult,s.chips):1;
  const bonus=groupBonus(list,team);
  const strength=comboStrength(mult,bonus);
  const vol=comboVolatility(g,w,strength);
  const extra=net>0?(net*(mult-1)+bonus.amount)*vol:0;
  const gain=Math.max(10-cash,applyGainCap(net+extra,cash));
  const fulfilled=count>=s.order.n;
  const targetNet=sum(rows.filter(r=>r.sector===s.order.target).map(r=>r.profit));
  const baseReward=fulfilled?s.order.reward:0;
  const profitBonus=fulfilled&&targetNet>0?(s.order.profitBonus||0):0;
  const portBonus=fulfilled?(s.order.portBonus||0):0;
  const reward=baseReward+profitBonus+portBonus;
  const newCash=cash+gain+reward;
  const owned=list.map(p=>{
    const r=rows.find(r=>r.id===p.id);
    return {...p,asset:p.asset+(r?.growth||0),fatigue:clamp(p.fatigue+(r?1:-2),0,3)};
  });
  const discoveries={...s.discoveries};
  const found=detectHiddenCombos(team,t).filter(c=>!discoveries[c.id]);
  found.forEach(c=>discoveries[c.id]=c);
  const region=team.length===3&&team.every(p=>p.region===team[0].region)?team[0].region:null;
  const streak=region?(s.region===region?s.streak+1:1):0;
  const before=worth(s.owned,s.cash);
  const total=worth(owned,newCash);
  const carry=w<TURNS-1?reserve:0;
  const record={rows,net,mult,combo,failed,extra,gain,reward,before,total,carry,found,
    baseReward,profitBonus,portBonus,targetNet,target:s.order.target,
    payoutNote:extra>0?volatilityLabel(vol,strength):"",
    extraBase:net>0?net*(mult-1)+bonus.amount:0,
    trades:worth(list,cash)-before, growth:sum(rows.map(r=>r.growth)),
    bought:list.find(p=>p.id===s.buy)?.title??null, sold:sold.map(p=>p.title),
    sectors:t.sectorReturns,regions:t.regionMods};
  return {...s,cash:newCash,owned,region,streak,discoveries,carry,stamps:s.stamps+Number(fulfilled),
    history:[...s.history,record],phase:w===TURNS-1?"final":"report",buy:null,sell:[],ids:[],chips:[]};
}
