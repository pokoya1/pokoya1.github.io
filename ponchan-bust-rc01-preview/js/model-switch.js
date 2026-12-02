"use strict";
/* Muse DEV adapter: model switcher — BUST (existing) <-> RC01 (new model).
   RC01 runs in an iframe so its top-level engine script can never collide with
   the BUST page globals. Lifecycle: the iframe is created on activation and
   REMOVED from the DOM on deactivation, which destroys its document and stops
   all of its requestAnimationFrame loops and timers (no double schedulers).
   The shared recorder (js/record.js) reads the active canvas through
   window.pawnActiveCanvas / window.pawnActiveReady below. */
(function () {
  const $ = id => document.getElementById(id);
  const bustEls = () => [$('status'), $('stage'), $('enableMixer'), $('disableMixer'),
    $('integratedPanel'), $('legacyControls'), $('controls'), $('fixesBox'), $('stats')].filter(Boolean);
  let mode = 'bust';
  let frame = null;
  const savedHidden = new Map();

  function rc01Canvas() {
    if (!frame || !frame.contentDocument) return null;
    return frame.contentDocument.querySelector('#c');
  }
  window.pawnActiveCanvas = function () {
    if (mode === 'rc01') return rc01Canvas() || $('stage');
    return $('stage');
  };
  window.pawnActiveReady = function (avatar) {
    if (mode === 'rc01') {
      const d = frame && frame.contentDocument;
      const s = d && d.querySelector('#status');
      return !!s && s.textContent !== '読み込み中' && !s.textContent.startsWith('読み込みエラー');
    }
    return !!(avatar && avatar.ready && avatar.manifest.layers.every((l, i) => l.runtimeExcluded || !!avatar.images[i]));
  };

  function fitFrame() {
    if (!frame || !frame.contentDocument) return;
    const h = frame.contentDocument.documentElement.scrollHeight;
    if (h > 0) frame.style.height = h + 'px';
  }
  window.addEventListener('resize', fitFrame);

  function setPressed() {
    const on = '#375a79', off = '#fff';
    $('modelBust').setAttribute('aria-pressed', String(mode === 'bust'));
    $('modelRc01').setAttribute('aria-pressed', String(mode === 'rc01'));
    $('modelBust').style.background = mode === 'bust' ? on : off;
    $('modelBust').style.color = mode === 'bust' ? '#fff' : '#222';
    $('modelRc01').style.background = mode === 'rc01' ? on : off;
    $('modelRc01').style.color = mode === 'rc01' ? '#fff' : '#222';
  }
  function recordingGuard() {
    if (window.pawnRecorder && window.pawnRecorder.isRecording()) {
      $('modelNote').textContent = '録画中はモデルを切り替えられません。録画を終了してから切り替えてください。';
      return true;
    }
    return false;
  }

  function toRc01() {
    if (window.pawnDevModes) window.pawnDevModes.stopAll();
    if (mode === 'rc01' || recordingGuard()) return;
    mode = 'rc01';
    const stopBtn = $('stop'); if (stopBtn) stopBtn.click();
    const iStop = $('iStop'); if (iStop) iStop.click();
    bustEls().forEach(e => { savedHidden.set(e, e.hidden); e.hidden = true; });
    $('rc01Wrap').hidden = false;
    frame = document.createElement('iframe');
    frame.src = 'rc01/index.html';
    frame.title = 'ポーンちゃん新モデル RC01';
    frame.style.cssText = 'width:100%;max-width:600px;display:block;margin:0 auto;border:0';
    frame.addEventListener('load', () => { fitFrame(); setTimeout(fitFrame, 600); });
    $('rc01Slot').appendChild(frame);
    $('modelNote').textContent = '新モデル RC01 を表示中。操作はモデル直下の専用パネルで。従来モデルへ戻すと RC01 は停止・破棄され、次回表示は中立状態から始まります。';
    setPressed();
  }

  function toBust() {
    if (window.pawnDevModes) window.pawnDevModes.stopAll();
    if (mode === 'bust' || recordingGuard()) return;
    mode = 'bust';
    if (frame) { frame.remove(); frame = null; }
    $('rc01Wrap').hidden = true;
    bustEls().forEach(e => { e.hidden = savedHidden.has(e) ? savedHidden.get(e) : false; });
    $('modelNote').textContent = '従来モデルを表示中（停止状態で復帰します。「自然待機」等で再開してください）。衣装・身振り・新旧エンジン切替は従来モデル用です。';
    setPressed();
  }

  $('modelBust').addEventListener('click', toBust);
  $('modelRc01').addEventListener('click', toRc01);
  window.pawnModelMode = () => mode;
})();
