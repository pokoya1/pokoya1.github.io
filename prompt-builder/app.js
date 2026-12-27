'use strict';
/* キャラクター画像生成プロンプトビルダー
   純粋な合成ロジック（buildPrompt）は DOM から分離し、Node でも検証できる構造にする。 */

function pickText(item, ai) {
  if (!item) return '';
  if (ai && item[ai]) return item[ai];
  return item.common || '';
}
function findItem(list, id) {
  return (list || []).find(function (x) { return x.id === id; }) || null;
}

function buildPrompt(data, state) {
  var ai = state.ai || 'gemini';
  var cats = data.categories || {};
  function sel(cat) { return findItem((cats[cat] || {}).items, state[cat]); }

  var character = findItem(data.characters, state.character) || (data.characters || [])[0];
  var outfit = sel('outfits');
  function free(cat) { return (state['free_' + cat] || '').trim(); }
  var outfitChanged = free('outfits') ? true : (outfit && outfit.id !== 'outfit_ref');

  /* 複数素材合成モード */
  var comp = (state.compositeMode && data.composite) ? data.composite : null;
  var cPos = comp ? findItem(comp.charPosition, state.charPosition) : null;
  var outfitRole = comp ? findItem(comp.outfitRole, state.outfitRole) : null;
  var bgRole = comp ? findItem(comp.bgRole, state.bgRole) : null;
  var bgStyle = comp ? findItem(comp.bgStyle, state.bgStyle) : null;
  var assetA = comp ? findItem(comp.assetALayout, state.assetALayout) : null;
  var textPos = comp ? findItem(comp.textPosition, state.textPosition) : null;
  var outfitUsed = !!(outfitRole && outfitRole.id !== 'outfit_img_none');
  var bgUsed = !!(bgRole && bgRole.id !== 'bg_img_none');
  var assetUsed = !!(assetA && assetA.id !== 'asset_none');
  var textB = comp ? (state.textB || '').trim() : '';
  var imgNo = 1;
  var charNo = imgNo++;
  var outfitNo = outfitUsed ? imgNo++ : 0;
  var bgNo = bgUsed ? imgNo++ : 0;
  var assetNo = assetUsed ? imgNo++ : 0;

  /* [Character] */
  var charLines = [];
  if (comp) {
    if (outfitUsed) {
      charLines.push('Dress the character in the outfit from Image ' + outfitNo + ' as instructed above; do not keep the outfit from Image 1.');
    } else if (outfitChanged) {
      charLines.push('Change only the outfit of the character from Image 1 to the specified clothes below.');
      if (ai === 'gpt' && (data.referenceAnchors || {}).gptOutfitChange) charLines.push(data.referenceAnchors.gptOutfitChange);
    } else {
      charLines.push('Keep the outfit from Image 1 unchanged; change only the expression and pose as specified below.');
    }
  } else if (state.useReference) {
    var anchors = (state.compactMode && data.referenceAnchorsShort) ? data.referenceAnchorsShort : (data.referenceAnchors || {});
    charLines.push(ai === 'muse' && anchors.muse ? anchors.muse : (ai === 'gemini' && anchors.gemini ? anchors.gemini : (anchors.common || '')));
    if (outfitChanged) {
      charLines.push(anchors.outfitChange || 'Change only the outfit to the specified clothes below.');
      if (ai === 'gpt' && anchors.gptOutfitChange) charLines.push(anchors.gptOutfitChange);
    }
  } else if (character) {
    charLines.push(pickText(character, ai));
  }

  /* [Scene & Composition] : 距離→角度→表情→ポーズ→仕草→服装→背景→ぼかし→アスペクト比 */
  var scene = [];
  var camCount = 0;
  ['distances', 'azimuths', 'elevations', 'poses', 'gestures'].forEach(function (cat) {
    var item = sel(cat);
    if (state.compactMode && !free(cat) && item && (item.id === 'az_front' || item.id === 'el_eye')) return;
    var t = free(cat) || pickText(item, ai);
    if (t) { scene.push(t); if (cat === 'distances' || cat === 'azimuths' || cat === 'elevations') camCount++; }
  });
  var expText = free('expressions') || pickText(sel('expressions'), ai);
  if (expText) {
    var inten = findItem(data.intensity, state.intensity) || { prefix: '' };
    scene.splice(camCount, 0, (inten.prefix || '') + expText);
  }
  if (outfit && !(comp && outfitUsed)) {
    if (!(state.useReference && !outfitChanged)) {
      var ot = free('outfits') || pickText(outfit, ai);
      if (ot && !(!free('outfits') && !state.useReference && outfit.id === 'outfit_ref')) scene.push(ot);
    }
  }
  var bg = (comp && bgUsed) ? '' : (free('backgrounds') || pickText(sel('backgrounds'), ai));
  if (bg) scene.push(bg);
  var posText = free('positions') || pickText(sel('positions'), ai);
  if (posText) scene.push(posText);
  var distItem = sel('distances');
  var isWide = !free('distances') && distItem && (distItem.id === 'dist_wide' || distItem.id === 'dist_long');
  if (state.bokeh && !isWide) {
    var bk = pickText((data.options || {}).bokeh, ai);
    if (bk) scene.push(bk);
  }
  var ar = pickText(sel('aspectRatios'), ai);
  if (ar) scene.push(ar);
  var customAdd = (state.customAdd || '').trim();
  if (customAdd) scene.push(customAdd);
  if (data.direction && state.direction && state.direction.length) {
    var dirItems = [];
    (data.direction.groups || []).forEach(function (g) { dirItems = dirItems.concat(g.items || []); });
    state.direction.forEach(function (id) {
      var t = pickText(findItem(dirItems, id), ai);
      if (t) scene.push(t);
    });
  }
  if (isWide) scene.push('the character appears small in the frame, seen from far away');

  var out = [];
  if (comp) {
    out.push('[Multi-Image Composition]');
    out.push('Combine the attached images into a single cohesive illustration according to the following instructions:');
    out.push('- Image ' + charNo + ' (Character): Keep the exact same character\'s face, hairstyle, and art style from Image ' + charNo + (cPos && pickText(cPos, ai) ? ', ' + pickText(cPos, ai) : '') + '.' + (ai === 'gemini' ? ' Do NOT redesign, reinterpret, beautify, or modify the character in any way; keep the design identical to Image ' + charNo + '.' : ''));
    if (outfitUsed) {
      var oNote = (state.outfitNote || '').trim();
      out.push('- Image ' + outfitNo + ' (Outfit): Dress the character in the outfit shown in Image ' + outfitNo + ', preserving its design, colors, and details.' + (oNote ? ' Note: ' + oNote : ''));
    }
    if (bgUsed) {
      var bNote = (state.bgNote || '').trim();
      out.push('- Image ' + bgNo + ' (Background): Use Image ' + bgNo + ' ' + pickText(bgRole, ai) + '.' + (bgStyle && pickText(bgStyle, ai) ? ' ' + pickText(bgStyle, ai) + '.' : '') + (bNote ? ' Note: ' + bNote : ''));
    }
    if (assetUsed) {
      var aNote = (state.assetNote || '').trim();
      out.push('- Image ' + assetNo + ' (Additional Material): Use Image ' + assetNo + ', ' + pickText(assetA, ai) + '.' + (aNote ? ' Note: ' + aNote : ''));
    }
    if (textB) {
      var tp = textPos ? pickText(textPos, ai) : '';
      out.push('- Overlay Text: Render the following text clearly and accurately without typos' + (tp ? ', ' + tp : '') + ':');
      out.push('「' + textB + '」');
    }
    out.push('- Overall Integration: Match lighting, shadows, and color tone naturally across the image while preserving the specified styles.');
    out.push('');
  }
  out.push('[Character]');
  out.push(charLines.filter(Boolean).join('\n'));
  out.push('');
  out.push('[Scene & Composition]');
  out.push(scene.join(', '));

  var theme = (state.theme || '').trim();
  if (theme) {
    out.push('');
    out.push('[Theme / Additional Instruction]');
    out.push('以下のテーマ・シチュエーションをイラスト全体の雰囲気や小物に反映させてください：');
    out.push('「' + theme + '」');
  }

  var constraints = [];
  if (state.noText) {
    var nt = pickText((data.options || {}).noText, ai);
    if (nt && comp && textB) nt = 'no watermark, no signature';
    if (nt) constraints.push(nt);
  }
  if (state.noSnow) { var ns = pickText((data.options || {}).noSnow, ai); if (ns) constraints.push(ns); }
  if (constraints.length) {
    out.push('');
    out.push('[Constraints]');
    out.push(constraints.join(', '));
  }
  return out.join('\n');
}

