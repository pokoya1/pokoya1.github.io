"use strict";
const $=id=>document.getElementById(id);
const icons={
 book:"M12 6C8 3 5 4 2 4v15c4-1 6-1 10 1 4-2 6-2 10-1V4c-3 0-6-1-10 2v14",
 cup:"M6 3h12v5q0 7-6 7T6 8zM6 5H2q0 7 5 7m11-7h4q0 7-5 7M12 15v5m-5 1h10",
 menu:"M3 5h18M3 12h18M3 19h18",
 shop:"M4 12v9h16v-9M2 9l2-6h16l2 6q-2 6-5 1-2 4-5 0-3 4-5 0-3 5-5-1M9 21v-6h6v6",
 news:"M4 5h14v15H5q-3 0-3-3V9h2m14 11q4 0 4-3V8h-4M7 9h4v4H7zm7 0h1m-1 4h1m-8 3h8",
 right:"M9 5l7 7-7 7",arrow:"M3 12h17m-7-7 7 7-7 7",
 pin:"M19 10q0 5-7 12Q5 15 5 10a7 7 0 0 1 14 0M14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
 bag:"M3 7h18v14H3zm5 0V3h8v4M3 12h18m-9-2v5",
 star:"M12 2l3 7 7 .5-5.5 5 1.5 7-6-4-6 4 1.5-7-5.5-5L9 9z",
 chart:"M3 3v18h18M7 16v-4m5 4V8m5 8V4"
};
const icon=k=>k==="coin"?'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke="#8d5723" stroke-width="2" fill="#ffcd37"/><circle cx="12" cy="12" r="7" fill="#ed9b18" stroke="#fff39b" stroke-width="2"/><path d="M12 7v10" stroke="#fff596" stroke-width="3"/></svg>':
 `<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><path d="${icons[k]}"/></svg>`;
