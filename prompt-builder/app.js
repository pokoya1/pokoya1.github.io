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
  var outfitChanged = outfit && outfit.id !== 'outfit_ref';

  /* [Character] */
  var charLines = [];
  if (state.useReference) {
    var anchors = data.referenceAnchors || {};
    charLines.push(ai === 'muse' && anchors.muse ? anchors.muse : (anchors.common || ''));
    if (outfitChanged) {
      charLines.push(anchors.outfitChange || 'Change only the outfit to the specified clothes below.');
      if (ai === 'gpt' && anchors.gptOutfitChange) charLines.push(anchors.gptOutfitChange);
    }
  } else if (character) {
    charLines.push(pickText(character, ai));
  }

  /* [Scene & Composition] : 距離→角度→表情→ポーズ→仕草→服装→背景→ぼかし→アスペクト比 */
  var scene = [];
  ['distances', 'angles', 'poses', 'gestures'].forEach(function (cat) {
    var t = pickText(sel(cat), ai);
    if (t) scene.push(t);
  });
  var expText = pickText(sel('expressions'), ai);
  if (expText) {
    var inten = findItem(data.intensity, state.intensity) || { prefix: '' };
    scene.splice(2, 0, (inten.prefix || '') + expText);
  }
  if (outfit) {
    if (!(state.useReference && !outfitChanged)) {
      var ot = pickText(outfit, ai);
      if (ot && !( !state.useReference && outfit.id === 'outfit_ref')) scene.push(ot);
      if (!state.useReference && outfit.id === 'outfit_ref') { /* 参照なしでは衣装指定なし */ }
    }
  }
  var bg = pickText(sel('backgrounds'), ai);
  if (bg) scene.push(bg);
  if (state.bokeh) {
    var bk = pickText((data.options || {}).bokeh, ai);
    if (bk) scene.push(bk);
  }
  var ar = pickText(sel('aspectRatios'), ai);
  if (ar) scene.push(ar);
  var customAdd = (state.customAdd || '').trim();
  if (customAdd) scene.push(customAdd);

  var out = [];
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
  if (state.noText) { var nt = pickText((data.options || {}).noText, ai); if (nt) constraints.push(nt); }
  if (state.noSnow) { var ns = pickText((data.options || {}).noSnow, ai); if (ns) constraints.push(ns); }
  if (constraints.length) {
    out.push('');
    out.push('[Constraints]');
    out.push(constraints.join(', '));
  }
  return out.join('\n');
}

/* ===== ブラウザ側 ===== */
if (typeof document !== 'undefined') {
  var DATA = null;
  var manualEdit = false;

  function $(id) { return document.getElementById(id); }

  function currentState() {
    function v(id) { var el = $(id); return el ? el.value : ''; }
    function c(id) { var el = $(id); return el ? el.checked : false; }
    return {
      ai: (document.querySelector('input[name="ai"]:checked') || {}).value || 'gemini',
      profile: v('profile'),
      character: v('character'),
      useReference: c('useReference'),
      intensity: v('intensity'),
      customAdd: v('customAdd'),
      expressions: v('expressions'), poses: v('poses'), gestures: v('gestures'), outfits: v('outfits'),
      angles: v('angles'), distances: v('distances'), aspectRatios: v('aspectRatios'), backgrounds: v('backgrounds'),
      bokeh: c('bokeh'), noText: c('noText'), noSnow: c('noSnow'),
      theme: v('theme')
    };
  }

  function refresh() {
    if (!DATA || manualEdit) return;
    $('preview').value = buildPrompt(DATA, currentState());
  }

  function addSelect(cat, labelText) {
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
    select.addEventListener('change', function () { manualEdit = false; refresh(); });
    wrap.appendChild(span); wrap.appendChild(select);
    $('selects').appendChild(wrap);
  }

  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  function init(data) {
    DATA = data;
    var cs = $('character');
    data.characters.forEach(function (ch) {
      var o = document.createElement('option'); o.value = ch.id; o.textContent = ch.label; cs.appendChild(o);
    });
    if (data.characters[0] && data.characters[0].note) $('charNote').textContent = data.characters[0].note;
    cs.addEventListener('change', function () {
      var ch = findItem(data.characters, cs.value);
      $('charNote').textContent = ch && ch.note ? ch.note : '';
      manualEdit = false; refresh();
    });

    Object.keys(data.categories).forEach(function (cat) { addSelect(cat, data.categories[cat].label || cat); });

    var profSel = $('profile');
    (data.profiles || []).forEach(function (p) {
      var o = document.createElement('option'); o.value = p.id; o.textContent = p.label; profSel.appendChild(o);
    });
    profSel.addEventListener('change', function () {
      var p = findItem(data.profiles, profSel.value);
      if (p) { setValLater('character', p.character); $('useReference').checked = !!p.useReference; var ch = findItem(data.characters, p.character); if (ch && ch.note) $('charNote').textContent = ch.note; }
      manualEdit = false; refresh();
    });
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
      ['expressions','poses','gestures','outfits','angles','distances','aspectRatios','backgrounds'].forEach(function (cat) { setValLater(cat, s[cat]); });
      setValLater('intensity', s.intensity);
      $('useReference').checked = !!s.useReference; $('bokeh').checked = !!s.bokeh; $('noText').checked = !!s.noText; $('noSnow').checked = !!s.noSnow;
      $('theme').value = s.theme || ''; $('customAdd').value = s.customAdd || '';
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

    var d = data.defaults || {};
    function setVal(id, val) { var el = $(id); if (el && val) el.value = val; }
    function setChk(id, val) { var el = $(id); if (el && typeof val === 'boolean') el.checked = val; }
    setVal('character', d.character);
    ['expressions','poses','gestures','outfits','angles','distances','aspectRatios','backgrounds'].forEach(function (cat) { setVal(cat, d[cat]); });
    setChk('useReference', d.useReference); setChk('bokeh', d.bokeh); setChk('noText', d.noText); setChk('noSnow', d.noSnow);
    if (d.ai) { var r = document.querySelector('input[name="ai"][value="' + d.ai + '"]'); if (r) r.checked = true; }
    var ch0 = findItem(data.characters, cs.value); if (ch0 && ch0.note) $('charNote').textContent = ch0.note;

    ['useReference','bokeh','noText','noSnow'].forEach(function (id) { $(id).addEventListener('change', function () { manualEdit = false; refresh(); }); });
    $('cornerIconToggle').addEventListener('change', function () {
      $('cornerIcon').hidden = !$('cornerIconToggle').checked;
    });
    document.querySelectorAll('input[name="ai"]').forEach(function (r) { r.addEventListener('change', function () { manualEdit = false; refresh(); }); });
    $('theme').addEventListener('input', function () { manualEdit = false; refresh(); });
    $('preview').addEventListener('input', function () { manualEdit = true; });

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
      ['expressions','poses','gestures','outfits','angles','distances','aspectRatios','backgrounds'].forEach(function (cat) { setVal(cat, def[cat]); });
      setChk('useReference', def.useReference); setChk('bokeh', def.bokeh); setChk('noText', def.noText); setChk('noSnow', def.noSnow);
      $('theme').value = def.theme || '';
      $('customAdd').value = ''; $('intensity').value = 'normal';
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
  module.exports = { buildPrompt: buildPrompt, pickText: pickText, findItem: findItem };
}