/* ===== ブラウザ側 ===== */

/* 指示チェック：競合・無効化・長文・重複を検出して添削案を返す（純粋関数） */
function checkPrompt(data, state) {
  var issues = [];
  function free(cat) { return (state['free_' + cat] || '').trim(); }
  var comp = state.compositeMode && data.composite;
  var outfitImg = comp && state.outfitRole && state.outfitRole !== 'outfit_img_none';
  var bgImg = comp && state.bgRole && state.bgRole !== 'bg_img_none';
  var dist = state.distances;
  var isWide = !free('distances') && (dist === 'dist_wide' || dist === 'dist_long');
  var isClose = !free('distances') && (dist === 'dist_closeup' || dist === 'dist_bust');

  if (isWide && state.bokeh) issues.push({ level: '注意', msg: '引き構図と背景ぼかしは競合します（生成文からは自動で外れています）。ぼかしをOFFにすると意図が明確になります。', fix: { type: 'uncheck', id: 'bokeh', label: 'ぼかしをOFFにする' } });
  if (isWide && (state.aspectRatios === 'ar_4_5' || state.aspectRatios === 'ar_9_16')) issues.push({ level: '提案', msg: '縦構図は引きにくいです。16:9の横構図の方が引きが効きます。', fix: { type: 'set', id: 'aspectRatios', value: 'ar_16_9', label: '16:9にする' } });
  if (dist === 'dist_closeup' && !free('distances') && (state.poses === 'pose_walk' || state.poses === 'pose_run')) issues.push({ level: '注意', msg: '顔のアップでは歩く・走るポーズが見えません。距離を全身以上にするか、ポーズを変えてください。', fix: { type: 'set', id: 'distances', value: 'dist_full', label: '全身にする' } });
  if ((state.azimuths === 'az_left' || state.azimuths === 'az_right') && !free('azimuths') && state.gestures === 'gest_eye_contact' && !free('gestures')) issues.push({ level: '注意', msg: '真横向きとカメラ目線は競合します。視線を外す仕草が自然です。', fix: { type: 'set', id: 'gestures', value: 'gest_look_away', label: '視線を外すにする' } });
  if ((state.azimuths === 'az_back' || state.azimuths === 'az_back_left' || state.azimuths === 'az_back_right') && !free('azimuths')) issues.push({ level: '提案', msg: '後ろ向きでは表情が見えません。表情指定は効きにくいので、ポーズや髪・服装の描写を厚くすると伝わります。' });
  if (state.elevations === 'el_top' && !free('elevations') && state.distances === 'dist_closeup' && !free('distances')) issues.push({ level: '注意', msg: '真上から＋顔のアップはかなり特殊な構図です。意図通りか確認してください。' });
  if (outfitImg && free('outfits')) issues.push({ level: '注意', msg: '服装画像を使用中のため、服装の自由記述は生成文に入りません。', fix: { type: 'clear', id: 'free_outfits', label: '服装の自由記述を消す' } });
  if (bgImg && free('backgrounds')) issues.push({ level: '注意', msg: '背景画像を使用中のため、背景の自由記述は生成文に入りません。', fix: { type: 'clear', id: 'free_backgrounds', label: '背景の自由記述を消す' } });
  if (!state.useReference && state.outfits === 'outfit_ref' && !free('outfits')) issues.push({ level: '注意', msg: '参照画像なし＋服装「参照画像のまま」では服装指定が入りません。', fix: { type: 'set', id: 'outfits', value: 'outfit_casual', label: 'カジュアル私服にする' } });
  var dirs = state.direction || [];
  if (dirs.indexOf('dir_negative') >= 0 && isClose) issues.push({ level: '注意', msg: '「余白を大きく」は寄り構図と競合します。距離を引くか、余白を外してください。' });
  if (dirs.indexOf('dir_telephoto') >= 0 && dirs.indexOf('dir_wideangle') >= 0) issues.push({ level: '注意', msg: '演出で「望遠圧縮」と「広角パース」が両方選ばれています。レンズ感はどちらか一方にしてください。' });
  if (dirs.length >= 6) issues.push({ level: '提案', msg: '演出要素が' + dirs.length + '個と多めです。盛りすぎると互いに打ち消し合うので、2〜4個に絞ると効きます。' });
  if (comp && state.ai === 'muse') issues.push({ level: '提案', msg: '複数画像の同時合成は Gemini / GPT の方が安定します。' });

  var freeTotal = ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','backgrounds'].reduce(function (n, c) { return n + free(c).length; }, 0);
  if (freeTotal > 240) issues.push({ level: '提案', msg: '自由記述が合計' + freeTotal + '文字と長めです。長いキャラ描写は主役感を強め、構図や背景と競合しやすくなります。短くするか、背景中心の記述にすると安定します。' });

  var allFree = ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','backgrounds'].map(free).join(' ').toLowerCase();
  if (isWide && /(close-up|close up|face focus|bust-up)/.test(allFree)) issues.push({ level: '注意', msg: '自由記述に寄りの言葉（close-up等）があり、引き構図と競合しています。' });
  if (isClose && /(full body|wide shot|long shot|head to toe)/.test(allFree)) issues.push({ level: '注意', msg: '自由記述に引きの言葉（full body等）があり、寄り構図と競合しています。' });
  if (state.bokeh && /(bokeh|depth of field)/.test(allFree)) issues.push({ level: '提案', msg: 'ぼかしの指示がテンプレートと自由記述で重複しています。' });

  var theme = (state.theme || '');
  if (state.noText && !(comp && (state.textB || '').trim()) && /(文字|テキスト|看板|ロゴ|タイトル)/.test(theme)) issues.push({ level: '注意', msg: 'テーマに文字系の要素がありますが、制約で no text が有効です。文字を描かせたい場合は制約を外してください。', fix: { type: 'uncheck', id: 'noText', label: 'no textを外す' } });

  var scene = buildPrompt(data, state).split('[Scene & Composition]')[1] || '';
  scene = scene.split('[')[0];
  var segs = scene.split(',').map(function (x) { return x.trim().toLowerCase(); }).filter(function (x) { return x.length > 12; });
  var seen = {}, dup = null;
  segs.forEach(function (x) { if (seen[x]) dup = x; seen[x] = true; });
  if (dup) issues.push({ level: '提案', msg: '生成文に重複した指示があります：「' + dup + '」' });

  return issues;
}

