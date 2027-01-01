// node test.cjs — no packages, no network, no writes
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const vm=require("node:vm");
const {join}=require("node:path");
const src=file=>readFileSync(join(__dirname,file),"utf8");
const core=["economy.js","game.js"].map(src).join("\n");
const model=new Function(core+"\nreturn {start,plan,portfolio,operate,balanced,suggest,allocation,closeWeek,generateGame,marketPrice,worth,applyGainCap,comboEffectiveness,gradeFor,settleWithReview,movableChips,comboFor,effectiveMult,reservePlan,economyRev,teamNotes,typeEffect,propertyRate,isBargain,groupBonus,catalog,catalog14,catalog15,cloneProperty,detectHiddenCombos,evaluateCombo}")();
const {start,plan,portfolio,operate,balanced,suggest,allocation,closeWeek,generateGame,marketPrice,worth}=model;
// Price after region demand, rate caps and team effects.
assert(model.isBargain(.98)&&!model.isBargain(.98001)&&!model.isBargain(undefined));
const lot={asset:200,price:190,sector:"tourism",region:"north",efficiency:1,fatigue:0,type:"growth"};
assert(model.isBargain(marketPrice(lot,[])/lot.asset));
assert(!model.isBargain(marketPrice(lot,[lot,lot])/lot.asset));
const effect=(p,b,d,t)=>model.typeEffect(p,b,d,t,model.propertyRate(p,b,d));
assert.equal(effect(lot,0,.05,0).kind,"windfall");
assert.equal(effect(lot,0,.07,0),null);
assert.equal(effect(lot,.8,.05,0),null); // capped either way
const defensive={...lot,type:"stable",asset:300};
assert.equal(effect(defensive,-.1,.8,-.2).kind,"shield");
assert.equal(effect(defensive,-.1,.8,.2),null);
assert.equal(effect(defensive,-.5,.8,-.2),null);
const trio=["agriculture","service","industry"].map(sector=>({sector,efficiency:1.05}));
assert.deepEqual(model.teamNotes(trio,trio.map(()=>({rate:.01}))),["quality","weather"]);
assert.deepEqual(model.teamNotes(trio,[{rate:1},{rate:1},{rate:0}]),["quality"]);
assert.deepEqual(model.teamNotes(trio.slice(1),[]),[]);
assert.equal(model.applyGainCap(400,1000),310);
assert.equal(model.comboEffectiveness([3,3,4]),1);
// Order allocation uses the total of all matching properties, in every slot.
for(let carry=0;carry<=3;carry++)for(const n of [4,5,6]){
  for(const mask of [0,1,2,3,4,5,6,7]){
    const team=[0,1,2].map(id=>({id,sector:mask&(1<<id)?"agriculture":"tourism"}));
    const state={carry,order:{n,target:"agriculture"}};
    const initial=balanced(state,team).chips;
    const result=balanced(state,team,"order").chips;
    const count=a=>a.reduce((v,x,i)=>v+((1<<i)&mask?x:0),0);
    if(!mask||count(initial)>=n)assert.deepEqual(result,initial);
    else assert.equal(count(result),n);
    assert.equal(result.reduce((v,x)=>v+x,0),10+carry);
    assert(result.every(x=>x>=1&&x<=6+carry));
  }
}
const legacy=start("20270101");
delete legacy.rules;
delete legacy.economyRev;
assert.equal(model.economyRev(legacy),1);
for(const rules of ["1.1","1.2"])assert.equal(model.economyRev({rules}),2);
assert.equal(model.economyRev({rules:"1.2",economyRev:3}),3);
const example={chips:[4,3,3],order:{target:"a",n:4},week:0};
const allocationExample={team:["a","b","c"].map(sector=>({sector})),max:6,count:4,reserve:0};
assert.deepEqual(model.movableChips(example,allocationExample,{mult:1}),[false,true,true]);
assert.deepEqual(model.movableChips(example,allocationExample,{mult:1.5}),[false,false,false]);
assert.deepEqual(model.reservePlan(example,allocationExample,3),[4,1,2]);
assert.equal(model.reservePlan({...example,chips:[6,2,2],order:{target:"a",n:6}},{...allocationExample,count:6},3),null);
const legacyGame=generateGame(legacy.seed);
const oldPlan=plan({...legacy,week:1,stamps:1},legacyGame);
assert.deepEqual(oldPlan.order,{target:oldPlan.order.target,n:oldPlan.order.n,reward:10*oldPlan.order.n+3});
const oldReport=closeWeek(operate(oldPlan,legacyGame,null),legacyGame).history.at(-1);
assert.equal(oldReport.portBonus+oldReport.profitBonus,0);
// Older games retain both C cutoffs and reward formulas.
for(const rules of [undefined,"1.1","1.2"]){
  const state={...legacy,rules};
  const line=rules==="1.2"?1600:1700;
  assert.equal(model.gradeFor(state,line-.51).grade,"D級");
  assert.equal(model.gradeFor(state,line-.5).grade,"C級");
  assert.equal(model.gradeFor(state,2400).grade,"B級");
  const o=plan({...state,week:1,stamps:1},legacyGame).order;
  assert.equal(o.reward,rules?3*o.n+1:10*o.n+3);
  assert.equal(o.portBonus,rules?10:undefined);
}
// Same holdings and market for both team suggestions. Buy from cards 2–4
// to include weeks where the supply chain isn't already available.
function checkTeams(){
  let eligible=0,changed=0,better=0;
  for(let i=0;i<1000;i++){
    const seed=String(i),g=generateGame(seed);
    // Isolate the team-selection change using the same original 14 combos.
    let s={...start(seed),rules:"1.2",economyRev:2};
    for(let week=0;week<8;week++){
      if(week)s=plan({...s,week},g);
      const buy=g.turns[week].market.slice(1).find(p=>marketPrice(p,s.owned)<s.cash);
      const a=operate(s,g,buy?.id??null);
      const {list}=portfolio(a,g);
      const matches=t=>t.filter(p=>p.sector===s.order.target).length;
      if(matches(list)>=2){
        eligible++;
        const old=suggest({...a,rules:"1.1"},g,list,null,"order");
        const now=suggest(a,g,list,null,"order");
        const mult=t=>model.effectiveMult(model.comboFor(a,g,t)?.mult||1,balanced(a,t,"order").chips);
        if(old.some((p,j)=>p!==now[j])){
          changed++;
          assert(matches(now)>=2);
          if(mult(now)>mult(old))better++;
        }
      }
      s=closeWeek(a,g);
    }
  }
  assert(better>0);
  console.log("Repeated target",{eligible,changed,better});
}
checkTeams();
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
    if(Number(seed)<100){
      const withReview=model.settleWithReview(b,g);
      const record=withReview.history.at(-1);
      if(record.review){
        const {chips,total,gain,reward}=record.review;
        const alt={...b,chips};
        assert.equal(allocation(alt,g).reserve,q.reserve);
        const h=closeWeek(alt,g).history.at(-1);
        assert.deepEqual([total,gain,reward],[h.total,h.gain,h.reward]);
        delete record.review;
      }
      assert.deepEqual(withReview,next);
      const preview=model.comboFor(b,g,q.team);
      for(let n=0;n<=3;n++){
        const chips=model.reservePlan(b,q,n);
        if(w===7){assert.equal(chips,null);continue}
        if(!chips){
          assert(q.count>=s.order.n);
          assert(10+s.carry-n<s.order.n+q.team.filter(p=>p.sector!==target).length);
          continue;
        }
        const alt=allocation({...b,chips},g);
        assert(alt.valid&&alt.reserve===n);
        assert(q.count<s.order.n||alt.count>=s.order.n);
        assert(chips.every((x,i)=>n>q.reserve?x<=b.chips[i]:x>=b.chips[i]));
      }
      model.movableChips(b,q,preview).forEach((canMove,i)=>{
        if(!canMove)return;
        for(let j=0;j<b.chips.length;j++){
          if(i===j||b.chips[j]>=q.max)continue;
          const chips=b.chips.slice();chips[i]--;chips[j]++;
          const moved=allocation({...b,chips},g);
          assert(moved.valid);
          assert(q.count<s.order.n||moved.count>=s.order.n);
          assert(model.effectiveMult(preview?.mult||1,chips)>=model.effectiveMult(preview?.mult||1,b.chips));
        }
      });
    }
    if(seed==="0")assert.deepEqual(next,closeWeek(JSON.parse(JSON.stringify(b)),generateGame(seed)));
    if(strategy==="order")assert.equal(next.stamps,w+1);
    const h=next.history.at(-1);
    assert(Math.abs(h.total-h.before-h.trades-h.growth-h.gain-h.reward)<1e-7);
    const done=q.count>=s.order.n;
    const targetProfit=h.rows.filter(r=>r.sector===target).reduce((x,r)=>x+r.profit,0);
    assert.equal(h.baseReward,done?3*s.order.n+w:0);
    assert.equal(h.profitBonus,done&&targetProfit>0?6*s.order.n+2*w:0);
    assert.equal(h.portBonus,done&&s.stamps%2===1?10:0);
    assert.equal(h.reward,h.baseReward+h.profitBonus+h.portBonus);
    assert.equal(next.stamps,s.stamps+Number(done));
    if(h.extra===0)assert.equal(h.payoutNote,"");
    assert.equal(h.before,worth(s.owned,s.cash));
    assert.equal(h.linkBase,model.groupBonus(q.list,q.team).amount);
    for(const r of h.rows){
      if(!r.effect)continue;
      assert(r.rate>r.effect.without);
      if(r.effect.kind==="shield")assert(r.type==="stable"&&r.rate>=-.05&&h.sectors[r.sector]<0);
      else assert(r.type==="growth"&&g.growthDraw[r.id][w]<.07);
    }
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
// Replay saved examples against real islands. A stamp must be attainable
// without editing a property, the week's return, the available chips or cash.
const {catalog,detectHiddenCombos,evaluateCombo}=model;
assert.equal(catalog.length,30);
assert.equal(catalog.filter(c=>c.mult!=null).length,21);
const examples=JSON.parse(src("combo-examples.json"));
for(const c of catalog){
  const {seed,actions}=examples[c.id];
  const g=generateGame(seed);
  let s=start(seed);
  for(const [week,[sell,buy,ids,chips]] of actions.entries()){
    if(week)s=plan({...s,week},g);
    assert(s.owned.length-sell.length>=2&&sell.every(id=>s.owned.some(p=>id===p.id)));
    const op=operate({...s,sell},g,buy);
    const b={...op,ids,chips};
    const a=allocation(b,g);
    assert.equal(b.buy,buy);
    assert(a.valid&&a.cash>0);
    const before=JSON.stringify(b);
    const next=model.settleWithReview(b,g);
    assert.equal(JSON.stringify(b),before);
    const h=next.history.at(-1);
    assert.deepEqual(h.found.map(x=>x.id),h.matched.filter(id=>!s.discoveries[id]));
    assert(!h.combo?.id||catalog.find(x=>x.id===h.combo.id).mult>1);
    assert.equal(new Set(h.matched).size,h.matched.length);
    if(h.failed)assert.equal(h.mult,1);
    if(h.combo?.hidden&&!s.discoveries[h.combo.id])
      assert.notEqual(model.comboFor(b,g,a.team)?.id,h.combo.id);
    s=next;
  }
  assert(s.history.at(-1).found.some(x=>x.id===c.id),c.id);
}
const fishTeam=["漁船団（2号店）","缶詰工場","生活雑貨店"].map((x,i)=>({
  ...lot,type:"stable",title:"珊瑚浜・"+x,sector:["agriculture","industry","service"][i],
  stage:["raw","mid","sale"][i],buyRatio:.99
}));
assert.equal(evaluateCombo(fishTeam,{},null,{}).mult,2.65);
assert.equal(evaluateCombo(fishTeam,null,null,{},model.catalog14).mult,2.65);
assert.equal(evaluateCombo(fishTeam,{seafood:{}},null,{}).mult,2.85);
assert(evaluateCombo(fishTeam,null,null,{}).requiresAllProfit);
assert.equal(detectHiddenCombos(fishTeam,{},model.catalog14).some(c=>c.id==="seafood"),false);
assert.equal(model.economyRev({rules:"1.5"}),3);
assert.equal(model.economyRev(start("16")),4);
assert.equal(model.catalog15.filter(c=>c.mult).length,20);
assert.deepEqual(catalog.map(c=>c.id),model.catalog15.map(c=>c.id));
const grownTeam=fishTeam.map((p,i)=>({...p,title:"日用品店",sector:"service",stage:"sale",type:"growth",buyRatio:.95,asset:250,acquiredAsset:220,efficiency:1}));
const hasCombo=(team,id,pool)=>detectHiddenCombos(team,{},pool).some(c=>c.id===id);
for(const id of ["small-growth","deep-value"]){
  assert(hasCombo(grownTeam,id));
  assert(!hasCombo(grownTeam,id,model.catalog15));
}
assert(!hasCombo(grownTeam,"size-small"));
assert(!hasCombo([{...grownTeam[0],acquiredAsset:221},...grownTeam.slice(1)],"small-growth"));
assert(!hasCombo([{...grownTeam[0],buyRatio:.95001},...grownTeam.slice(1)],"deep-value"));
assert.equal(model.cloneProperty(grownTeam[0]).acquiredAsset,220);
const low=grownTeam.map(p=>({...p,type:"stable"}));
assert.equal(evaluateCombo(low,{},null,{}).mult,1.5);
assert.equal(evaluateCombo(low,null,null,{}).id,"deep-value");
assert.equal(evaluateCombo(low,{"deep-value":{}},null,{}).mult,1.65);
assert.notEqual(evaluateCombo(low,null,null,{},model.catalog15).id,"deep-value");
// Play the two examples from the review notes under both sets of rules.
for(const old of [false,true]){
  const setup=seed=>old?{...start(seed),rules:"1.5",economyRev:3}:start(seed);
  const island=generateGame("13");
  const first=closeWeek(operate(setup("13"),island,3),island).history[0];
  assert.equal(first.matched.includes("small-growth"),!old);
  if(!old)assert.equal(first.mult,1.65);
  const g=generateGame("45");
  let s=setup("45");
  for(const [week,title] of ["リゾートホテル","海水浴場","祭り劇場"].entries()){
    if(week)s=plan({...s,week},g);
    const offer=g.turns[week].market.find(p=>p.title.endsWith("・"+title));
    const b=operate(s,g,offer.id);
    const a=balanced(b,portfolio(b,g).list.slice(-3));
    assert(allocation(a,g).valid);
    s=closeWeek(a,g);
  }
  const h=s.history[2];
  assert.equal(h.matched.filter(id=>id==="deep-value").length,1);
  assert.equal(s.discoveries["deep-value"].mult,old?null:1.65);
  assert.equal(h.combo?.id==="deep-value",!old);
  if(!old)assert.equal(h.mult,1.65);
}
console.log("30 discovery examples OK");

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
assert(els.app.innerHTML.includes("3件とも黒字が条件"));
assert(els.app.innerHTML.includes("勢い →")&&els.app.innerHTML.includes("運輸に期待"));
click("compare");
assert.equal(els.modal.innerHTML.split('data-do="inspect:').length,5);
for(const [r,label] of [[.95,"95.0%"],[.95001,"95%超"],[.951,"95.1%"],[.98,"98.0%"],[.98001,"98%超"]]){
  assert.equal(play("ratioLabel("+r+")"),label);
}
click("inspect:4");
assert(els.modal.innerHTML.includes("割安　95.0%")&&els.modal.innerHTML.includes("比較に戻る"));
click("compare");click("inspect:3");click("buy:3");click("closeWeek");
assert(els.app.innerHTML.includes("特別収益なしなら +3.9%")&&els.app.innerHTML.includes("連携型1件"));
click("retry");click("restart");
click("news");assert(els.modal.innerHTML.includes("5業種の相性"));click("close");
const failed=play('failedCombo({failed:true,net:1,rows:[{title:"甲",rate:-.0001},{title:"乙",rate:0},{title:"丙",rate:.1}]})');
assert(failed.includes("甲")&&failed.includes("微損")&&failed.includes("乙")&&!failed.includes("丙"));
assert(play('effectLine({effect:{kind:"shield",without:-.1},rate:-.02})').includes("円熟型の守り"));
click("buy:2");
click("hold:3");
assert(els.app.innerHTML.includes("今週7枚 → 来週13枚"));
assert.equal(play('s.chips.join()'),"4,1,2");
click("hold:1");click("revert");
assert.equal(play('s.chips.join()'),"4,3,3");
click("minus:0");
assert(els.app.innerHTML.includes('class="receive"')&&!els.app.innerHTML.includes('class="movable"'));
click("plus:1");click("closeWeek");
assert.equal(els.app.innerHTML.split('class="details review" open').length,2);
assert.equal(play('Math.round(s.history[0].total)-Math.round(s.history[0].review.total)'),-22);
assert(els.app.innerHTML.includes("依頼優先と比べる"));
click("retry");click("restart");
for(const act of ["guide","album","menu","records","port","news","holdings","owned:0","close","detail:2","buy:2","back","skip","back"])click(act);
for(let w=0;w<8;w++){
  if(w)click("next");
  if(w===1){click("sell:0");assert(els.app.innerHTML.includes("unsell:0"));click("unsell:0");
    assert(play("s.sell.length===0"));click("sell:0");click("undo")}
  const card=play('g.turns[s.week].market.find(p=>marketPrice(p,s.owned)<s.cash)');click(card?'buy:'+card.id:'skip');
  click("auto:combo");click("auto:rest");click("auto:order");
  click("even");click("minus:0");click("plus:1");
  if(w===1){
    const ids=play("s.ids.join()");
    play('action(["select",s.ids[0]])');click("cancelSwap");
    assert(play("swap===null"));assert.equal(play("s.ids.join()"),ids);
  }
  if(w===1)play('action(["select",s.ids[0]]);action(["select",s.owned.find(p=>!s.ids.includes(p.id))?.id??s.ids[0]])');
  assert(play("JSON.stringify(s)===JSON.stringify(restore())"));
  if(w===7)assert(!els.app.innerHTML.includes("hold:"));
  click("closeWeek");click("records");click("close");
  assert(!els.app.innerHTML.includes("NaN"));
}
assert(play('s.phase==="final"&&records.length===1'));
assert(els.app.innerHTML.includes(play("rankFor(Math.round(s.history.at(-1).total)).comment")));
const collected=play("Object.keys(album).length");
assert(collected>0);
click("retry");
assert.equal(play("Object.keys(restore().discoveries).length"),0);
assert.equal(play("Object.keys(album).length"),collected);
click("album");assert(els.modal.innerHTML.includes("通算 "+collected+"/30"));click("close");
assert(play('s.phase==="market"&&s.week===0&&records.length===1'));
play('records=[{rules:"1.1",seed:s.seed,score:5555},{seed:s.seed,score:6666}]');
click("records");
assert.equal(els.modal.innerHTML.split("（旧）").length,3);
click("close");click("buy:2");click("hold:3");click("closeWeek");click("next");click("skip");
assert.equal(play("sum(s.chips)"),13);
// Legacy album data, multiple matches, repeat, reload, spoiler protection.
const oldBook=play('readAlbum({album:{value:{name:"バリュー投資"}},state:{discoveries:{esg:{}}}})');
assert(oldBook.value.legacy&&oldBook.esg.legacy&&!oldBook.value.count);
play('album=readAlbum({album:{value:{}}});registerWeek(album,{seed:"17",week:2,history:[{matched:["value","quality","quality"],before:1500,total:1480}]});save()');