const btn=(act,label,cls="",off=false,description="")=>`<button data-do="${act}" class="${cls}" ${description?'aria-label="'+description+'"':""} ${off?"disabled":""}>${label}</button>`;
const esc=s=>String(s).replace(/[<>&"']/g,c=>"&#"+c.charCodeAt(0)+";");
const money=x=>fmt(x)+"万円";
const signed=n=>(Math.round(n)>0?"+":"")+money(n);
const color=n=>n<0?"neg":"pos";
const lineItem=(label,value,cls="")=>`<div class="row line"><span>${label}</span><b class="${cls}">${value}</b></div>`;
const delta=(label,n)=>lineItem(label,signed(n),color(n));
const nameOf=p=>p.title.split("・")[1];
const sector=p=>sectorById(p.sector).name;
const place=p=>regionById(p.region).place;
const sprite=p=>spriteHTML(SECTOR_SPRITES[p.sector].chibi,"sprite");
const scene=p=>`<canvas class="scene" aria-hidden="true" data-scene="${/漁船|漁港/.test(p.title)?"fish":p.sector}"></canvas>`;
const key="aojima.gpt.v1";
const today=()=>new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()).replaceAll("/","");
const seedOK=x=>typeof x==="string"&&/^[\w-]{1,24}$/.test(x);
const query=new URLSearchParams(location.search).get("seed");
let soundOn=false;
let records=[],album={},s,g,saved=true,timeout,swap=null,priorChips=null;
function restore(){
  try{
    const data=JSON.parse(localStorage.getItem(key));
    soundOn=data?.sound===true;
    if(data&&Array.isArray(data.records))records=data.records;
    const old=data?.state;
    album=readAlbum(data);
    if(seedOK(old?.seed)&&old.week>=0&&old.week<TURNS&&old.owned.length>=2&&Array.isArray(old.history))return old;
  }catch{}
  return start(seedOK(query)?query:today());
}
function save(){
  try{localStorage.setItem(key,JSON.stringify({state:s,records,album,sound:soundOn}));saved=true}
  catch{saved=false}
}
function notice(msg){
  clearTimeout(timeout);$("toast").textContent=msg;
  timeout=setTimeout(()=>$("toast").textContent="",2600)
}
function pop(title,body){
  $("modal").innerHTML=`<div class="row heading"><h2 id="dialogTitle">${title}</h2><button class="close" data-do="close" aria-label="閉じる">×</button></div><div class="body stack">${body}</div>`;
  if(!$("modal").open)$("modal").showModal();
  $("modal").scrollTop=0;paint()
}
function change(state,top=true,prior=null){
  priorChips=prior;
  $("modal").close();s=state;swap=null;save();render();
  if(top)window.scrollTo(0,0);
}
function hero(p){
  const level=Math.floor(s.stamps/2);
  return `<section class="hero">
    <canvas data-scene="port" data-level="${level}" aria-label="蒼島の港・${stages[level]}"></canvas>
    <div class="ledger">
      <div class="row"><span class="week">第 ${s.week+1} 週 / 8</span><div class="weeks">${Array.from({length:8},(_,i)=>`<i class="${i<s.history.length?"on":i===s.week?"now":""}"></i>`).join("")}</div></div>
      <div class="cash">総資産<b>${fmt(p.total)}</b>万円</div>
      <div class="split row"><span>現金 <b>${money(p.cash)}</b></span><span>物件 <b>${money(p.total-p.cash)}</b></span></div>
    </div>
    ${btn("port",`港 Lv.${level+1}　★ ${s.stamps}/8　›`,"harbor")}
  </section>`;
}
function trend(id){
  const m=g.turns[s.week].momentum[id];
  return m>=MOMENTUM_COMBO_MIN?"↗":m<=-MOMENTUM_COMBO_MIN?"↘":"→";
}
function order(a){
  const o=s.order, n=a?.count||0, name=sectorById(o.target).name;
  const guaranteed=o.reward+(o.portBonus||0);
  const unavailable=!(a||portfolio(s,g)).list.some(p=>p.sector===o.target);
  const sellingTarget=s.owned.some(p=>p.sector===o.target&&s.sell.includes(p.id));
  const status=a?(n>=o.n?"達成予定":n+"/"+o.n+"枚"):"";
  return `<div class="box order"><div class="row"><h2>${icon("star")}島からの依頼</h2><span class="tag">達成時 ＋${money(guaranteed)}</span></div>
   <p class="order-goal"><strong>${name}に合計${o.n}枚以上</strong><span class="trend">勢い ${trend(o.target)}</span>${status?`<b>${status}</b>`:""}</p>
   ${o.profitBonus?`<div>さらに${name}の合計運用益が黒字なら <b class="pos">＋${money(o.profitBonus)}</b></div>`:""}
   <small>${o.portBonus?"達成分に港の発展祝い10万円を含みます。":"達成で★を獲得。2つ集めると港が成長！"}</small>
   ${unavailable?`<div class="muted">${a?"対象なし。市場で売買を見直せます。" :sellingTarget?"対象物件を売却予定です。購入か売却取消で挑戦できます。":"市場の★が付いた物件を買うと挑戦できます。"}</div>`:""}
   ${a?`<span class="progress"><i style="width:${Math.min(100,n/o.n*100)}%"></i></span>`:""}</div>`
}
function headlines(t){
  // Summarize what the player can already read in the local paper and tavern.
  const area=REGIONS.find(r=>t.local.startsWith(r.place));
  const tip=SECTORS.find(x=>t.rumor.includes(x.rumor));
  const local=area?area.place+(t.local.includes("好調")?"が好調か":"が不調か"):"各地とも穏やか";
  return `<span class="brief"><span>地方紙　<b>${local}</b></span>${tip?`<span>酒場の噂　<b>${tip.name}に期待</b></span>`:""}</span>`;
}
function shortNews(t){
  const news=t.newspaper.replace("【速報】","");
  return new Map([
    [NEWS_TEXT.weather.pos,"快晴　観光・運輸↑ 小売↓"],
    [NEWS_TEXT.weather.neg,"長雨　小売↑ 観光・運輸・農業↓"],
    [NEWS_TEXT.trade.pos,"景気上向き　工業・運輸↑"],
    [NEWS_TEXT.trade.neg,"景気減速　工業・運輸↓"],
    [NEWS_TEXT.festival.pos,"祭りに熱気　観光・運輸↑"],
    [NEWS_TEXT.festival.neg,"祭りは静か　観光↓"]
  ]).get(news)||"各業種とも穏やかな見込み";
}
function ticker(){
  const t=g.turns[s.week];
  return btn("news",`<b>${icon("news")}蒼島新聞</b><span class="headlines"><span class="long-news">${t.newspaper.replace("【速報】","")}</span><span class="short-news">${shortNews(t)}</span>${headlines(t)}</span><small>${s.week?"前週比":"勢い"}<br>地域倍率 ›</small>`,"ticker")
}
function forecast(p,list){
  const price=marketPrice(p,list);
  const item=cloneProperty({...p,price});
  const team=suggest(s,g,[...list,item],p.id);
  return {price,team,combo:comboFor(s,g,team)}
}
function card(p,book){
  const {price,combo}=forecast(p,book.list);
  const best=combo?.mult>1;
  return btn("detail:"+p.id,`${scene(p)}<span class="badge ${p.sector}">${sector(p)}</span>
    ${p.sector===s.order.target?'<span class="target">★ 依頼</span>':""}
    <div class="inside">
      <h3>${nameOf(p)}</h3>
      <div class="meta">${icon("pin")}${place(p)} ・ ${propType(p).name}</div>
      <div class="price">${icon("coin")}購入額 <b class="money">${fmt(price)}</b>万円</div>
      <div class="prospect ${best&&combo.mult>=2?"hot":""}"><span>${price>=book.cash?"資金不足":best?combo.name.replace("コンボ",""):"詳細を見る"}</span><b>${price<book.cash&&best?"最大"+multText(combo.mult):"›"}</b></div>
      <small class="condition ${combo?.requiresAllProfit?"strict":""}">${price>=book.cash?"":combo?.requiresAllProfit?"3件とも黒字が条件":best?"合計で黒字が条件":"業種の勢い "+trend(p.sector)}</small>
    </div>`,"card")
}
function wear(p){return p.fatigue>=2?`<span class="neg">疲れ −${Math.round(tired[p.fatigue]*100)}pt</span>`:p.fatigue?"疲れ 1/3":"元気"}
function market(p){
  return `<section>
   <div class="row section"><h2>${icon("shop")}物件市場 <span class="sub">週1件まで</span></h2>${btn("skip","購入を見送る "+icon("arrow"),"mini")}</div>
   <div class="market">${g.turns[s.week].market.map(x=>card(x,p)).join("")}</div>
   ${btn("compare","市場の4件を見比べる　›","compare-open")}
   <div class="lower"><div class="box">
    <div class="row"><h2>${icon("bag")}保有物件　${s.owned.length}件</h2>${btn("holdings","売却・管理 ›","flat")}</div>
    <div class="chunk">${s.owned.map(x=>s.sell.includes(x.id)
     ?btn("unsell:"+x.id,`${sprite(x)}<span><s>${nameOf(x)}</s><small>売却予定・取消 ↶</small></span>`,"owned pending",false,x.title+"の売却を取り消す")
     :btn("owned:"+x.id,`${sprite(x)}<span>${nameOf(x)}<small>${sector(x)}・${wear(x)}</small></span>`,"owned")).join("")}</div>
    ${s.sell.length?btn("undo","売却予定 "+s.sell.length+"件を取り消す","flat"):""}
   </div>${order()}</div>
  </section>`;
}
const sizeLabel=p=>p.asset<=SIZE_SMALL_MAX?"小型":p.asset>=SIZE_LARGE_MIN?"大型":"中型";
function ratioLabel(r){
  const rounded=(r*100).toFixed(1);
  for(const limit of [DEEP_MAX,VALUE_MAX]){
    if(r>limit&&rounded===(limit*100).toFixed(1))return (limit*100)+"%超";
  }
  return rounded+"%";
}
const efficiencyLabel=p=>p.efficiency<1.05&&p.efficiency>=1.0495?"105%未満":(p.efficiency*100).toFixed(1)+"%";
function valuation(p,price){
  const r=price==null?p.buyRatio:price/p.asset;
  if(!Number.isFinite(r))return "";
  const cheap=isBargain(r);
  return lineItem(price==null?"取得時の資産比":"購入額 ÷ 資産価値",
    (cheap?"割安　":"")+ratioLabel(r),cheap?"pos":"");
}
function compareMarket(){
  const book=portfolio(s,g);
  pop("市場の4件を見比べる",`<small>資産比は購入額を資産価値で割った値。98%以下なら割安。地域の保有数による値上がりも含みます。</small>
    <div class="quotes">
      <div class="quote"><span>物件・型</span><span>購入額<br>万円</span><span>資産比</span><span>運営効率</span></div>
      ${g.turns[s.week].market.map(p=>{
        const price=marketPrice(p,book.list),r=price/p.asset;
        return btn("inspect:"+p.id,`<span>${nameOf(p)}<small>${sizeLabel(p)}・${propType(p).name}</small></span>
          <span>${fmt(price)}${price>=book.cash?"<small>不足</small>":""}</span>
          <span class="${isBargain(r)?"pos":""}">${ratioLabel(r)}${isBargain(r)?"<small>割安</small>":""}</span>
          <span>${efficiencyLabel(p)}</span>`,"quote");
      }).join("")}
    </div><small>物件を押すと購入前の詳細へ。割安でも黒字になるとは限りません。</small>
    ${btn("close","市場に戻る","teal")}`)
}
function propDetails(p,price){
  const m=g.turns[s.week].momentum[p.sector];
  return `${scene(p)}<p>${place(p)} ・ ${sector(p)} ・ ${propType(p).name}</p>
  <div class="details">
    ${lineItem("資産価値 ・ "+sizeLabel(p),money(p.asset))}
    ${price==null&&p.acquiredAsset!=null&&p.type==="growth"&&s.rules===currentRules?lineItem("取得時の資産価値",money(p.acquiredAsset)):""}
    ${valuation(p,price)}
    ${lineItem("運営効率",efficiencyLabel(p))}
    ${lineItem("業種の勢い",m>=.03?"上向き ↗":m<=-.03?"下向き ↘":"横ばい")}
  </div><p>${sectorById(p.sector).tendency}。${propType(p).desc}。</p>`
}
function detail(p,fromQuotes=false){
  const book=portfolio(s,g);
  const {price,team,combo}=forecast(p,book.list);
  pop(nameOf(p),`${propDetails(p,price)}
    <div class="details">
      <b>${combo?.name||"コンボなし"} ${combo?.mult>1?multText(combo.mult):""}</b>
      <p>${team.map(nameOf).join(" ＋ ")}</p><small>${combo?.note||""}</small>
    </div>
    ${p.sector===s.order.target?"<b class='pos'>★ 今週の依頼対象</b>":""}
    ${lineItem("購入後の現金",price>=book.cash?"資金不足":money(book.cash-price))}
    ${btn("buy:"+p.id,money(price)+"で購入して配分へ","primary",book.cash<=price)}
    ${fromQuotes?btn("compare","‹ 比較に戻る","mini"):""}
    <small>決算までは売買をやり直せます。現金は少し残してください。</small>`);
}
function holding(p){
  const sold=s.sell.includes(p.id);
  pop(nameOf(p),`${propDetails(p)}
    ${lineItem("疲労の影響",wear(p))}
    ${lineItem("購入額",money(p.price))}
    ${btn("sell:"+p.id,sold?"売却を取り消す":money(sellValue(p))+"で売却予定にする","primary",!sold&&s.owned.length-s.sell.length<=2)}
    ${lineItem("売却による総資産の減少",signed(sellValue(p)-p.asset),"neg")}
    <small>売値は資産価値の85%。最低2件は保有します。決算までは取り消せます。</small>`)
}
function holdings(){
  pop("保有物件の管理",`<p>売却する物件を選びます。最低2件は残してください。</p>${s.owned.map(p=>btn("owned:"+p.id,`${sprite(p)}<span class="flex">${p.title}<small>${wear(p)} ・ ${s.sell.includes(p.id)?"売却予定":"売値 "+money(sellValue(p))}</small></span>${icon("right")}`,"owned")).join("")}${btn("close","市場に戻る","teal")}`)
}
function carryPicker(a,c){
  if(s.week===TURNS-1)return `<small>最終週です。残り${a.reserve}枚は次週に持ち越せません。</small>`;
  const used=sum(s.chips);
  const plans=Array.from({length:RESERVE_CAP+1},(_,n)=>reservePlan(s,a,n));
  const options=plans.map((chips,n)=>{
    const label=n?n+"枚":"なし";
    const info=chips?multText(effectiveMult(c?.mult||1,chips)):"依頼不足";
    return `<button data-do="hold:${n}" aria-pressed="${a.reserve===n}" ${!chips||swap!==null?"disabled":""}>${label}<small>${info}</small></button>`;
  });
  return `<div class="carry">
    <div class="row"><b>持ち越し</b><span role="status">今週${used}枚 → ${a.reserve<=RESERVE_CAP?"来週"+(CHIPS+a.reserve)+"枚":"残りは3枚まで"}</span></div>
    <div class="presets" role="group" aria-label="翌週に残す枚数と今週の倍率">${options.join("")}</div>
    <div class="row"><small>今週の倍率を見て配分を試す。${plans.includes(null)?"依頼を守れない案は選べません。":""}</small>${priorChips?btn("revert","元に戻す","mini",swap!==null):""}</div>
  </div>`;
}
function operation(){
  const a=allocation(s,g),c=comboFor(s,g,a.team);
  const msg=swap!=null?"入れ替え先を選択":a.reserve>3?"あと"+(a.reserve-3)+"枚以上配分":"この配分で決算";
  const pay=groupBonus(a.list,a.team);
  const selected=a.list.find(p=>p.id===swap);
  const canSwap=a.list.length>3;
  const movable=a.reserve?[]:movableChips(s,a,c);
  return `<div class="row section"><h2>${icon("bag")}運用する${a.required}件</h2>${btn("back","‹ 市場に戻る","mini")}</div>
    <div class="plan">
    <div class="stack">
      <div class="actions">${btn("even","均等に戻す","mini")}${btn("auto:order","依頼を優先","mini",!a.list.some(p=>p.sector===s.order.target))}${btn("auto:combo","倍率を優先","mini")}${btn("auto:rest","疲労を考慮","mini")}</div>
      ${canSwap?`<div class="swapbar row" role="status">${selected?`<span><b>${nameOf(selected)}</b> と入れ替える物件を選択</span>${btn("cancelSwap","取消","mini")}`:"⇄ 物件を2件選んで入替。枚数は引き継ぎます。"}</div>`:""}
      ${a.list.map(p=>{
        const i=s.ids.indexOf(p.id);
        const locked=swap!==null&&i<0&&!s.ids.includes(swap)&&p.id!==swap;
        return `<div class="pick ${i>=0?"active":""} ${swap===p.id?"chosen":""}">${btn("select:"+p.id,`${canSwap?`<span class="check">${swap===p.id?"●":"⇄"}</span>`:""}${sprite(p)}<span>${nameOf(p)} ${p.sector===s.order.target?"★":""}<small>${sector(p)}${trend(p.sector)}・${place(p)}・${wear(p)}</small></span>`,"choose",!canSwap||locked,p.title+(i>=0?" 運用中":" 休み")+(canSwap?" 入替":""))}
        ${i<0?btn("select:"+p.id,swap===p.id?"取消":swap!==null?"選択":"入替","mini",locked):`<div class="counter">${btn("minus:"+i,"−",movable[i]?"movable":"",s.chips[i]<=1,p.title+"を1枚減らす"+(movable[i]?"（移動可）":""))}<b>${s.chips[i]}</b>${btn("plus:"+i,"＋",a.reserve&&s.chips[i]<a.max?"receive":"",s.chips[i]>=a.max||a.reserve===0,p.title+"を1枚増やす")}</div>`}</div>`
      }).join("")}
      <small class="transfer" role="status">${a.reserve?`残り${a.reserve}枚。<b>黄色の「＋」</b>で配分。${a.reserve>RESERVE_CAP?"あと"+(a.reserve-RESERVE_CAP)+"枚以上配ってください。":s.week===TURNS-1?"最終週は持ち越せません。":"このまま決算すると来週は"+(CHIPS+a.reserve)+"枚です。"}`:movable.some(Boolean)?"<b>黄色の「−」</b>なら、依頼の達成状況と表示倍率を保って1枚戻せます。":"「−」でチップを戻し、別の物件の「＋」で移せます。"}</small>
    </div>
    <div class="sticky stack">
      <div class="row"><h3>残り ${a.reserve} / ${CHIPS+s.carry} 枚</h3><small>1枚 ${money(a.cash/10)}</small></div>
      <div class="details"><div class="row"><b>${c?.type==="none"||!c?"分散投資":c.name}</b><b class="pos">${multText(effectiveMult(c?.mult||1,s.chips))}</b></div>
      <small>${c?.requiresAllProfit?"3件とも黒字が条件。":""}${c?.mult>1?`上乗せ効率 <b>${Math.round(comboEffectiveness(s.chips)*100)}%</b>（各3枚で最大）。`:""}黒字なら連携分も加算（基準 ${money(pay.amount)}）。</small></div>
      ${order(a)}
      ${carryPicker(a,c)}
      ${btn("closeWeek",msg,"primary full",!a.valid||swap!==null)}
    </div></div>`
}

function graph(){
  const vals=[1300,...s.history.map(h=>h.total)];
  const lo=Math.min(...vals)-100, hi=Math.max(...vals)+100;
  const x=i=>28+i*41,y=v=>125-(v-lo)/(hi-lo)*106;
  const pts=vals.map((v,i)=>x(i)+","+y(v)).join(" ");
  return `<svg class="graph" viewBox="0 0 388 153" role="img" aria-label="総資産の推移（万円） ${vals.map(fmt).join("、")}">
    <polygon points="28,126 ${pts} ${x(vals.length-1)},126" fill="#d5f2df"/>
    <path d="M16 ${y(1300)}h356" stroke="#8baca4" stroke-dasharray="3,3"/>
    <polyline fill="none" stroke="#007769" stroke-width="3" points="${pts}"/>
    ${vals.map((v,i)=>`<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="#007769"/><g font-size="11" text-anchor="middle" fill="#193c4d"><text x="${x(i)}" y="${y(v)-9}">${fmt(v)}</text><text x="${x(i)}" y="145">${i?i+"週":"開始"}</text></g>`).join("")}</svg>`
}
function review(h,open=false){
  const v=h.review;
  if(!v)return "";
  const d=Math.round(h.total)-Math.round(v.total);
  const label=v.goal==="order"?"依頼優先":"均等配分";
  const reason={same:"今回の配分が依頼優先と同じため",short:"使用枚数が依頼に足りないため",absent:"編成に依頼対象がないため"}[v.reason];
  return `<details class="details review" ${open?"open":""}><summary>${label}と比べる　${d===0?"同額":signed(d)}</summary>
    <small>${reason?reason+"、均等配分と比較します。":""}同じ物件・同じ使用枚数で、今週の配分だけを変えた試算です。</small>
    <div class="review-grid">
      <b>物件</b><b>今回</b><b>${label}</b>
      ${h.rows.map((r,i)=>`<span>${nameOf(r)}</span><span>${r.chips}枚</span><span>${v.chips[i]}枚</span>`).join("")}
      <span>調整後の利益</span><span>${signed(h.gain)}</span><span>${signed(v.gain)}</span>
      <span>依頼報酬</span><span>${money(h.reward)}</span><span>${money(v.reward)}</span>
      <b>総資産</b><b>${money(h.total)}</b><b>${money(v.total)}</b>
    </div><small>差は表示した総資産の差額。翌週以降への影響は含みません。</small>
  </details>`;
}
function returnText(rate){
  if(!rate)return "0%";
  if(Math.abs(rate)<.001)return rate<0?"微損（0.1%未満）":"微益（0.1%未満）";
  return (rate>0?"+":"")+(rate*100).toFixed(1)+"%";
}
function failedCombo(h){
  if(!h.failed)return "";
  const missed=h.rows.filter(r=>r.rate<=0);
  return `<div class="missed"><b>全件黒字に届かず、倍率なし</b>
    ${missed.map(r=>lineItem(esc(r.title),returnText(r.rate),"neg")).join("")}
    ${h.net>0&&h.linkBase>0?"<small>合計は黒字なので、連携分は受け取れます。</small>":""}</div>`;
}
function effectLine(r){
  if(!r.effect)return "";
  const shielding=r.effect.kind==="shield";
  const label=shielding?"円熟型の守り":r.rate>=.25?"成長型が急伸！":"成長型の特別収益";
  const reason=shielding?"相場の振れを抑える効果":"特別収益";
  return `<small class="impact"><b>${label}</b>　${reason}なしなら ${returnText(r.effect.without)}</small>`;
}
function reportNotes(h){
  const notes=[];
  if(h.linkCount){
    notes.push(`連携力${h.linkPower}のうち、${h.linkCount*LINKAGE_POWER_BONUS}は連携型${h.linkCount}件の分。${h.net>0?"連携分の基準は"+money(h.linkBase)+"。":"合計黒字に届かず、連携加算はお休み。"}`);
  }
  if(!h.matched?.includes("quality")&&h.notes?.includes("quality"))notes.push("クオリティ投資　運営効率105%以上の3件をそろえました。");
  if(!h.matched?.includes("weather")&&h.notes?.includes("weather"))notes.push("全天候型　晴れに強い店、雨に強い小売、交易の担い手がそろって黒字！");
  return notes.map(t=>`<small class="impact">${t}</small>`).join("");
}
function breakdown(h,includeReview=true){
  return `<div class="details">
   ${includeReview?failedCombo(h):""}
   ${h.bought?`<small>購入　${h.bought}</small>`:""}${h.sold.length?`<p>売却　${h.sold.join("、")}</p>`:""}
   ${h.rows.map(r=>delta(nameOf(r)+"・"+r.chips+"枚 ("+returnText(r.rate)+")",r.profit)+effectLine(r)).join("")}
   ${delta("売買による評価差額",h.trades)}
   ${delta("コンボ・連携加算",h.extra)}
   ${reportNotes(h)}
   ${h.extraBase>0?`<small class="payout">今週の変動で基準 ${money(h.extraBase)} → ${money(h.extra)}<br>${h.payoutNote||"加算額は毎週変わります。"}</small>`:""}
   ${Math.abs(h.gain-h.net-h.extra)>.01?delta("利益上限・現金下限の調整",h.gain-h.net-h.extra):""}
   ${delta("物件の成長",h.growth)}
   ${delta("依頼報酬",h.reward)}
   ${h.baseReward&&s.rules?`<small>達成 ${money(h.baseReward)} ・ 黒字加算 ${money(h.profitBonus)}${h.portBonus?" ・ 港の発展祝い "+money(h.portBonus):""}<br>${sectorById(h.target).name}の合計運用益 ${signed(h.targetNet)}</small>`:""}
   ${lineItem("決算後の総資産",money(h.total))}
  </div>${includeReview?review(h):""}`
}
function report(){
  const h=s.history.at(-1),diff=h.total-h.before,final=s.phase==="final";
  const grade=gradeFor(s,h.total);
  const best=Math.max(h.total,...records.filter(r=>r.seed===s.seed&&economyRev(r)===economyRev(s)).map(r=>r.score));
  const level=Math.floor(s.stamps/2);
  return `<section class="box report stack">
    ${final?`<h2>${icon("cup")} ${grade.rank}</h2>
     <div class="big">${money(h.total)}</div>
     <div class="center">開始から ${signed(h.total-1300)} ・ 依頼 ${s.stamps}/8回</div>
     ${s.stamps===8?'<div class="festival">★ 依頼を全週達成！　港まつり開催</div>':""}
     <p class="verdict">${grade.comment}</p>
     ${graph()}<p class="center">${h.total>=best?"この島の自己ベスト！":"この島の最高記録 "+money(best)}</p>
     <div class="horizontal">${btn("retry","同じ島で再挑戦","primary")}${btn("random","別の島へ","teal")}</div>${btn("share","結果と島のリンクをコピー")}${btn("picture","成績カードを作る（PNG）")}`:""}
    <h2>第${s.week+1}週の決算</h2>
    <div class="big ${color(diff)}">${signed(diff)}</div>
    <div class="center">${h.combo?.type!=="none"&&h.combo?h.combo.name:"分散投資"}　${multText(h.mult)}</div>
    ${h.failed?failedCombo(h):h.net<=0?"<p>運用益が出なかったため、コンボと連携の加算はありません。</p>":""}
    ${h.reward?`<p class="order box">★ 依頼達成！ ＋${money(h.reward)} ${s.stamps%2===0?"｜ "+stages[level]+"！":""}</p>`:""}
    ${h.baseReward&&!h.profitBonus&&s.rules?"<small>依頼業種の合計運用益が黒字に届かず、黒字加算はありません。</small>":""}
    ${discoveryPanel(h)}
    ${review(h,true)}
    ${!final?btn("next",`第${s.week+2}週へ進む ${icon("arrow")}`,"primary"):""}
    ${breakdown(h,false)}
    <details class="details"><summary>新聞の予想と実際の相場を比べる</summary>
     <p>${g.turns[s.week].newspaper}</p>${headlines(g.turns[s.week])}
     ${FACTORS.map((f,i)=>lineItem(f.name,Math.abs(g.turns[s.week].factors[i])<.25?"穏やか":g.turns[s.week].factors[i]>0?f.pos:f.neg)).join("")}
     <h3>業種ごとの騰落率</h3>
     ${SECTORS.map(x=>lineItem(x.name,pct(h.sectors[x.id]),color(h.sectors[x.id]))).join("")}
     <h3>地域ごとの補正</h3>
     ${REGIONS.map(x=>lineItem(x.place,pct(h.regions[x.id]).replace("%","pt"),color(h.regions[x.id]))).join("")}
     <small>業種と地域の値に、物件ごとの効率・型・疲労などが加わって最終収益率が決まります。</small>
    </details>
    <small>端数は項目ごとに四捨五入。${h.carry?"次週へ "+h.carry+"枚を持ち越し、計"+(CHIPS+h.carry)+"枚。":""}</small>
    ${!final?btn("next","次の週へ","teal"):""}
  </section>`
}
function render(){
  $("nav").innerHTML=[["album","star","図鑑"],["guide","book","遊び方"],["records","cup","記録"],["menu","menu","メニュー"]].map(([a,k,n])=>`<button data-do="${a}" aria-label="${n}">${icon(k)}<span>${n}</span></button>`).join("");
  const p=portfolio(s,g),active=["operate","market"].includes(s.phase);
  $("app").innerHTML=hero(p)+(active?ticker()+(s.phase==="market"?market(p):operation()):report())+
    `<div class="foot">島番号 ${esc(s.seed)}　・　${saved?"自動保存済み":"保存不可（この画面のみ）"}<br>蒼島ぽかぽか商会 GPT版 ${versionLabel(s)}　／　架空の投資ゲームです<br>金額は項目ごとに四捨五入するため、合計に差が出ることがあります。</div>`;
  paint()
}
// Use only the base sensitivities, never this island's random factors.
function factorGuide(){
  const mark=v=>v>=.4?"◎":v>=.1?"○":v<=-.1?"逆":"–";
  return `<details class="details outlook"><summary>晴れ・交易・祭りと5業種の相性</summary>
    <table><thead><tr><th>業種</th><th>晴れ</th><th>交易活発</th><th>祭り</th></tr></thead>
    <tbody>${SECTORS.map(x=>`<tr><th>${x.name}</th>${x.sens.map(v=>`<td>${mark(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>
    <small>◎ 強い追い風　○ 追い風　– 影響小　逆 逆風</small>
    <p>雨なら天候の向きが逆転。観光が苦戦する週に、小売が支えになることも。島や物件ごとに効き方は変わります。</p>
  </details>`;
}
function paper(){
  const t=g.turns[s.week],prev=s.history.at(-1);
  pop("第"+(s.week+1)+"週の島だより",`<h3>蒼島新聞</h3><p>${t.newspaper}</p><h3>地方紙</h3><p>${t.local}</p><h3>酒場の噂</h3><p>${t.rumor}</p>
   <small>どの情報も外れることがあります。新聞は最も大きい要因の方向を約7割の確率で報じます。</small>
   ${factorGuide()}
   <div class="details"><b>業種の勢い ${prev?"／ 前週の業種騰落率":""}</b>
   ${SECTORS.map(x=>lineItem(x.name+" "+trend(x.id),prev?pct(prev.sectors[x.id]):"開始時")).join("")}</div>
   <div class="details"><b>地域別の保有状況</b>${REGIONS.map(x=>lineItem(x.place+" ・ "+portfolio(s,g).list.filter(p=>p.region===x.id).length+"件","地域 "+multText(effectiveRegionMult(x.id,s)))).join("")}</div>
   ${btn("close","戻る","primary")}`)
}
function guide(){
  pop("遊び方",`<p>商会の目標は8週間で総資産（現金＋物件）を増やすこと。C級は${money(cThreshold(s))}、B級は2,400万円、A級は3,100万円、S級は4,100万円からです。</p>
   <div class="details stack"><b>① 新聞を読んで物件を1件購入</b><p>買わずに運用もできます。売却は評価額の85%。資金が足りないときや、同じ地域に物件が偏ったときに検討しましょう。売買は決算まで変更できます。</p>
   <b>② 物件を最大3件選んで配分</b><p>業種の勢い（↗・→・↘）や新聞、噂がヒントです。黄色の「−」で1枚戻し、別の物件の「＋」で移せます。対象業種の黒字は保証されません。1枚で手元の現金の10%を運用。毎週10枚に持ち越し分を足します。依頼達成で基本報酬。${s.rules?"対象業種の運用益が合計で黒字なら追加報酬。★2つごとに港が発展し、10万円のお祝いも受け取れます。":"今回は旧版の定額報酬です。"}</p>
   <b>今週使う？　来週に残す？</b><p>例えば今週7枚に抑えると、来週は13枚で運用できます。来週の相場はまだ分かりません。持ち越しの各ボタンには今週の予想倍率を表示。依頼の達成予定を守りながら枚数の多い物件から順に戻します。手動の「−」なら依頼を見送ることもできます。最終週の残りは失効します。</p>
   <b>③ 決算して翌週へ</b><p>好調な物件は価値も上昇。続けて使うと疲れが1段階ずつたまり、2で収益率−4ポイント、3で−12ポイント。休むと2段階回復します。</p></div>
   ${factorGuide()}
   <details class="details"><summary>型・規模・割安の見方</summary>
    <p>成長型は振れ幅が大きく、特別収益のチャンスも。円熟型は相場の影響を抑えます。連携型は1件で連携力が2増え、全体が黒字なら加算に貢献します。</p>
    <p>資産価値200万円以下が小型、450万円以上が大型。小さい物件ほど収益率にわずかな上乗せがあり、値動きも大きくなります。規模は物件の成長で変わります。</p>
    <p>割安の印は購入額が取得時の資産価値の98%以下。安く買えた分は総資産に反映されます。毎週の収益率には直接加算されません。</p>
   </details>
   <details open><summary>コンボと連携</summary>
   <p>星印の図鑑に隠しコンボを収集。条件を満たせば同時に複数を発見できます。${catalogFor(s)===catalog14?"この回で発見できるのは収益14種です。":s.rules==="1.5"?"収益20種と記念10種があります。":"収益21種と記念9種があります。"}収益コンボは赤字でも登録され、利益倍率には別途黒字条件があります。</p>
   <p>3件の中で最大の倍率だけを黒字の運用益に適用。最低配分が1・2・3枚以上の順に上乗せ分が60・80・100%になります。</p>
   <p>農業＋工業＋小売で×2.65。農業＋（工業か運輸）＋（観光か小売）で×2.5。いずれも3件黒字が必要です。</p>
   <p>同業種か同地域で×1.5。同地域は連続で×1.35、×1.2に低下。ほかに同じ型や3種類の型などもあります。</p>
   <p>同じ地域・業種の保有数や連携型に応じて黒字時に加算。上乗せ額は週ごとに変動し、現金の28%を超える利益は超過分の25%だけ受け取れます。</p></details>
   ${btn("album","隠しコンボ図鑑　"+collectionSize()+"/"+catalog.length)}${btn("close","ゲームに戻る","primary")}`)
}
const albumHints={
  "small-growth":"小さな看板に、島の明日を託そう。",
  "deep-value":"値札の下に眠る価値を、三軒続けて見抜いた。",
  seafood:"朝の水揚げが、夕方には島じゅうの食卓へ。",
  shipyard:"山で掘り出した鉄が、島の海を渡る船に。",
  garp:"育ち盛りの店にも、買い時がある。",
  quality:"同じ追い風でも、帆の張り方で差がつく。",
  weather:"雨具と旅の支度、どちらもお忘れなく。",
  "all-in":"待った一週間が、今日の追い風になる。",
  founders:"最初の仕入れを覚えている仲間と、最後の決算を。",
  trio:"三つの看板、変わらぬ顔ぶれ。",
  value:"町の値札より、店が持つものに目を向けよう。",
  momentum:"潮の流れに乗れば、船足も軽い。",
  contrarian:"客足が遠のいた店にも、次の朝が来る。",
  "size-small":"小さな店ほど、一つの注文が大きく響く。",
  "size-large":"大きな船は、少しの波では揺れにくい。",
  esg:"畑から食卓まで、島の暮らしを長く支える。"
};
// Keep the device collection separate from the current game's preview data.
// A legacy stamp has no timestamp or count. Never infer a first visit.
function readAlbum(data){
  const merged={...data?.state?.discoveries,...data?.album};
  const result={};
  for(const c of catalog){
    const item=merged[c.id];
    if(item)result[c.id]=Number.isInteger(item.count)?item:{legacy:true,count:0};
  }
  return result;
}
function registerWeek(book,state){
  const h=state.history.at(-1);
  const diff=h.total-h.before;
  h.newStamps=[];
  for(const id of new Set(h.matched)){
    const stat=book[id];
    if(!stat)h.newStamps.push(id);
    const item=stat||{seed:state.seed,week:state.week+1,count:0};
    book[id]={...item,count:item.count+1,best:Math.max(item.best??-Infinity,diff)};
  }
}
const collectionSize=()=>Object.keys(album).length;
const completion=()=>Math.floor(100*collectionSize()/catalog.length);
const numberFor=c=>String(c.no).padStart(2,"0");
const rewardFor=c=>c.mult==null?"記念":multText(c.mult);
const ordinary=[
  ["島内完結","×2.65","農業・工業・小売。全件黒字が条件。"],
  ["供給網","×2.5","農業＋工業か運輸＋観光か小売。全件黒字が条件。"],
  ["同業種","×1.5","同じ業種で3件。"],
  ["同地域","×1.5","同じ地域で3件。連続運用で×1.35、さらに×1.2へ。"],
  ["観光満喫","×1.4","観光・運輸・小売。"],
  ["成長型そろい","×1.4","成長型で3件。"],
  ["円熟型そろい","×1.3","円熟型で3件。"],
  ["連携型そろい","×1.3","連携型で3件。"],
  ["バランス型","×1.25","成長型・円熟型・連携型を1件ずつ。"]
];
function stampCard(c,opened){
  const stat=album[c.id],here=s.discoveries[c.id];
  const number=numberFor(c);
  if(!stat)return `<details class="stamp locked"><summary><span class="num">${number}</span><span>？？？</span><small>ヒントを見る</small></summary><p>${c.hint}</p></details>`;
  return `<details class="stamp ${here?"here":""}" ${opened?"open":""}>
    <summary><span class="num">${number}</span><span>${c.name}${here?'<small>今回発見</small>':""}</span><b>${rewardFor(c)}</b></summary>
    <div class="stamp-body"><p>${c.desc}</p>
      ${albumHints[c.id]?`<p class="saying">${albumHints[c.id]}</p>`:""}
      <small>${stat.legacy?"旧版で発見済み ・ 初発見の記録なし":"初発見　島 "+esc(stat.seed)+" ・ 第"+stat.week+"週"}</small>
      <small>${stat.legacy?"更新後の":""}成立 ${stat.count}回${stat.count?"　最高週間増減 "+signed(stat.best):""}</small>
    </div></details>`;
}
function showAlbum(tab="all"){
  const filters=[["all","すべて"],["found","発見済み"],["unknown","未発見"],["normal","通常"]];
  const entries=s.rules==="1.5"?catalog15:catalog;
  const selected=entries.find(c=>c.id===tab);
  if(selected)tab="found";
  const visible=c=>tab==="all"||(tab==="found"?!!album[c.id]:!album[c.id]);
  const groups=[invest,industry,locality,manage].map(category=>{
    const all=entries.filter(c=>c.category===category);
    const list=all.filter(visible);
    if(!list.length)return "";
    if(selected)list.sort((a,b)=>Number(b===selected)-Number(a===selected));
    return {first:list.includes(selected),html:`<section class="stamp-section"><h3>${category}<small>${all.filter(c=>album[c.id]).length} / ${all.length}</small></h3>
      ${list.map(c=>stampCard(c,c===selected)).join("")}</section>`};
  }).filter(Boolean).sort((a,b)=>Number(b.first)-Number(a.first));
  const general=ordinary.map(([name,mult,desc])=>`<div class="details"><div class="row"><b>${name}</b><b class="pos">${mult}</b></div><small>${desc}</small></div>`).join("");
  const total=collectionSize();
  pop("コンボ図鑑",`<div class="stamp-overview"><div class="row"><b>通算 ${total}/${catalog.length}</b><span>収集率 ${completion()}%</span></div>
    <div class="gauge"><i style="width:${100*total/catalog.length}%"></i></div>
    <small>今回 ${Object.keys(s.discoveries).length}種　${total===catalog.length?"全種達成！":saved?"このブラウザに保存":"この画面のみ"}</small></div>
    <div class="album-tabs">${filters.map(([id,title])=>`<button class="mini" data-do="album:${id}" aria-pressed="${id===tab}">${title}</button>`).join("")}</div>
    ${tab==="normal"?"<small>通常コンボは収集率の対象外。黒字の運用益に最高倍率の1種類だけを適用します。</small>"+general:
      `<small>番号を押すと条件や記録、未発見ならヒントが開きます。「記念」は倍率なし。予告は今回発見した収益コンボだけです。</small>
      ${s.rules===currentRules?"":s.rules==="1.5"?'<small class="neg">この回はv1.5の条件と倍率です。新ルールは次のゲームから。</small>':'<small class="neg">旧ルールで進行中。追加16種は新しいゲームから発見できます。</small>'}
      ${groups.map(x=>x.html).join("")||(tab==="unknown"?"全30種を集めました！":"まだ発見がありません。まずは3件で決算してみましょう。")}
      <small>同時成立も1種ずつ記録。最高週間増減は成立した週の総資産の増減です。倍率が付かなかった週も含みます。</small>`}
    ${btn("close","ゲームに戻る","teal")}`);
}
function discoveryPanel(h){
  if(!h.found?.length)return "";
  return `<section class="discoveries">${h.found.map(x=>{
    const c=catalogFor(s).find(item=>item.id===x.id);
    if(!c)return "";
    const fresh=h.newStamps?.includes(c.id);
    const result=c.mult==null?"記念":h.combo?.id===c.id&&h.mult>1?"適用 "+multText(h.mult):"成立 "+multText(c.mult)+"・適用なし";
    return btn("album:"+c.id,`<span class="seal">${icon("star")}${numberFor(c)}</span><span><small>${fresh?"図鑑に初登録":"今回発見"}　${result}</small>${c.name}</span>${icon("right")}`,"discovery"+(fresh?" fresh":""));
  }).join("")}</section>`;
}

function recordView(){
  pop("商会の記録",`<h3>今回の総資産</h3>${s.history.length?graph():"<p>決算すると推移が表示されます。</p>"}
   ${s.history.map((h,i)=>`<details><summary>第${i+1}週　${signed(h.total-h.before)}</summary>${breakdown(h)}</details>`).join("")}
   <h3>歴代ベスト10</h3><small>旧版は参考記録。同じ島の自己ベストは同じ資産計算版で比較します。</small>
   ${records.length?records.slice(0,10).map((r,i)=>lineItem((i+1)+"位　島 "+esc(r.seed)+(economyRev(r)===currentEconomyRev?"":"（旧）"),money(r.score))).join(""):"<p>8週間遊ぶと記録が残ります。</p>"}
   ${btn("album","隠しコンボ図鑑")}${btn("close","戻る","primary")}`)
}
function menu(){
  pop("島を選ぶ",`<p>島番号　<b>${esc(s.seed)}</b></p>
    ${btn("share","島のリンクをコピー")}${btn("sound","決算の効果音　"+(soundOn?"オン":"オフ"))}
    ${btn("daily","今日の島 ・ "+today(),"teal")}
    ${btn("random","ランダムな島で始める")}${btn("retry","今の島を最初から")}
    <label for="seed">島番号を指定（英数字・ハイフン・下線）</label>
    <input id="seed" class="full" maxlength="24" value="${esc(s.seed)}" spellcheck="false">
    <p id="warn" class="neg"></p>${btn("custom","この番号で始める","primary")}
    <small>同じ番号なら、市場も収益率を決める乱数も共通です。進行状況はこのブラウザに1件保存します。</small>`)
}
let pending;
function askStart(seed){
  if(!seedOK(seed)){if($("warn"))$("warn").textContent="半角英数字・ハイフン・下線で入力してください。";return}
  pending=seed;
  if(s.phase==="final")return restart();
  pop("新しく始めますか？",`<p>島 ${esc(seed)} の第1週から始めます。現在の途中経過は失われます。歴代記録は残ります。</p>${btn("restart","最初から始める","primary")}${btn("close","今のゲームを続ける")}`)
}
function restart(){
  g=generateGame(pending);
  change(start(pending));
}
async function share(){
  const url=location.origin+location.pathname+"?seed="+encodeURIComponent(s.seed);
  const h=s.history.at(-1);
  const text=s.phase==="final"?`蒼島ぽかぽか商会 GPT版 ${versionLabel(s)}｜${money(h.total)}・${gradeFor(s,h.total).grade}・依頼${s.stamps}/8回\n${url}`:url;
  try{await navigator.clipboard.writeText(text);$("modal").close();notice("コピーしました")}
  catch{pop("長押ししてコピー",`<p>${esc(text)}</p>`)}
}
function exchange(id){
  if(swap===id){swap=null;render();return}
  if(swap===null){swap=id;render();return}
  const i=s.ids.indexOf(id),j=s.ids.indexOf(swap);
  if(i===-1&&j===-1){swap=id;render();notice("運用中の物件を選んでください");return}
  if(i>=0&&j>=0){[s.ids[i],s.ids[j]]=[s.ids[j],s.ids[i]]}
  else if(i<0)s.ids[j]=id;
  else if(j<0)s.ids[i]=swap;
  change(s,false)
}
function action([act,arg]){
  const id=Number(arg);
  const t=g.turns[s.week],p=portfolio(s,g);
  switch(act){
    case "close":$("modal").close();return;
    case "guide":return guide();
    case "records":return recordView();
    case "menu":return menu();
    case "port":return pop("港の発展",`<p>依頼を達成して ★ を集めると、港の景色が変わります。${s.rules?"発展するたびに10万円を現金で受け取れます。":""}</p>${stages.map((v,i)=>lineItem("★ "+i*2+"　"+v,s.stamps>=i*2?"達成":"未達成",s.stamps>=i*2?"pos":"muted")).join("")}${btn("close","戻る","primary")}`);
    case "album":return showAlbum(arg);
    case "news":return paper();
    case "share":return share();
    case "picture":return resultCard();
    case "sound":soundOn=!soundOn;save();menu();return;
    case "daily":return askStart(today());
    case "retry":return askStart(s.seed);
    case "random":return askStart(String(Math.floor(Math.random()*900000+100000)));
    case "custom":return askStart($("seed").value.trim());
    case "restart":return restart();
    case "compare":return compareMarket();
    case "inspect":case "detail":return detail(t.market.find(x=>x.id===id),act==="inspect");
    case "holdings":return holdings();
    case "owned":return holding(s.owned.find(x=>x.id===id));
    case "sell":
      if(s.sell.includes(id))s.sell=s.sell.filter(x=>x!==id);
      else if(p.list.length>2)s.sell.push(id);
      change(s,false);return holdings();
    case "unsell":return change({...s,sell:s.sell.filter(x=>x!==id)},false);
    case "undo":return change({...s,sell:[]},false);
    case "buy":return change(operate(s,g,id));
    case "skip":return change(operate(s,g,null));
    case "back":return change({...s,buy:null,phase:"market",ids:[],chips:[]});
    case "auto":return change(balanced(s,suggest(s,g,p.list,null,arg),arg),false);
    case "even":return change(balanced(s,allocation(s,g).team),false);
    case "cancelSwap":swap=null;return render();
    case "select":return exchange(id);
    case "hold":{
      if(swap!==null)return;
      const chips=reservePlan(s,allocation(s,g),id);
      if(!chips||chips.every((n,i)=>n===s.chips[i]))return;
      return change({...s,chips},false,priorChips||s.chips.slice());
    }
    case "revert":return priorChips&&change({...s,chips:priorChips},false);
    case "minus":case "plus":{
      const a=allocation(s,g);
      if(act==="minus"&&s.chips[id]>1)s.chips[id]--;
      else if(act==="plus"&&a.reserve&&s.chips[id]<a.max)s.chips[id]++;
      return change(s,false)
    }
    case "closeWeek":{
      const next=settleWithReview(s,g);
      registerWeek(album,next);
      const last=next.history.at(-1);
      playCoinSound(last.total>last.before,last.total-last.before>350);
      if(next.phase==="final"){
        records.push({rules:s.rules,economyRev:economyRev(s),seed:s.seed,score:next.history.at(-1).total,stamps:next.stamps});
        records.sort((a,b)=>b.score-a.score);
        records=records.slice(0,100)
      }
      return change(next)
    }
    case "next":return change(plan({...s,week:s.week+1},g))
  }
}
document.addEventListener("click",e=>{
  const button=e.target.closest("button[data-do]");
  if(button&&!button.disabled)action(button.dataset.do.split(":"))
});
s=restore();g=generateGame(s.seed);save();render();
if(seedOK(query)){
  if(query!==s.seed)askStart(query);
  history.replaceState(null,"",location.pathname);
}
if(window.origin!=="null"&&"serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js").catch(()=>{});
var audioCtx = null;
function playCoinSound(profit, jackpot){
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    var notes = jackpot ? [880, 1174.7, 1568, 2093, 2637, 3136]
      : profit ? [880, 1174.7, 1568, 2093] : [392, 329.6];
    notes.forEach(function(freq, i){
      var osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
      osc.type = "triangle"; osc.frequency.value = freq;
      var t = audioCtx.currentTime + i * 0.09;
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain); gain.connect(audioCtx.destination);
      osc.start(t); osc.stop(t + 0.4);
    });
  } catch (e) { /* sound is optional */ }
}


// Export a self-contained result card. No requests or automatic sharing.
function resultCard(){
  const h=s.history.at(-1);
  const out=document.createElement("canvas");
  out.width=1080;out.height=820;
  const ctx=out.getContext("2d");
  ctx.fillStyle="#fffbe8";ctx.fillRect(0,0,out.width,out.height);
  ctx.imageSmoothingEnabled=false;
  const port=document.createElement("canvas");
  landscape(port,"port",Math.floor(s.stamps/2),{width:out.width,height:224});
  const scale=224/port.height;
  ctx.drawImage(port,0,0,port.width*scale,224);
  function label(text,x,y,size,color="#193c4d"){
    ctx.font='bold '+size+'px "Hiragino Sans","Noto Sans CJK JP",sans-serif';
    ctx.fillStyle=color;ctx.fillText(text,x,y,1000-x);
  }
  label("蒼島ぽかぽか商会  GPT版 "+versionLabel(s),55,305,43,"#007769");
  label(gradeFor(s,h.total).rank,55,383,46);
  label(money(h.total),55,489,90);
  label("依頼達成 "+s.stamps+"/8回　隠しコンボ　今回 "+Object.keys(s.discoveries).length+"種（通算 "+collectionSize()+"/"+catalog.length+"・"+completion()+"%）",55,546,29);
  const values=[1300,...s.history.map(x=>x.total)];
  const min=Math.min(...values),max=Math.max(...values);
  ctx.strokeStyle="#007769";ctx.lineWidth=8;ctx.beginPath();
  values.forEach((v,i)=>ctx.lineTo(60+119*i,699-(v-min)/Math.max(1,max-min)*100));
  ctx.stroke();label("島番号 "+s.seed,55,772,32);
  const src=out.toDataURL("image/png");
  pop("成績カード",'<img class="full" src="'+src+'" alt="成績カード"><a download="aojima-gpt-'+s.seed+'.png" href="'+src+'">PNGを保存</a><small>スマホでは画像を長押しして保存することもできます。</small>')
}