if (typeof document !== 'undefined') {
  var DATA = null;
  var manualEdit = false;

  function $(id) { return document.getElementById(id); }

  function currentState() {
    function v(id) { var el = $(id); return el ? el.value : ''; }
    function c(id) { var el = $(id); return el ? el.checked : false; }
    return {
      ai: (document.querySelector('input[name="ai"]:checked') || {}).value || 'gemini',
      profile: v('profile') || ((DATA && DATA.defaults) ? '' : ''),
      character: v('character') || ((DATA && DATA.defaults && DATA.defaults.character) || ''),
      useReference: c('useReference'),
      intensity: v('intensity'),
      customAdd: v('customAdd'),
      expressions: v('expressions'), poses: v('poses'), gestures: v('gestures'), outfits: v('outfits'),
      free_expressions: v('free_expressions'), free_poses: v('free_poses'), free_gestures: v('free_gestures'),
      free_outfits: v('free_outfits'), free_azimuths: v('free_azimuths'), free_elevations: v('free_elevations'), free_positions: v('free_positions'), free_distances: v('free_distances'),
      free_backgrounds: v('free_backgrounds'),
      azimuths: v('azimuths'), elevations: v('elevations'), positions: v('positions'), distances: v('distances'), aspectRatios: v('aspectRatios'), backgrounds: v('backgrounds'),
      bokeh: c('bokeh'), noText: c('noText'), noSnow: c('noSnow'),
      compactMode: c('compactMode'),
      direction: Array.prototype.map.call(document.querySelectorAll('input[name="direction"]:checked'), function (el) { return el.value; }),
      theme: v('theme'),
      compositeMode: c('compositeMode'),
      charPosition: v('charPosition'), outfitRole: v('outfitRole'), outfitNote: v('outfitNote'), bgRole: v('bgRole'), bgStyle: v('bgStyle'), bgNote: v('bgNote'),
      assetALayout: v('assetALayout'), assetNote: v('assetNote'),
      textPosition: v('textPosition'), textB: v('textB')
    };
  }

  function updateCharCount() {
    var el = $('charCount'); if (!el) return;
    el.textContent = $('preview').value.length + '文字';
  }
  function refresh() {
    if (!DATA || manualEdit) return;
    $('preview').value = buildPrompt(DATA, currentState());
    updateCharCount();
  }

  function addSelect(cat, labelText, containerId) {
    var wrap = document.createElement('label');
    wrap.className = 'field';
    var span = document.createElement('span'); span.textContent = labelText;
    var select = document.createElement('select'); select.id = cat;
    var catData = DATA.categories[cat];
    if (catData.groups) {
      catData.groups.forEach(function (gLabel) {
        var grp = document.createElement('optgroup'); grp.label = gLabel;
        (catData.items || []).filter(function (i) { return i.group === gLabel; }).forEach(function (item) {
          var o = document.createElement('option'); o.value = item.id; o.textContent = item.label; grp.appendChild(o);
        });
        if (grp.children.length) select.appendChild(grp);
      });
    } else {
      (catData.items || []).forEach(function (item) {
        var o = document.createElement('option'); o.value = item.id; o.textContent = item.label; select.appendChild(o);
      });
    }
    select.addEventListener('change', function () { manualEdit = false; if (window.__pbSyncFree) window.__pbSyncFree(); refresh(); });
    wrap.appendChild(span); wrap.appendChild(select);
    $(containerId || 'selects').appendChild(wrap);
    if (cat !== 'aspectRatios') {
      var fwrap = document.createElement('label'); fwrap.className = 'field free-field';
      var finput = document.createElement('input');
      finput.type = 'text'; finput.id = 'free_' + cat;
      finput.placeholder = labelText + 'の自由記述（入力するとテンプレートより優先）';
      finput.addEventListener('input', function () { manualEdit = false; if (window.__pbSyncFree) window.__pbSyncFree(); refresh(); });
      fwrap.appendChild(finput);
      $(containerId || 'selects').appendChild(fwrap);
    }
  }

  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function init(data) {
    DATA = data;
    /* プロファイル／キャラクターのセレクトは当面廃止（後日JSON読み込み方式へ）。
       キャラクターは prompts.json の defaults.character で決まる。要素が無い前提でガードする。 */
    var cs = $('character');
    if (cs) {
      data.characters.forEach(function (ch) {
        var o = document.createElement('option'); o.value = ch.id; o.textContent = ch.label; cs.appendChild(o);
      });
      cs.addEventListener('change', function () {
        var ch = findItem(data.characters, cs.value);
        $('charNote').textContent = ch && ch.note ? ch.note : '';
        manualEdit = false; refresh();
      });
    }
    var defChar = findItem(data.characters, (data.defaults || {}).character) || data.characters[0];
    if (defChar && defChar.note) $('charNote').textContent = defChar.note;

    var uiGroups = [
      { container: 'selectsPerson', cats: ['expressions', 'poses', 'gestures', 'outfits'] },
      { container: 'selectsScene', cats: ['backgrounds', 'positions', 'azimuths', 'elevations', 'distances', 'aspectRatios'] }
    ];
    var placed = {};
    uiGroups.forEach(function (g) {
      g.cats.forEach(function (cat) {
        if (data.categories[cat]) { addSelect(cat, data.categories[cat].label || cat, g.container); placed[cat] = true; }
      });
    });
    Object.keys(data.categories).forEach(function (cat) {
      if (!placed[cat]) addSelect(cat, data.categories[cat].label || cat, 'selectsScene');
    });

    var profSel = $('profile');
    if (profSel) {
      (data.profiles || []).forEach(function (p) {
        var o = document.createElement('option'); o.value = p.id; o.textContent = p.label; profSel.appendChild(o);
      });
      profSel.addEventListener('change', function () {
        var p = findItem(data.profiles, profSel.value);
        if (p) { setValLater('character', p.character); $('useReference').checked = !!p.useReference; var ch = findItem(data.characters, p.character); if (ch && ch.note) $('charNote').textContent = ch.note; }
        manualEdit = false; refresh();
      });
    }
    var dirBox = $('directionGroups');
    if (dirBox && data.direction) {
      (data.direction.groups || []).forEach(function (g) {
        var h = document.createElement('p'); h.className = 'dir-group-label'; h.textContent = g.label;
        dirBox.appendChild(h);
        var wrap = document.createElement('div'); wrap.className = 'dir-wrap';
        (g.items || []).forEach(function (item) {
          var lab = document.createElement('label'); lab.className = 'dir-chip';
          var cb = document.createElement('input'); cb.type = 'checkbox'; cb.name = 'direction'; cb.value = item.id;
          cb.addEventListener('change', function () { manualEdit = false; refresh(); });
          lab.appendChild(cb);
          lab.appendChild(document.createTextNode(item.label));
          wrap.appendChild(lab);
        });
        dirBox.appendChild(wrap);
      });
    }
    var intenSel = $('intensity');
    (data.intensity || []).forEach(function (p) {
      var o = document.createElement('option'); o.value = p.id; o.textContent = p.label; intenSel.appendChild(o);
    });
    intenSel.value = 'normal';
    intenSel.addEventListener('change', function () { manualEdit = false; refresh(); });
    $('customAdd').addEventListener('input', function () { manualEdit = false; refresh(); });
    function setValLater(id, val) { var el = $(id); if (el && val) el.value = val; }

    /* プリセット保存（localStorage） */
    var PKEY = 'pb_presets_v1', HKEY = 'pb_history_v1';
    function loadPresets() { try { return JSON.parse(localStorage.getItem(PKEY) || '{}'); } catch (e) { return {}; } }
    function renderPresets() {
      var sel = $('presetList'); sel.innerHTML = '';
      Object.keys(loadPresets()).forEach(function (name) {
        var o = document.createElement('option'); o.value = name; o.textContent = name; sel.appendChild(o);
      });
    }
    $('presetSave').addEventListener('click', function () {
      var name = $('presetName').value.trim(); if (!name) { toast('プリセット名を入れてください'); return; }
      var all = loadPresets(); all[name] = currentState();
      try { localStorage.setItem(PKEY, JSON.stringify(all)); } catch (e) {}
      renderPresets(); toast('保存しました');
    });
    function applyState(s) {
      if (!s) return;
      setValLater('profile', s.profile); setValLater('character', s.character);
      ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','aspectRatios','backgrounds'].forEach(function (cat) { setValLater(cat, s[cat]); });
      ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','backgrounds'].forEach(function (cat) { var el = $('free_' + cat); if (el) el.value = s['free_' + cat] || ''; });
      setValLater('intensity', s.intensity);
      $('useReference').checked = !!s.useReference; $('bokeh').checked = !!s.bokeh; $('noText').checked = !!s.noText; $('noSnow').checked = !!s.noSnow;
      $('theme').value = s.theme || ''; $('customAdd').value = s.customAdd || '';
      $('compositeMode').checked = !!s.compositeMode;
      document.querySelectorAll('input[name="direction"]').forEach(function (el) { el.checked = (s.direction || []).indexOf(el.value) >= 0; });
      var cm = $('compactMode'); if (cm) cm.checked = !!s.compactMode;
      ['charPosition','outfitRole','bgRole','bgStyle','assetALayout','textPosition'].forEach(function (id) { setValLater(id, s[id]); });
      $('assetNote').value = s.assetNote || ''; $('textB').value = s.textB || ''; $('bgNote').value = s.bgNote || ''; $('outfitNote').value = s.outfitNote || '';
      if (window.__pbSyncComposite) window.__pbSyncComposite();
      if (s.ai) { var r = document.querySelector('input[name="ai"][value="' + s.ai + '"]'); if (r) r.checked = true; }
      manualEdit = false; refresh();
    }
    $('presetLoad').addEventListener('click', function () {
      var name = $('presetList').value; if (!name) { toast('プリセットがありません'); return; }
      applyState(loadPresets()[name]); toast('読み込みました');
    });
    $('presetDelete').addEventListener('click', function () {
      var name = $('presetList').value; if (!name) return;
      var all = loadPresets(); delete all[name];
      try { localStorage.setItem(PKEY, JSON.stringify(all)); } catch (e) {}
      renderPresets(); toast('削除しました');
    });
    $('presetExport').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(loadPresets(), null, 2)], { type: 'application/json' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'prompt-builder-presets.json'; a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
    $('presetImportFile').addEventListener('change', function () {
      var f = $('presetImportFile').files[0]; if (!f) return;
      f.text().then(function (t) {
        try { var obj = JSON.parse(t); var all = loadPresets(); Object.keys(obj).forEach(function (k) { all[k] = obj[k]; }); localStorage.setItem(PKEY, JSON.stringify(all)); renderPresets(); toast('取り込みました'); }
        catch (e) { toast('取り込めませんでした'); }
      });
    });
    renderPresets();

    /* コピー履歴 */
    function renderHistory() {
      var box = $('historyList'); box.innerHTML = '';
      var hist = []; try { hist = JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch (e) {}
      hist.forEach(function (h) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'histItem';
        b.textContent = new Date(h.ts).toLocaleString() + '｜' + h.text.split('\n').slice(0, 3).join(' ').slice(0, 80) + '…';
        b.addEventListener('click', function () { manualEdit = true; $('preview').value = h.text; });
        box.appendChild(b);
      });
      if (!hist.length) { var p = document.createElement('p'); p.className = 'note'; p.textContent = 'まだ履歴はありません（コピーすると残ります）'; box.appendChild(p); }
    }
    window.__pbRecordHistory = function (text) {
      var hist = []; try { hist = JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch (e) {}
      hist.unshift({ ts: Date.now(), text: text }); hist = hist.slice(0, 10);
      try { localStorage.setItem(HKEY, JSON.stringify(hist)); } catch (e) {}
      renderHistory();
    };
    renderHistory();

    /* 複数素材合成モード */
    function fillComposite(id, list) {
      var s = $(id); if (!s || !list) return;
      list.forEach(function (item) { var o = document.createElement('option'); o.value = item.id; o.textContent = item.label; s.appendChild(o); });
    }
    if (data.composite) {
      fillComposite('charPosition', data.composite.charPosition);
      fillComposite('outfitRole', data.composite.outfitRole);
      fillComposite('bgRole', data.composite.bgRole);
      fillComposite('bgStyle', data.composite.bgStyle);
      fillComposite('assetALayout', data.composite.assetALayout);
      fillComposite('textPosition', data.composite.textPosition);
    }
    function compositeNumbers() {
      var n = 1; var r = { char: n++ };
      if ($('outfitRole').value !== 'outfit_img_none') r.outfit = n++;
      if ($('bgRole').value !== 'bg_img_none') r.bg = n++;
      if ($('assetALayout').value !== 'asset_none') r.asset = n++;
      return r;
    }
    function syncCompositeUI() {
      var on = $('compositeMode').checked;
      if (on && !$('useReference').checked) $('useReference').checked = true;
      $('compositePanel').hidden = !on;
      var nums = compositeNumbers();
      var outfitUsedNow = !!nums.outfit, bgUsedNow = !!nums.bg, assetUsedNow = !!nums.asset;
      syncFreeUI();
      $('outfitNoteField').hidden = !outfitUsedNow;
      $('bgStyleField').hidden = !bgUsedNow;
      $('bgNoteField').hidden = !bgUsedNow;
      $('assetNoteField').hidden = !assetUsedNow;
      $('textPosition').disabled = !$('textB').value.trim();
      $('textBNote').hidden = !$('textB').value.trim();
      var aiNow = (document.querySelector('input[name="ai"]:checked') || {}).value || 'gemini';
      $('museCompositeNote').hidden = !(on && aiNow === 'muse');
      var parts = ['1枚目：キャラクター画像'];
      if (outfitUsedNow) parts.push(nums.outfit + '枚目：服装画像');
      if (bgUsedNow) parts.push(nums.bg + '枚目：背景画像');
      if (assetUsedNow) parts.push(nums.asset + '枚目：追加画像素材');
      $('attachGuide').textContent = 'AIチャットへの添付順 → ' + parts.join(' → ');
    }
    window.__pbSyncComposite = syncCompositeUI;
    function syncFreeUI() {
      var on = $('compositeMode') && $('compositeMode').checked;
      var nums = (on && $('outfitRole')) ? compositeNumbers() : {};
      ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','backgrounds'].forEach(function (cat) {
        var selEl = $(cat), freeEl = $('free_' + cat);
        if (!selEl) return;
        var dis = !!(freeEl && freeEl.value.trim());
        if (cat === 'outfits' && on && nums.outfit) dis = true;
        if (cat === 'backgrounds' && on && nums.bg) dis = true;
        selEl.disabled = dis;
      });
      var distEl = $('distances'), bokehEl = $('bokeh');
      if (distEl && bokehEl) {
        var wideNow = !($('free_distances') && $('free_distances').value.trim()) &&
          (distEl.value === 'dist_wide' || distEl.value === 'dist_long');
        bokehEl.disabled = wideNow;
        if (bokehEl.parentElement) bokehEl.parentElement.style.opacity = wideNow ? '.45' : '';
      }
    }
    window.__pbSyncFree = syncFreeUI;
    ['compositeMode','charPosition','outfitRole','bgRole','bgStyle','assetALayout','textPosition'].forEach(function (id) {
      $(id).addEventListener('change', function () { manualEdit = false; syncCompositeUI(); refresh(); });
    });
    ['assetNote','textB','bgNote','outfitNote'].forEach(function (id) {
      $(id).addEventListener('input', function () { manualEdit = false; syncCompositeUI(); refresh(); });
    });
    $('useReference').addEventListener('change', function () {
      if (!$('useReference').checked && $('compositeMode').checked) { $('compositeMode').checked = false; }
      syncCompositeUI();
    });
    document.querySelectorAll('input[name="ai"]').forEach(function (r) { r.addEventListener('change', syncCompositeUI); });
    syncCompositeUI();

    var checkBtn = $('checkBtn');
    if (checkBtn) checkBtn.addEventListener('click', function () {
      var box = $('checkResults'); if (!box || !DATA) return;
      var issues = checkPrompt(DATA, currentState());
      box.innerHTML = '';
      if (!issues.length) {
        var ok = document.createElement('p'); ok.className = 'note';
        ok.textContent = '✅ 競合や無効な指示は見つかりませんでした。';
        box.appendChild(ok); return;
      }
      issues.forEach(function (issue) {
        var row = document.createElement('div'); row.className = 'check-row';
        var txt = document.createElement('span');
        txt.textContent = (issue.level === '注意' ? '⚠️ ' : '💡 ') + issue.msg;
        row.appendChild(txt);
        if (issue.fix) {
          var btn = document.createElement('button'); btn.type = 'button';
          btn.textContent = issue.fix.label;
          btn.addEventListener('click', function () {
            var el = $(issue.fix.id); if (!el) return;
            if (issue.fix.type === 'uncheck') el.checked = false;
            else if (issue.fix.type === 'clear') el.value = '';
            else el.value = issue.fix.value;
            manualEdit = false;
            if (window.__pbSyncComposite) window.__pbSyncComposite();
            refresh(); checkBtn.click();
          });
          row.appendChild(btn);
        }
        box.appendChild(row);
      });
    });

    var d = data.defaults || {};
    function setVal(id, val) { var el = $(id); if (el && val) el.value = val; }
    function setChk(id, val) { var el = $(id); if (el && typeof val === 'boolean') el.checked = val; }
    setVal('character', d.character);
    ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','aspectRatios','backgrounds'].forEach(function (cat) { setVal(cat, d[cat]); });
    setChk('useReference', d.useReference); setChk('bokeh', d.bokeh); setChk('noText', d.noText); setChk('noSnow', d.noSnow);
    if (d.ai) { var r = document.querySelector('input[name="ai"][value="' + d.ai + '"]'); if (r) r.checked = true; }
    var ch0 = cs ? findItem(data.characters, cs.value) : defChar; if (ch0 && ch0.note) $('charNote').textContent = ch0.note;

    ['useReference','bokeh','noText','noSnow','compactMode'].forEach(function (id) { $(id).addEventListener('change', function () { manualEdit = false; refresh(); }); });
    $('cornerIconToggle').addEventListener('change', function () {
      $('cornerIcon').hidden = !$('cornerIconToggle').checked;
    });
    document.querySelectorAll('input[name="ai"]').forEach(function (r) { r.addEventListener('change', function () { manualEdit = false; refresh(); }); });
    $('theme').addEventListener('input', function () { manualEdit = false; refresh(); });
    $('preview').addEventListener('input', function () { manualEdit = true; updateCharCount(); });

    $('copyBtn').addEventListener('click', function () {
      var text = $('preview').value;
      function done() { toast('コピーしました'); if (window.__pbRecordHistory) window.__pbRecordHistory(text); }
      function fallback() {
        $('preview').select();
        try { document.execCommand('copy'); done(); } catch (e) { toast('コピーできませんでした。長押しで選択してください'); }
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else fallback();
    });

    $('resetBtn').addEventListener('click', function () {
      manualEdit = false;
      init2(d); refresh(); toast('リセットしました');
    });
    function init2(def) {
      setVal('character', def.character);
      ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','aspectRatios','backgrounds'].forEach(function (cat) { setVal(cat, def[cat]); });
      setChk('useReference', def.useReference); setChk('bokeh', def.bokeh); setChk('noText', def.noText); setChk('noSnow', def.noSnow);
      $('theme').value = def.theme || '';
      $('customAdd').value = ''; $('intensity').value = 'normal';
      $('compositeMode').checked = false;
      document.querySelectorAll('input[name="direction"]').forEach(function (el) { el.checked = false; });
      var cm2 = $('compactMode'); if (cm2) cm2.checked = false;
      ['charPosition','outfitRole','bgRole','bgStyle','assetALayout','textPosition'].forEach(function (id) { var el = $(id); if (el && el.options.length) el.selectedIndex = 0; });
      $('assetNote').value = ''; $('textB').value = ''; $('bgNote').value = ''; $('outfitNote').value = '';
      ['expressions','poses','gestures','outfits','azimuths','elevations','positions','distances','backgrounds'].forEach(function (cat) { var el = $('free_' + cat); if (el) el.value = ''; });
      if (window.__pbSyncFree) window.__pbSyncFree();
      var bgSel2 = $('backgrounds'); if (bgSel2) bgSel2.disabled = false;
      if (window.__pbSyncComposite) window.__pbSyncComposite();
      $('cornerIconToggle').checked = false; $('cornerIcon').hidden = true;
      if (def.ai) { var r = document.querySelector('input[name="ai"][value="' + def.ai + '"]'); if (r) r.checked = true; }
    }

    refresh();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }
  }

  fetch('./prompts.json', { cache: 'no-cache' })
    .then(function (r) { if (!r.ok) throw new Error('prompts.json ' + r.status); return r.json(); })
    .then(init)
    .catch(function (e) {
      $('charNote').textContent = 'prompts.json を読み込めませんでした。HTTPサーバー（GitHub Pages等）経由で開いてください。';
      console.error(e);
    });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { buildPrompt: buildPrompt, checkPrompt: checkPrompt, pickText: pickText, findItem: findItem };
}