play('restore()');
assert.equal(play('album.quality.count'),1);
assert.equal(play('album.quality.best'),-20);
assert.equal(play('album.quality.week'),3);
assert.equal(play('album.value.seed'),undefined);
play('registerWeek(album,{seed:"18",week:1,history:[{matched:["quality"],before:1100,total:1300}]})');
assert(play('album.quality.count===2&&album.quality.seed==="17"&&album.quality.best===200'));
click("album:found");
assert(els.modal.innerHTML.includes("初発見　島 17")&&els.modal.innerHTML.includes("旧版で発見済み"));
click("album:unknown");
assert(!els.modal.innerHTML.includes("造船王国")&&els.modal.innerHTML.includes("ヒントを見る"));
click("album:normal");
assert(els.modal.innerHTML.includes("観光満喫"));
play('album=readAlbum({album:{"deep-value":{},"small-growth":{}}});s.rules="1.5"');
click("album:deep-value");
assert(els.modal.innerHTML.includes("v1.5")&&els.modal.innerHTML.includes("200万円以下の成長型")&&!els.modal.innerHTML.includes("追加16種"));
assert(play('discoveryPanel({found:[{id:"deep-value"}]}).includes("記念")'));
play('s.rules="1.6"');
click("album:found");
assert(els.modal.innerHTML.includes("220万円以下の成長型")&&els.modal.innerHTML.includes("×1.65"));
console.log("OK");
