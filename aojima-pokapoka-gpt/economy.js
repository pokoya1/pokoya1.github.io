"use strict";
/* ================= data ================= */
var SECTORS = [
  /* sens = [weather(sunny+), trade/business, festival/trend]; drift = base
     weekly return; idio = sector-specific noise sd (volatility character).
     Tourism is high-vol, agriculture/service are stabilisers, industry and
     transport share the trade factor, service is rain-positive so it moves
     against tourism and agriculture on weather. The loadings are set so
     correlations are meaningful in both directions (measured over 8,000
     seeds: industry x transport +0.62, tourism x transport +0.60,
     tourism x agriculture +0.53, industry x service +0.45, tourism x
     service -0.49, agriculture x service -0.34, tourism x industry and
     transport x service near zero). priceFactor balances acquisition cost
     (stable sectors trade at a premium, volatile tourism at a discount),
     growth is asset appreciation on profitable weeks, and service has a
     profit-rate cap so the defensive sector cannot also be the jackpot. */
  {id:"tourism",    name:"観光",     kanji:"観", color:"#e4572e", bucket:"sale",
   sens:[ 0.58, 0.15, 0.52], drift: 0.026, idio:0.070, priceFactor:0.92, growth:0.15, growthCap:0.08, tendency:"晴れ・祭り・好景気に強い",
   nouns:["リゾートホテル","祭り劇場","温泉旅館","遊園地","旅行案内所","海水浴場"],
   rumor:"祭りと観光客で島が大賑わいになるらしい"},
  {id:"agriculture",name:"農業",     kanji:"農", color:"#5da33c", bucket:"raw",
   sens:[ 0.22, 0.12, 0.05], drift: 0.033, idio:0.100, priceFactor:1.01, growth:0.20, growthCap:0.10, tendency:"守り型。雨・荒天に弱い",
   nouns:["果樹園","漁港市場","棚田農場","漁船団","牧場","野菜農園"],
   rumor:"沖合の大漁と果樹園の豊作が重なるらしい"},
  {id:"industry",   name:"工業",     kanji:"工", color:"#6b7c8d", bucket:"mid",
   sens:[-0.05, 0.50,-0.05], drift: 0.030, idio:0.090, priceFactor:1.00, growth:0.35, growthCap:0.14, tendency:"交易風・好景気に強い",
   nouns:["鉱山","造船所","缶詰工場","精錬所","木材加工場","食品工場"],
   rumor:"西の山で新しい鉱脈が見つかり、造船の注文も増えているとか"},
  {id:"transport",  name:"運輸",     kanji:"運", color:"#1293a8", bucket:"mid",
   sens:[ 0.24, 0.50, 0.20], drift: 0.030, idio:0.075, priceFactor:0.98, growth:0.20, growthCap:0.10, tendency:"交易と祭りに強い。荒天に弱い",
   nouns:["港湾倉庫","島内バス","貿易商館","フェリー","貨物船団","配送センター"],
   rumor:"貿易船が次々と入港し、フェリーも満員になるらしい"},
  {id:"service",    name:"小売", kanji:"小", color:"#4a5fc1", bucket:"sale",
   sens:[-0.40, 0.20, 0.02], drift: 0.030, idio:0.035, priceFactor:1.05, growth:0.10, growthCap:0.05, rateCap:0.32, tendency:"雨に強い守りの業種",
   nouns:["雨具工房","日用品店","自動車販売店","修理店","傘専門店","生活雑貨店"],
   rumor:"長雨で傘が品薄になり、マイカーの買い替えも進むらしい"}
];
/* Pixel sprites: each sector keeps its own chibi expression
   (tourism smile, agriculture half-lidded, industry merchant,
   transport dot eyes, service big eyes) and its object. */
var SECTOR_SPRITES = {
  tourism:    {chibi:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAxUlEQVR4nGNkwAJeZET8xyYuMWMFI7oYigAujfgMYiRFIzaD4CZFudn8Z2BgYFg6IQ+vpuiCSQwMDAwMy3YdYWRgYGBgQpaEaZb0asPQCBNDt4AJm8Ln26pQDMEmBgMsyJyXk9YxXPDQYGBgYGB4vq2K4XrXNjibgYGB4YKHBsPLSetQDECJBULhgO5/DANggJR0gBEG/6+twhml2OQwDCAVYPXCr2+vsbqCjUuUsBfQNWDThNcFEgoGcNtfPLjAiEts8AAAVjZLYOz/eKwAAAAASUVORK5CYII=",    obj:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAA4AAAAQCAYAAAAmlE46AAAAaklEQVR4nGNgwAFeZET8f5ER8R+XPBMuTdjYeDViU4hNjBGZ8+vba5xOY2BgYGDjEoWrx7Dx26lQhm+nQnHyh4ONMCCn5cogp+WK0xCcGgkBsjXC3ZywJQGv/2Bggc8CRriNxGoiVe0gAQDubjanSIn2QAAAAABJRU5ErkJggg=="},
  agriculture:{chibi:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAu0lEQVR4nGNkwAJ+3cn7j02cTWUSI7oYigAujfgMYiRFIzaD4CZJKBj8Z2BgYHi+rQqvJkmvNgYGBgaGFw8uMDIwMDAwIUsS0oxNDRO6AkmvNrgt+MRggAWZ83LSOoYLHhoM4nlBcLHrXdvgtr6ctA7DAJRYIBQO6P7HcAFMIvHeNqyxgqwRBjDC4P+1VTijFJschgGkAgwnMTAwMES52WB1xbJdRwh7AV0DNk14XQCLCQYGRKBhExs8AAA1y0vvjGN5wAAAAABJRU5ErkJggg==",obj:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAA4AAAAQCAYAAAAmlE46AAAAoklEQVR4nGNgIBMwYhMM6bnzH5m/pkQFQx0LNg3LsvjRlEHEsRnAENJz5/+vb6////r2+r+EggGcDcMhPXf+I7uECaYJ2ZZH13bj9BtMMyO6JnwgatpHOJtpTYkKI7IAMZrWlKgwwj2Lz2aYJuTAQQkl9FDFpgEGUKIDoQA1HrEBFI16SxZA4isG1QaY+KWYBLg4E7oksWxGdAFiALLNQwAAAHSkZ1epTnTMAAAAAElFTkSuQmCC"},
  industry:   {chibi:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAArElEQVR4nGNkwAI+THP7j01cIGsXI7oYigAujfgMYiJGAz4AN0lCweA/AwMDw/NtVXg1SHq1MTAwMDC8eHCBEasBMIBsEEwTTFzSqw1uAAs2TcgasBmIDFAMeDlpHYri3wqODAwMDAyPrjkyMDzYD5dHBiixQCgc0P2PYQAMkJIOMKLx/7VVONMCNjnqpQNkYBAyDasrLqzJIuwFdA3YNOF1AXKCgoU2NrHBAwAgxktXFZG0LAAAAABJRU5ErkJggg==",   obj:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAA4AAAAQCAYAAAAmlE46AAAAYklEQVR4nGNgQAKr9p39v2rf2f8MRAAmYhSRrBGfCyi3EdlkYvzJCGO8yIggKlAkZqxghNtIrCZktXCnCvVNZhDqm4yXjeFUUmyEOZf+NrKgCxrsuIGh8IKHBoYY2QlgCAEALWU2AiRiixAAAAAASUVORK5CYII="},
  transport:  {chibi:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAmUlEQVR4nGNkwAJCeu78xya+pkSFEV0MRQCXRnwGMRGjAR+AmyShYPCfgYGB4fm2KrwaJL3aGBgYGBhePLjAiOECQpqxqcHqBZgtuPjIgAWZ83LSOhRbrndtQ+HD5JEBSiwQCgd0/2O4ACYRus0Ia3Qia4QBjDD4f20VzrSATY566QAZwMICHRDlBXQN2DThNQCX7YTkBg4AAHVxQR0Y/zbfAAAAAElFTkSuQmCC",  obj:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAA4AAAAQCAYAAAAmlE46AAAAdUlEQVR4nGNgwAN+fXv9H5ccEz6N+DQT1IhLM1EasWkmWiMum0lWSJKNyIARxohysyHKGct2HWGE20isJmS1TMimkGwjsZqR1bAwMDAw6C1Z8J+BgYFhWUwCIzL/EhqfYdcRuCGMcEFygN6SBf+RDSDEHxgAAOolRFcZ0LQdAAAAAElFTkSuQmCC"},
  service:    {chibi:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAA0klEQVR4nGNkwAKm5Z34j008a5IFI7oYigAujfgMYiJVM7paFnTJzIxHeDVPnyGHwmdC5sA0S3q1MUh6tcHFkfnoFqAYgAweXduNlw8DKF54OWkdAwMDA8PzbVUMDA/2M1zv2obCh8kzsBXA9WCNBVzhAPM/cixgxCsDAwOD3pIFWGPkUkwCVvUo4P+1Vf/1liz4/+vbaxSst2TB///XVmEYjDUQzwR5EyXGwIDDC1FuNli9sGzXEQz1OKMRpgGbJrwukFAwgNv+4sEFRlxigwcAAMVRZExFP3cOAAAAAElFTkSuQmCC",    obj:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAeUlEQVR4nGNgwAFeZET8f5ER8R+XPAww4tKMTVxixgoM9SgCMI1CfZMZGBgYGN4V5TIg89m4RDEMYEHWjEsjjP/r2+v/6IYw4XMyNvDr22sUtYykaEYG2MIDVYGCwX8JBQOChjORY/tINABfYBI0gJiYwKuZIgPoAgCm8i/2oX6r0gAAAABJRU5ErkJggg=="}
};
var REGIONS = [
  {id:"north", name:"北の港町",   place:"潮見港",   color:"#0e7c86"},
  {id:"south", name:"南のリゾート", place:"珊瑚浜",   color:"#e4572e"},
  {id:"east",  name:"東の農地",   place:"麦穂平野", color:"#5da33c"},
  {id:"west",  name:"西の鉱山",   place:"鉄錆山",   color:"#6b7c8d"}
];
var STAGES = {raw:"原料", mid:"製造・流通", sale:"販売・接客"};
/* Property personality: one type per property, so two properties of the
   same sector and region can still be worth choosing differently.
   Growth compounds asset value, stable dampens the return swing, and
   linkage feeds the group-funding network. Stronger types trade at a
   small market premium. */
var PROP_TYPES = {
  growth:  {id:"growth",  name:"成長型", kanji:"成", color:"#5da33c",
            desc:"値動きが大きく、特別収益のチャンスあり", priceFactor:1.05},
  stable:  {id:"stable",  name:"円熟型", kanji:"円", color:"#4a5fc1",
            desc:"相場の上げ下げを抑え、守りに強い", priceFactor:0.98},
  linkage: {id:"linkage", name:"連携型", kanji:"連", color:"#e4572e",
            desc:"運用すると連携力＋2。合計黒字で加算", priceFactor:1.06}
};
var PROP_TYPE_IDS = ["growth", "stable", "linkage"];
var LINKAGE_POWER_BONUS = 2;      /* network power per selected linkage property */
var GROWTH_TYPE_MULT = 1.5, GROWTH_TYPE_CAP_MULT = 1.4;
/* Internal return model (Fama-French flavour, never shown to the player):
   a property's weekly return loads on the sector factor return (market /
   weather / festival-trend sensitivities, so correlations emerge), plus
   a value loading and a size loading.
   - Value (円熟): a steady premium and damped swings. The market prices
     it a touch cheap, so the premium is the reward for holding it.
   - Growth (成長): priced rich because everyone expects the jump. The
     base premium is small and swings are strongly amplified with a
     deeper downside floor, so down weeks bite harder than the capped
     up weeks pay; in exchange it occasionally catches fire (rarer,
     right-skew jackpot weeks). The obvious high-score source is stopped
     by its own volatility, not by a low expected value.
   - Linkage (連携): near-neutral return; its edge is the network.
   - Size: small properties swing wider with a slight premium, large
     ones are calmer. Price already reflects expected return (EMH), so
     excess return comes from factor bets, hint information, and luck. */
var TYPE_LOADING = {
  growth:  {premium: 0.010, vol:1.55},
  stable:  {premium: 0.030, vol:0.52},
  linkage: {premium: 0.010, vol:0.92}
};
var GROWTH_JACKPOT_P = 0.07;
var GROWTH_RATE_CAP = 0.55, GROWTH_RATE_FLOOR = -0.46;
function sizeLoading(asset){
  var x = clamp((Math.log(Math.max(40, asset)) - Math.log(300)) / Math.log(4), -1, 1);
  return {premium:-0.006 * x, vol:1 - 0.18 * x};
}
function propertyRate(prop, baseRet, jackpotDraw, swingOverride){
  var tl = TYPE_LOADING[prop.type] || TYPE_LOADING.stable;
  var sl = sizeLoading(prop.asset);
  var ret = baseRet * (swingOverride ?? tl.vol) * sl.vol + tl.premium + sl.premium;
  if (prop.type === "growth" && jackpotDraw < GROWTH_JACKPOT_P)
    ret += 0.20 + (jackpotDraw / GROWTH_JACKPOT_P) * 0.28;
  var rate = (1 + ret) * prop.efficiency - 1;
  var cap = sectorById(prop.sector).rateCap;
  if (cap && rate > cap) rate = cap;
  if (prop.type === "growth"){
    if (rate > GROWTH_RATE_CAP) rate = GROWTH_RATE_CAP;
    return Math.max(GROWTH_RATE_FLOOR, rate);
  }
  return Math.max(-0.38, rate);
}
/* Soft ceiling on a single week's gain: past +28% of operating funds,
   only 25% of the excess is paid out. The island can only absorb so
   much money in one week, so the score distribution is thick through
   the comfortable 60-75th percentile range and each step past the 80th
   is deliberately harder than the last. */
var GAIN_SOFT_CAP_RATE = 0.28, GAIN_SOFT_CAP_KEEP = 0.25;
function applyGainCap(gain, fundsBefore){
  var cap = fundsBefore * GAIN_SOFT_CAP_RATE;
  return gain <= cap ? gain : cap + (gain - cap) * GAIN_SOFT_CAP_KEEP;
}
function propType(prop){ return PROP_TYPES[prop.type] || PROP_TYPES.stable; }
function assetGrowthRate(prop, rate){
  var sec = sectorById(prop.sector);
  var mult = prop.type === "growth" ? GROWTH_TYPE_MULT : 1;
  var capMult = prop.type === "growth" ? GROWTH_TYPE_CAP_MULT : 1;
  return Math.min(sec.growthCap * capMult, rate * sec.growth * mult);
}
/* Selling is an exit at a discount: recover most of the asset value to
   escape fatigue, a saturated region, or to fund a better purchase. */
var SELL_RATE = 0.85;
function sellValue(prop){ return prop.asset * SELL_RATE; }
var FACTORS = [
  {id:"weather", name:"天候",       pos:"快晴",       neg:"長雨"},
  {id:"trade",   name:"交易風／景気", pos:"強い追い風", neg:"弱い向かい風"},
  {id:"festival",name:"祭り／流行",   pos:"大いに熱い", neg:"冷めている"}
];
var NEWS_TEXT = {
  weather:{ pos:"週末は快晴の見込み。観光と運輸に追い風、傘など小売は苦戦か。",
            neg:"長雨の予報。傘など小売に商機、観光・運輸・農業は苦戦か。" },
  trade:{   pos:"交易風が強まり景気も上向き。工業と運輸が伸びそうだ。",
            neg:"交易風が弱まり景気も冷える。工業と運輸は向かい風か。" },
  festival:{pos:"島祭りと流行の熱気が高まる。観光と運輸が賑わいそうだ。",
             neg:"祭りと流行の熱気が冷める。観光は静かな週になりそうだ。" }
};
var TURNS = 8, INITIAL_FUNDS = 1000, INITIAL_ASSET = 150, CHIPS = 10;
/* Reserve chips: unspent chips carry to next week (capped), so a thin
   week can be played small and the saved chips deployed leveraged on a
   strong week (13 chips at funds/10 each). All-in is no longer the
   automatic answer. */
var RESERVE_CAP = 3;
/* Combo effectiveness is set by the smallest allocation among the three
   members: concentrating on one property weakens the combo bonus,
   spreading evenly lets it fire in full. Min 1 -> 60%, 2 -> 80%,
   3+ -> 100%. */
function comboEffectiveness(allocs){
  if (!allocs || allocs.length !== 3) return 1;
  var min = Math.min(allocs[0], allocs[1], allocs[2]);
  return Math.min(1, 0.4 + 0.2 * min);
}
function effectiveMult(mult, allocs){
  return 1 + (mult - 1) * comboEffectiveness(allocs);
}
function multText(m){ return "×" + (Math.round(m * 100) / 100); }
var GROUP_BONUS_RATE = 0.017; /* per network-power point, on selected asset sum */
/* Same-region concentration costs, so the region combo is not a free
   "diversification + multiplier" lunch:
   - demand pricing: each owned property in a region beyond the first
     bids up that region's market prices (other regions stay cheaper);
   - saturation: operating three properties from the same region in
     consecutive weeks wears the local crowd out, so the effective
     region multiplier steps down to a floor until a different region
     (or a non-region week) rests it. */
var REGION_DEMAND_RATE = 0.07, REGION_DEMAND_CAP = 0.42;
var REGION_SATURATION_MULTS = [1.5, 1.35, 1.2];
function regionDemandFactor(regionId, ownedList){
  var count = 0;
  ownedList.forEach(function(o){ if (o.region === regionId) count++; });
  return 1 + Math.min(REGION_DEMAND_CAP,
    REGION_DEMAND_RATE * Math.max(0, count - 1));
}
function marketPrice(card, ownedList){
  return Math.max(80, Math.round(
    card.price * regionDemandFactor(card.region, ownedList) / 10) * 10);
}
/* saturation = {region, streak}: streak counts the immediately preceding
   consecutive weeks operated with three properties from that region. */
function effectiveRegionMult(regionId, saturation){
  var streak = (saturation && saturation.region === regionId) ? saturation.streak : 0;
  return REGION_SATURATION_MULTS[Math.min(streak, REGION_SATURATION_MULTS.length - 1)];
}

/* ================= rng ================= */
function hashSeed(str){
  var h = 2166136261;
  for (var i=0;i<str.length;i++){ h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed){
  var a = seed >>> 0;
  return function(){
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function makeRng(seedStr){
  var next = mulberry32(hashSeed(seedStr));
  var spare = null;
  return {
    next: next,
    range: function(a,b){ return a + next()*(b-a); },
    int: function(n){ return Math.floor(next()*n); },
    gauss: function(sd){
      if (spare !== null){ var v = spare; spare = null; return v*sd; }
      var u=0, w=0, s=0;
      do { u = next()*2-1; w = next()*2-1; s = u*u+w*w; } while (s>=1 || s===0);
      var m = Math.sqrt(-2*Math.log(s)/s);
      spare = w*m;
      return u*m*sd;
    },
    shuffle: function(arr){
      for (var i=arr.length-1;i>0;i--){ var j=Math.floor(next()*(i+1)); var t=arr[i]; arr[i]=arr[j]; arr[j]=t; }
      return arr;
    },
    pick: function(arr){ return arr[Math.floor(next()*arr.length)]; }
  };
}
function clamp(x,a,b){ return Math.max(a, Math.min(b,x)); }
function fmt(n){ return Math.round(n).toLocaleString("ja-JP"); }
function pct(r){ return (r>=0?"+":"") + Math.round(r*100) + "%"; }
function sectorById(id){ for (var i=0;i<SECTORS.length;i++) if (SECTORS[i].id===id) return SECTORS[i]; }
function regionById(id){ for (var i=0;i<REGIONS.length;i++) if (REGIONS[i].id===id) return REGIONS[i]; }

/* ================= game generation (internal model) =================
   Factor model: weather / trade wind & business / festival & trend drive returns
   through per-sector sensitivities (jittered per seed), so correlations
   emerge naturally. Sector momentum + region shocks + property noise add
   the "internal chart" texture. Hints are generated from the true factors
   with noise: newspaper ~70% accurate, rumor ~55%.
   Everything (initial properties, 8 weeks of market cards, base prices,
   noise) is precomputed from the seed, so the same seed always
   reproduces the same island and the same market. The price actually
   paid also carries a demand premium for regions the player has been
   buying up, so prices reproduce when the buying does.               */
function generateGame(seedStr){
  var rng = makeRng(seedStr);
  var sens = {};
  SECTORS.forEach(function(s){
    sens[s.id] = s.sens.map(function(v){ return v * rng.range(0.80, 1.20); });
  });
  /* Each island has a character: one factor bites harder, one softer
     (a festival island, a trade island, a weather island...), so no
     sector is favoured on every seed. */
  var factorScale = rng.shuffle([1.25, 1.0, 0.8]);
  var order = rng.shuffle(SECTORS.map(function(s){ return s.id; }));
  var regionOrder = rng.shuffle(REGIONS.map(function(r){ return r.id; }));
  var sA = order[0], rFocus = regionOrder[0];
  var sB = order.filter(function(id){
    return sectorById(id).bucket !== sectorById(sA).bucket;
  })[0];

  var usedTitles = {};
  var nextId = 0;
  function makeProperty(sector, region, asset, price, effBonus){
    var s = sectorById(sector), r = regionById(region);
    var stage = s.bucket;
    var title = r.place + "・" + rng.pick(s.nouns);
    if (usedTitles[title]){
      usedTitles[title]++;
      title = title + "（" + usedTitles[title] + "号店）";
    } else {
      usedTitles[title] = 1;
    }
    return {
      id: nextId++, sector: sector, region: region, stage: stage,
      title: title,
      efficiency: clamp(rng.range(0.92, 1.10) + (effBonus || 0), 0.9, 1.15),
      asset: asset, price: price || asset
    };
  }

  /* Start with two properties in the same region but different supply
     stages, so one good purchase can complete a region combo or the
     supply chain (agriculture -> industry/transport -> tourism/service). */
  var initialOwned = [
    makeProperty(sA, rFocus, INITIAL_ASSET, INITIAL_ASSET, 0.01),
    makeProperty(sB, rFocus, INITIAL_ASSET, INITIAL_ASSET, 0.01)
  ];

  /* Market templates each week (prices rise over the 8 weeks):
     1. even weeks: a sector from the supply stage the player is missing
        (supply-chain completion, premium); odd weeks: a starting sector
        (sector link, premium)
     2. rotating sector in the home region (region link, premium)
     3. rotating sector elsewhere (cheaper, new network seed)
     4. rotating sector elsewhere                                          */
  var missingBucket = ["raw","mid","sale"].filter(function(b){
    return b !== sectorById(sA).bucket && b !== sectorById(sB).bucket;
  })[0];
  var missingSectors = SECTORS.filter(function(sec){
    return sec.bucket === missingBucket;
  }).map(function(sec){ return sec.id; });
  var markets = [];
  for (var t=0;t<TURNS;t++){
    var base = 180 * Math.pow(1.24, t);
    function priced(factor){ return Math.max(80, Math.round(base * factor * rng.range(0.82, 1.28) / 10) * 10); }
    var p1 = priced(1.08), p2 = priced(1.08), p3 = priced(0.92), p4 = priced(0.97);
    /* Agriculture is the only raw-stage sector, so when it is the missing
       stage it is offered less often, to keep market sector shares even. */
    var offerMissing = missingSectors.length > 1 ? (t % 2 === 0) : (t % 4 === 0);
    var card1Sector = offerMissing
      ? missingSectors[Math.floor(t/2) % missingSectors.length]
      : (t % 4 === 1 || t % 4 === 0 ? sA : sB);
    function pricedProperty(sector, region, asset, effBonus){
      var price = Math.max(80, Math.round(
        asset * sectorById(sector).priceFactor * rng.range(0.97, 1.03) / 10) * 10);
      return makeProperty(sector, region, asset, price, effBonus);
    }
    markets.push([
      pricedProperty(card1Sector, regionOrder[(t+1)%4], p1, 0),
      pricedProperty(order[t%5], rFocus, p2, 0),
      pricedProperty(order[(t+2)%5], regionOrder[(t+2)%4], p3, 0.02),
      pricedProperty(order[(t+3)%5], regionOrder[(t+3)%4], p4, 0.01)
    ]);
  }

  /* Per-property weekly noise, precomputed for every property that exists. */
  var noise = {};
  for (var id=0; id<nextId; id++){
    noise[id] = [];
    for (var w=0; w<TURNS; w++) noise[id].push(rng.gauss(0.04));
  }

  var factors = [rng.gauss(0.55), rng.gauss(0.55), rng.gauss(0.55)];
  var momentum = {}; SECTORS.forEach(function(s){ momentum[s.id]=0; });
  var regionState = {}; REGIONS.forEach(function(r){ regionState[r.id]=0; });
  var turns = [];
  for (var t2=0;t2<TURNS;t2++){
    if (t2>0){
      factors = factors.map(function(f){
        var jump = rng.next() < 0.12 ? rng.gauss(0.7) : 0;
        return clamp(0.55*f + rng.gauss(0.55) + jump, -1.3, 1.3);
      });
    }
    var sectorReturns = {};
    var momentumNow = {};
    SECTORS.forEach(function(s){ momentumNow[s.id] = momentum[s.id]; });
    SECTORS.forEach(function(s){
      var drive = 0;
      for (var i=0;i<3;i++) drive += sens[s.id][i] * factors[i] * factorScale[i];
      sectorReturns[s.id] = clamp(s.drift + 0.33*drive + momentum[s.id] +
                                  rng.gauss(s.idio * 0.8), -0.5, 0.95);
    });
    /* Momentum: a sector that ran hot keeps some of its heat for a few
       weeks (and a cold sector stays cold), decaying a little slower
       than half each week. This is the trend the player can ride or
       fade; reading it is one of the edges past the obvious plays. */
    SECTORS.forEach(function(s){
      momentum[s.id] = clamp(0.58*momentum[s.id] +
        0.30*(sectorReturns[s.id] - s.drift), -0.13, 0.13);
    });
    /* Region shocks: a persistent local mood plus occasional local
       events (storm, roadworks, a surge of visitors...). The shock is
       common to every property in the region, whatever its sector, so
       concentrating in one region concentrates this risk too. Typical
       size is about +/-9 return points, with event weeks larger. */
    var regionMods = {};
    REGIONS.forEach(function(r){
      var event = rng.next() < 0.14 ? rng.gauss(0.11) : 0;
      regionState[r.id] = clamp(0.45*regionState[r.id] + rng.gauss(0.055) + event,
        -0.26, 0.26);
      regionMods[r.id] = regionState[r.id];
    });
    turns.push({
      factors: factors.slice(),
      sectorReturns: sectorReturns,
      momentum: momentumNow,
      regionMods: regionMods,
      market: markets[t2],
      newspaper: makeNewspaper(rng, factors),
      rumor: makeRumor(rng, markets[t2], sectorReturns),
      local: makeLocalPaper(rng, regionMods)
    });
  }
  /* Weekly payout-volatility draws, taken after everything else so the
     island itself (market, prices, returns) is unchanged for a seed.
     Precomputed per week, so the swing reproduces with the seed whatever
     the player does. */
  var volZ = [];
  for (var vz=0; vz<TURNS; vz++) volZ.push(rng.gauss(1));
  /* Property types are drawn last, like volZ, so the island (market
     composition, returns, shocks) for a seed is unchanged; only the
     personalities and their small price premiums are new. */
  var allProps = initialOwned.slice();
  markets.forEach(function(m){ m.forEach(function(c){ allProps.push(c); }); });
  allProps.forEach(function(prop){
    prop.type = PROP_TYPE_IDS[rng.int(3)];
    if (initialOwned.indexOf(prop) < 0){
      prop.price = Math.max(80, Math.round(
        prop.price * PROP_TYPES[prop.type].priceFactor / 10) * 10);
    }
  });
  var growthDraw = {};
  allProps.forEach(function(prop){
    growthDraw[prop.id] = [];
    for (var w2=0; w2<TURNS; w2++) growthDraw[prop.id].push(rng.next());
  });
  return { seed: seedStr, sens: sens, factorScale: factorScale, initialOwned: initialOwned, turns: turns, noise: noise, volZ: volZ, growthDraw: growthDraw };
}

function makeNewspaper(rng, factors){
  var idx = 0;
  for (var i=1;i<3;i++) if (Math.abs(factors[i]) > Math.abs(factors[idx])) idx = i;
  if (Math.abs(factors[idx]) < 0.25){
    return "穏やかな週になりそうだ。どの業種も大きな波はなさそうだ。";
  }
  var trueDir = factors[idx] > 0 ? "pos" : "neg";
  var accurate = rng.next() < 0.70;
  var dir = accurate ? trueDir : (trueDir === "pos" ? "neg" : "pos");
  var strength = Math.abs(factors[idx]) > 0.8 ? "【速報】" : "";
  return strength + NEWS_TEXT[FACTORS[idx].id][dir];
}
function makeRumor(rng, market, sectorReturns){
  var present = [];
  market.forEach(function(c){ if (present.indexOf(c.sector) < 0) present.push(c.sector); });
  present.sort(function(a,b){ return sectorReturns[b] - sectorReturns[a]; });
  var accurate = rng.next() < 0.55;
  var target = accurate ? present[0] : present[present.length-1 - rng.int(Math.min(2, present.length))];
  var s = sectorById(target);
  return "「" + s.rumor + "」——" + s.name + "が跳ねるかも、と酒場ではもっぱらの噂だ。";
}

/* The local paper reports the region with the biggest shock, seen
   through noise: the direction is right roughly two weeks in three,
   more often when the shock is large. Calm weeks are reported as calm. */
var LOCAL_POS = ["観光客が増えて店先が賑わっている", "地元の催しで人出が増えている",
  "工事が終わって人通りが戻ってきた", "荷動きが活発で商いが上向いている"];
var LOCAL_NEG = ["荒天で人通りが減っている", "道路工事で店先が閑散としている",
  "観光客が減って宿や店が静かだ", "荷動きが鈍って商いが冷えている"];
function makeLocalPaper(rng, regionMods){
  var best = REGIONS[0];
  REGIONS.forEach(function(r){
    if (Math.abs(regionMods[r.id]) > Math.abs(regionMods[best.id])) best = r;
  });
  if (Math.abs(regionMods[best.id]) < 0.045){
    return "各地とも大きな異変はなさそうだ。地域ごとの差は小さい週かもしれない。";
  }
  var observed = regionMods[best.id] + rng.gauss(0.26);
  var pos = observed > 0;
  var phrase = rng.pick(pos ? LOCAL_POS : LOCAL_NEG);
  return best.place + "（" + best.name + "）では、" + phrase + "らしい。今週はこの地域全体が" +
    (pos ? "好調" : "不調") + "かもしれない。";
}

/* ================= combo & group funding ================= */
/* Two layers of combos. The public ones are all in the manual with
   worked examples: same sector, same region, the supply chain, its
   exact island recipe (agriculture + industry + retail), the sightseeing
   trio, same personality, and the balanced personalities. The hidden
   ones are never named or hinted at in detail before they first come
   together: four sector-pair links, four investment-style conditions
   (ESG / momentum / value / contrarian), a region-specialty family
   (a named sector pair in its home region), and a size family (all
   small or all large). Discovery is per pattern, so finding one
   region's specialty or one size never reveals another pattern's
   name or condition in the preview.
   Only the single strongest multiplier ever applies, so overlaps
   (the island recipe is also a supply chain; a sightseeing trio in
   one region is also a region combo) resolve by multiplier, then by
   the priority below. Effectiveness (smallest allocation) and the
   payout swing apply to every combo the same way. */
var LINK_COMBOS = [
  {id:"green-tourism", name:"グリーンツーリズム", pair:["agriculture","tourism"], mult:1.35},
  {id:"tourism-route", name:"観光ルート",         pair:["tourism","transport"],   mult:1.25},
  {id:"local-food",    name:"地産地消",           pair:["agriculture","service"], mult:1.30},
  {id:"food-processing", name:"食品加工連携",     pair:["agriculture","industry"], mult:1.25}
];
var REGION_SPECIALTIES = [
  {region:"south", pair:["tourism","transport"], name:"珊瑚浜クルーズ",hint:"へ客を招き、運ぶ2業種を探そう。"},
  {region:"east",  pair:["agriculture","industry"], name:"麦穂平野の食品コンビナート",hint:"の恵みを加工する2業種を探そう。"},
  {region:"north", pair:["transport","industry"], name:"潮見港の港湾コンビナート",hint:"で造り、運ぶ2業種を探そう。"},
  {region:"west",  pair:["industry","service"], name:"鉄錆山の鉱山商店街",hint:"で作り、街で売る2業種を探そう。"}
];
const DEEP_MAX=.95, SMALL_GROWTH_MAX=220;
var VALUE_MAX = 0.98;
function isBargain(ratio){ return Number.isFinite(ratio) && ratio <= VALUE_MAX; }
var SIZE_SMALL_MAX = 200, SIZE_LARGE_MIN = 450;
var MOMENTUM_COMBO_MIN = 0.03; /* same threshold as the 勢い↗/↘ memo marks */
function countWhere(cards, fn){
  var n = 0;
  cards.forEach(function(c){ if (fn(c)) n++; });
  return n;
}
function sectorCounts(cards){
  var counts = {};
  cards.forEach(function(c){ counts[c.sector] = (counts[c.sector] || 0) + 1; });
  return counts;
}
function isExactSectorSet(cards, ids){
  var counts = sectorCounts(cards);
  return ids.every(function(id){ return counts[id] === 1; });
}
function hiddenOption(id, name, mult, desc){
  return {type:"hidden", id:id, name:name, mult:mult, hidden:true,
    desc:desc, note:desc + "。利益×" + mult, priority:30};
}
// The catalog order is also the permanent album numbering. Append, do not sort.
// The first fourteen IDs and their conditions are shared with old saves.
const catalog=[];
function entry(id,category,name,mult,desc,hint,test,all=false){
  catalog.push({id,category,name,mult,desc,hint,test,all,no:catalog.length+1});
}
const industry="産業",invest="投資",locality="地域",manage="経営";
LINK_COMBOS.forEach((c,i)=>{
  const [a,b]=c.pair;
  entry(c.id,industry,c.name,c.mult,sectorById(a).name+"と"+sectorById(b).name+"だけで、両方を含む3件",
    ["畑の風景も観光資源。","旅先と、そこへ運ぶ足をそろえよう。","とれたてを地元の店先へ。","畑の収穫にひと手間加えて。"][i],
    ({counts:n})=>n[a]>0&&n[b]>0&&n[a]+n[b]===3);
});
entry("esg",invest,"ESG投資",1.45,"農業と小売を含む円熟型3件","畑の恵みを店先へ。堅実な店だけで支えよう。",
  ({counts:n,stable})=>n.agriculture&&n.service&&stable===3);
for(const direction of [1,-1]){
  const up=direction===1;
  entry(up?"momentum":"contrarian",invest,up?"モメンタム投資":"逆張り投資",up?1.4:1.5,
    "業種の勢いがすべて"+(up?"↗":"↘"),up?"追い風の業種に乗ろう。":"向かい風の業種をあえて選ぼう。",
    ({cards,momentum:m})=>m&&cards.every(p=>direction*m[p.sector]>=MOMENTUM_COMBO_MIN));
}
entry("value",invest,"バリュー投資",1.45,"円熟型2件以上＋取得時の資産比98%以下が2件以上",
  "値札と資産価値を比べて、守りを固めよう。",({stable,cheap})=>stable>=2&&cheap>=2);
REGION_SPECIALTIES.forEach(spec=>{
  const [a,b]=spec.pair,region=regionById(spec.region);
  entry("region-specialty-"+spec.region,locality,spec.name,1.45,region.place+"の"+sectorById(a).name+"と同地域の"+sectorById(b).name+"を含む3件",
    region.place+spec.hint,
    ({cards})=>[a,b].every(id=>cards.some(p=>p.region===spec.region&&p.sector===id)));
});
entry("size-small",invest,"小型株投資",1.35,"資産価値200万円以下の3件","小さな店が多い序盤にチャンス。",({cards})=>cards.every(p=>p.asset<=SIZE_SMALL_MAX));
entry("size-large",invest,"大型株投資",1.45,"資産価値450万円以上の3件","後半の市場で大きな物件を集めよう。",({cards})=>cards.every(p=>p.asset>=SIZE_LARGE_MIN));
// Six new earnings combinations. Only these pre-settlement conditions can
// affect recommendations, and only once discovered in this playthrough.
entry("quality",invest,"クオリティ投資",1.5,"運営効率105%以上の3件","比較表の右端に注目。",({cards})=>cards.every(p=>p.efficiency>=1.05));
entry("garp",invest,"GARP投資",1.6,"成長型2件以上＋取得時の資産比98%以下が2件以上","成長の芽を、手頃な値段で。",({growth,cheap})=>growth>=2&&cheap>=2);
entry("small-growth",invest,"小型成長株",1.65,"取得時の資産価値が"+SMALL_GROWTH_MAX+"万円以下の成長型3件","小さなうちに迎えた、伸び盛りの店をそろえよう。",({growth,cards})=>growth===3&&cards.every(p=>(p.acquiredAsset??p.asset)<=SMALL_GROWTH_MAX));
entry("seafood",industry,"海の幸フルコース",2.85,"漁船団か漁港市場＋缶詰工場か食品工場＋小売。全件黒字が条件",
  "港で仕入れた魚を加工して店先へ。",({has,counts:n})=>has("漁船団","漁港市場")&&has("缶詰工場","食品工場")&&n.service,true);
entry("resort",industry,"南国リゾート計画",1.75,"リゾートホテルか温泉旅館を含む観光2件＋運輸1件",
  "宿を含む二つの観光名所に、旅人を運ぶ足を。",({has,counts:n})=>has("リゾートホテル","温泉旅館")&&n.tourism===2&&n.transport);
entry("shipyard",industry,"造船王国",1.9,"造船所＋鉱山か精錬所＋運輸1件","船を造るには、金属と運び手も必要。",
  ({has,counts:n})=>has("造船所")&&has("鉱山","精錬所")&&n.transport);
// Keep the original album numbers. Only entries with null multipliers are stamps.
entry("weather",invest,"全天候型投資",null,"観光か農業＋小売＋工業か運輸で全件黒字","晴れ、雨、交易。それぞれの得意分野で全員黒字へ。",
  ({notes})=>notes.includes("weather"));
entry("deep-value",invest,"ディープバリュー",1.65,"取得時の資産比95%以下の3件","割安の印が付く店の中でも、特に安いものを。",({cards})=>cards.length===3&&cards.every(p=>p.buyRatio<=DEEP_MAX));
entry("barbell",invest,"バーベル戦略",null,"円熟型2件と成長型1件。成長型に6枚以上配分","二つの守りを置いて、攻めの一手に厚く張ろう。",
  ({stable,rows})=>stable===2&&rows.some(r=>r.type==="growth"&&r.chips>=6));
entry("sizes",manage,"三匹のこぶた",null,"小型・中型・大型を1件ずつ運用","大きさの異なる三つの店。",({cards})=>new Set(cards.map(p=>p.asset<=SIZE_SMALL_MAX?0:p.asset>=SIZE_LARGE_MIN?2:1)).size===3);
entry("island-group",manage,"島の財閥",null,"決算時に4地域すべての物件を保有","島の東西南北に支店を開こう。",({list})=>new Set(list.map(p=>p.region)).size===4);
entry("all-in",manage,"勝負師",null,"13枚使い、運用全件が黒字","前の週に力をため、次の週で使い切ろう。",({rows})=>sum(rows.map(r=>r.chips))===13&&rows.every(r=>r.rate>0));
entry("recovery",manage,"嵐の後の虹",null,"前週の合計運用益が赤字で、今週は全件黒字","沈んだ翌週はみんなで浮上。",({s,rows})=>s.history.at(-1)?.net<0&&rows.every(r=>r.rate>0));
entry("rotation",manage,"選択と集中",null,"同じ週に売却と購入を行い、全件黒字","店を入れ替えた週に、全員黒字で決めよう。",({s,rows})=>s.sell.length&&s.buy!=null&&rows.every(r=>r.rate>0));
entry("founders",manage,"長期投資家",null,"初期の2件を最終週まで保有し、最終週に両方を運用","最後の週は創業時の仲間と。",({s,g,cards})=>s.week===TURNS-1&&g.initialOwned.every(p=>cards.some(x=>x.id===p.id)));
entry("trio",manage,"不動の三銃士",null,"同じ3件で3週連続、毎週の合計運用益が黒字","顔ぶれを変えずに黒字を重ねよう。",({s,net,cards})=>cards.length===3&&s.week>=2&&net>0&&s.history.slice(-2).every(h=>h.net>0&&cards.every(p=>h.rows.some(r=>r.id===p.id))));
// Old saves retain the original eligibility and payout, including in previews.
const catalog15=catalog.map(c=>{
  if(c.id==="deep-value")return {...c,mult:null};
  if(c.id==="small-growth")return {...c,desc:"資産価値200万円以下の成長型3件",
    hint:"小さくて伸び盛りの店をそろえよう。",test:({growth,cards})=>growth===3&&cards.every(p=>p.asset<=SIZE_SMALL_MAX)};
  return c;
});
const catalog14=catalog15.slice(0,14);
const catalogFor=s=>s.rules==="1.6"?catalog:s.rules==="1.5"?catalog15:catalog14;
function asCombo(c){
  if(c.mult==null)return {id:c.id,name:c.name,desc:c.desc,type:"stamp",mult:null};
  const option=hiddenOption(c.id,c.name,c.mult,c.desc);
  if(c.all)option.requiresAllProfit=true;
  return option;
}
function matchesFor(cards,context){
  return {cards,counts:sectorCounts(cards),momentum:context?.momentum,
    stable:countWhere(cards,p=>p.type==="stable"),growth:countWhere(cards,p=>p.type==="growth"),
    cheap:countWhere(cards,p=>isBargain(p.buyRatio)),
    has:(...names)=>cards.some(p=>names.includes(p.title?.split("・").at(-1).split("（")[0]))};
}
function detectHiddenCombos(cards,context,pool=catalog){
  if(cards.length!==3)return [];
  const facts=matchesFor(cards,context);
  return pool.filter(c=>c.mult!=null&&c.test(facts)).map(asCombo);
}
function collectStamps(s,g,cards,list,rows,net,notes){
  const facts={...matchesFor(cards),s,g,list,rows,net,notes};
  return catalogFor(s).filter(c=>c.mult==null&&c.test(facts)).map(asCombo);
}
/* discovered: when given (operate preview), only hidden combos already
   discovered this game are offered, so an undiscovered one never leaks
   its name or condition; when omitted (settling the week), every
   hidden combo counts. saturation carries the same-region streak so
   the region option uses its effective (possibly worn-down)
   multiplier; a saturated region combo can lose to another combo. */
function evaluateCombo(cards, discovered, saturation, context, pool=catalog){
  if (cards.length !== 3) return null;
  var sectors = cards.map(function(c){ return c.sector; });
  var regions = cards.map(function(c){ return c.region; });
  var stages  = cards.map(function(c){ return c.stage; });
  var types   = cards.map(function(c){ return c.type; });
  var options = [];
  if (isExactSectorSet(cards, ["agriculture", "industry", "service"]))
    options.push({type:"island", name:"島内完結コンボ", mult:2.65,
      requiresAllProfit:true, priority:50,
      note:"農業＋工業＋小売。島の中で作って加工して売る形。3件とも黒字なら利益×2.65、1件でも赤字なら倍率なし"});
  if (new Set(stages).size === 3)
    options.push({type:"supply", name:"供給網コンボ", mult:2.5,
      requiresAllProfit:true, priority:50,
      note:"農業→工業・運輸→観光・小売。3件とも黒字なら利益×2.5、1件でも赤字なら倍率なし"});
  if (new Set(sectors).size === 1)
    options.push({type:"sector", name:"同業種コンボ", mult:1.5, priority:40,
      note:sectorById(sectors[0]).name + "×3。利益×1.5。当たれば大きいが沈むと全滅"});
  var sameRegion = new Set(regions).size === 1;
  if (sameRegion){
    var rMult = effectiveRegionMult(regions[0], saturation);
    var rStreak = (saturation && saturation.region === regions[0]) ? saturation.streak : 0;
    var rNote = regionById(regions[0]).name + "×3。利益×" + rMult;
    if (rMult < 1.5){
      rNote += "（飽和中：本来×1.5。地域を変えるか休むと回復）";
    } else {
      rNote += "。次週も続けると×1.35";
    }
    if (rStreak >= 2) rNote += "。いまは下限の×1.2";
    options.push({type:"region", name:"同地域コンボ", mult:rMult, region:regions[0],
      baseMult:1.5, saturated:rMult < 1.5, priority:40, note:rNote});
  }
  if (isExactSectorSet(cards, ["tourism", "transport", "service"]))
    options.push({type:"sightseeing", name:"観光満喫コンボ", mult:1.4, priority:20,
      note:"観光＋運輸＋小売。泊まって、移動して、おみやげを買う形。利益×1.4"});
  if (new Set(types).size === 1){
    var sameTypeMult = {growth:1.4, stable:1.3, linkage:1.3}[types[0]];
    options.push({type:"same-type", name:propType(cards[0]).name + "そろいコンボ",
      mult:sameTypeMult, priority:20,
      note:propType(cards[0]).name + "×3。利益×" + sameTypeMult});
  }
  if (new Set(types).size === 3)
    options.push({type:"balanced-type", name:"バランス型コンボ", mult:1.25, priority:10,
      note:"成長型＋円熟型＋連携型。跳ねる役・堅い役・つなぐ役がそろう形。利益×1.25"});
  detectHiddenCombos(cards,context,pool).forEach(function(hidden){
    if (!discovered || discovered[hidden.id]) options.push(hidden);
  });
  if (!options.length)
    return {type:"none", name:"コンボなし（分散投資）", mult:1.0,
      note:"倍率は付かないが、逆に動く業種が守りになる"};
  options.sort(function(a,b){
    return (b.mult - a.mult) || ((b.priority || 0) - (a.priority || 0));
  });
  var chosen = options[0];
  /* Operating three from one region wears that region out even when a
     stronger combo takes the multiplier. */
  if (sameRegion && chosen.type !== "region"){
    var worn = effectiveRegionMult(regions[0], saturation);
    chosen.note += "／同地域倍率は" +
      (worn < 1.5 ? "×" + worn + "まで飽和中" : "次週から飽和していく");
  }
  return chosen;
}

/* Payout volatility: the stronger the combo (multiplier) and the bigger
   the group-funding network behind it, the wider the swing on the extra
   distribution (combo bonus + group bonus). The factor is lognormal
   with mean 1 (the uplift offsets the mean lost to clamping, verified
   by simulation at every strength), so the expected payout is unchanged
   and only the spread grows: the median payout of a strong combo sits
   below its mean, so obvious combo play disappoints more often than it
   over-delivers, while weak or no-combo allocations stay nearly steady.
   The weekly draw comes from the seed (game.volZ), and the result sheet
   only ever describes the swing in words, never the factor itself. */
function comboStrength(multApplied, gb){
  var multPart = clamp((multApplied - 1) / 1.5, 0, 1);
  var groupPart = gb && gb.power > 0 ? gb.power / (gb.power + 8) : 0;
  return clamp(0.78 * multPart + 0.5 * groupPart, 0, 1);
}
function comboVolatility(gameObj, turnIndex, strength){
  var sigma = 0.04 + 0.54 * strength;
  var z = gameObj.volZ[turnIndex];
  /* The uplift offsets the mean lost to clamping the tail, so the
     factor stays mean-1 at every strength. */
  return clamp(Math.exp(sigma * z - sigma * sigma / 2), 0.30, 1.7) *
    (1 + 0.075 * Math.pow(strength, 3));
}
function volatilityLabel(vol, strength){
  if (strength < 0.12) return "";
  if (vol >= 1.45) return "大当たり！連携が噛み合って、資金がどっと降ってきた！";
  if (vol >= 1.12) return "好調な配布！思った以上に資金が降ってきた。";
  if (vol <= 0.55) return "伸び悩み…噛み合わせが今ひとつで、配布は控えめだった。";
  if (vol <= 0.75) return "やや伸び悩み。配布は少し控えめだった。";
  return "";
}

/* Group funding bonus: the bigger the network behind the selected
   properties (same-sector + same-region holdings), the bigger the extra
   distribution on a profitable week. Power grows roughly quadratically
   as the network fills in, so accumulation visibly jumps the payout. */
function groupBonus(owned, selectedProps){
  var power = 0, assetSum = 0, linkageCount = 0;
  selectedProps.forEach(function(p){
    var sameSector = 0, sameRegion = 0;
    owned.forEach(function(o){
      if (o.sector === p.sector) sameSector++;
      if (o.region === p.region) sameRegion++;
    });
    power += (sameSector - 1) + (sameRegion - 1);
    if (p.type === "linkage"){ power += LINKAGE_POWER_BONUS; linkageCount++; }
    assetSum += p.asset;
  });
  /* Diminishing returns (power^0.75): a big network still pays visibly
     more, but tightly linked pairs (e.g. industry x transport on the
     trade factor) cannot inflate the bonus without bound. Accumulation
     alone therefore plateaus; passing it needs timing and hint play. */
  var effective = Math.pow(power, 0.75);
  return { power: power, effective: effective, assetSum: assetSum,
           linkageCount: linkageCount,
           amount: assetSum * GROUP_BONUS_RATE * effective };
}
function cloneProperty(p){
  return { id:p.id, sector:p.sector, region:p.region, stage:p.stage, title:p.title,
           type:p.type, efficiency:p.efficiency, asset:p.asset, price:p.price,
           acquiredAsset:p.acquiredAsset??p.asset,
           buyRatio: p.buyRatio != null ? p.buyRatio
             : (p.asset ? p.price / p.asset : 1),
           fatigue:0 };
}
function rankFor(score, cLine=1600){
  if (score >= 4100) return {grade:"S級", title:"伝説の買収王", rank:"S級・伝説の買収王", comment:"島の物件ネットワークはあなたの手の中。資金が降ってくる音が止まらない。"};
  if (score >= 3100) return {grade:"A級", title:"島を動かす大商人", rank:"A級・島を動かす大商人", comment:"集めた物件同士が呼び合う、見事なネットワークだった。"};
  if (score >= 2400) return {grade:"B級", title:"頼れる商会のまとめ役", rank:"B級・頼れる商会のまとめ役", comment:"堅実に版図を広げた。あとは疲弊の管理と、噂に乗る勇気だ。"};
  if (score >= cLine) return {grade:"C級", title:"港町の商人", rank:"C級・港町の商人", comment:"まずまずの商い。同業種・同地域で固めるとボーナスが跳ねるよ。"};
  return {grade:"D級", title:"見習い商人", rank:"D級・見習い商人", comment:"島の相場は甘くない。序盤の安い物件を集めて、同じシードで再挑戦してみよう。"};
}
function spriteHTML(src, cls){
  return '<img class="pixel' + (cls ? " " + cls : "") + '" src="' + src +
    '" alt="" aria-hidden="true" draggable="false">';
}
