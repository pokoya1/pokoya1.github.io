"use strict";
/* Muse DEV modes for the RC01 model (host-side only; RC01 code is untouched).
   1) Bust-shot mode: mirrors the top region (1024x600) of the RC01 canvas onto a
      host canvas. The iframe is parked off-screen (NOT display:none) so the
      model's own RAF loops keep running and the mirror stays live.
   2) Random performance mode: drives the RC01 panel buttons at random
      intervals (expressions, gaze, brows, mouth, eye states, head tilt, nod,
      blink, short talk bursts). All state stays inside the RC01 document.
   Both modes stop cleanly via window.pawnDevModes.stopAll(), which the model
   switcher calls whenever the model changes. */
(function () {
  const $ = id => document.getElementById(id);
  const wrap = $('rc01Wrap');
  if (!wrap) return;

  const panel = document.createElement('div');
  panel.id = 'devModes';
  panel.style.cssText = 'max-width:440px;margin:8px auto;padding:10px 12px;border:1px solid #b56d2d;border-radius:8px;background:#fdf6ec';
  panel.innerHTML =
    '<div style="font-weight:600;margin-bottom:6px">新モデル用モード</div>' +
    '<button id="bustModeBtn" aria-pressed="false" style="font:inherit;padding:9px 12px;margin:2px;border-radius:8px;border:1px solid #b56d2d;background:#fff;color:#222">バストショット限定 OFF</button>' +
    '<button id="randomModeBtn" aria-pressed="false" style="font:inherit;padding:9px 12px;margin:2px;border-radius:8px;border:1px solid #b56d2d;background:#fff;color:#222">ランダム演出 OFF</button>' +
    '<div id="devModeStatus" style="font-size:13px;margin-top:6px;color:#333">バストショット限定は上半身だけを表示します。ランダム演出は表情・視線・頭の動きなどをランダムな間隔で自動実行します。</div>';
  wrap.insertBefore(panel, wrap.firstChild);

  const bustBox = document.createElement('div');
  bustBox.id = 'bustBox';
  bustBox.hidden = true;
  bustBox.style.cssText = 'max-width:600px;margin:0 auto';
  bustBox.innerHTML = '<canvas id="bustView" width="1024" height="600" style="display:block;width:100%;height:auto;background:#fffaf4;border-radius:12px"></canvas>' +
    '<div id="bustControls" style="max-width:440px;margin:8px auto;padding:8px;border:1px solid #cdbbac;border-radius:8px;background:#fff;font-size:14px">' +
    '<div>表情 <button data-fwd=\'button[data-expr="neutral"]\'>通常</button><button data-fwd=\'button[data-expr="happy"]\'>笑顔</button><button data-fwd=\'button[data-expr="surprise"]\'>驚き</button><button data-fwd=\'button[data-expr="concern"]\'>困惑</button><button data-fwd=\'button[data-expr="focus"]\'>集中</button></div>' +
    '<div>視線 <button data-fwd=\'button[data-gaze="left"]\'>←</button><button data-fwd=\'button[data-gaze="up"]\'>↑</button><button data-fwd=\'button[data-gaze="center"]\'>正面</button><button data-fwd=\'button[data-gaze="down"]\'>↓</button><button data-fwd=\'button[data-gaze="right"]\'>→</button></div>' +
    '<div>目 <button data-fwd=\'button[data-state="open"]\'>通常</button><button data-fwd=\'button[data-state="half"]\'>半閉</button><button data-fwd=\'button[data-state="closed"]\'>閉眼</button><button data-fwd=\'button[data-state="smile"]\'>笑い目</button><button data-fwd=\'#blink\'>瞬き</button></div>' +
    '<div>口 <button data-fwd=\'button[data-mouth="rest"]\'>閉口</button><button data-fwd=\'button[data-mouth="small"]\'>小開</button><button data-fwd=\'button[data-mouth="wide"]\'>大開</button></div>' +
    '<div><button data-fwd=\'#resetAll\'>全動作リセット</button><button data-fwd=\'#breathToggle\'>呼吸 ON/OFF</button><button data-fwd=\'#idleToggle\'>待機 ON/OFF</button></div>' +
    '</div>';
  bustBox.addEventListener('click', e => {
    const b = e.target.closest('[data-fwd]');
    if (!b) return;
    const d = rc01Doc(); const el = d && d.querySelector(b.getAttribute('data-fwd'));
    if (el) el.click();
  });
  wrap.insertBefore(bustBox, $('rc01Slot'));

  const frameEl = () => document.querySelector('#rc01Slot iframe');
  const rc01Doc = () => { const f = frameEl(); return f && f.contentDocument; };
  const rc01Canvas = () => { const d = rc01Doc(); return d && d.querySelector('#c'); };

  /* ---------- bust-shot mode ---------- */
  let bustOn = false, bustRaf = 0, savedFrameStyle = null;
  function bustTick() {
    if (!bustOn) return;
    const src = rc01Canvas(), view = $('bustView');
    if (src && view) view.getContext('2d').drawImage(src, 0, 0, 1024, 600, 0, 0, 1024, 600);
    bustRaf = requestAnimationFrame(bustTick);
  }
  function setBust(on) {
    bustOn = on;
    const btn = $('bustModeBtn');
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'バストショット限定 ON' : 'バストショット限定 OFF';
    btn.style.background = on ? '#b56d2d' : '#fff';
    btn.style.color = on ? '#fff' : '#222';
    bustBox.hidden = !on;
    const f = frameEl();
    if (on) {
      if (f) { savedFrameStyle = f.style.cssText; f.style.cssText += ';position:absolute;left:-10000px;top:0'; }
      bustRaf = requestAnimationFrame(bustTick);
    } else {
      cancelAnimationFrame(bustRaf); bustRaf = 0;
      if (f && savedFrameStyle !== null) { f.style.cssText = savedFrameStyle; savedFrameStyle = null; }
    }
    $('devModeStatus').textContent = on
      ? 'バストショット限定：上半身（1024×600 相当）だけを表示中。主要な操作はバスト表示直下のボタンから行えます（眉・頭の詳細操作は本パネルを OFF にすると出てきます）。録画は全身のままです。'
      : 'バストショット限定を解除しました。';
  }

  /* ---------- random performance mode ---------- */
  let randomOn = false, randomTimer = 0, talkUntil = 0;
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  function clickInFrame(sel) { const d = rc01Doc(); const el = d && d.querySelector(sel); if (el) el.click(); return !!el; }
  function randomStep() {
    if (!randomOn) return;
    const d = rc01Doc();
    if (d) {
      const now = Date.now();
      if (talkUntil && now > talkUntil) { clickInFrame('#talk'); talkUntil = 0; }
      const roll = Math.random();
      if (roll < 0.26) clickInFrame('button[data-expr="' + pick(['neutral', 'happy', 'surprise', 'concern', 'focus']) + '"]');
      else if (roll < 0.44) clickInFrame('button[data-gaze="' + pick(['left', 'up', 'center', 'down', 'right', 'center']) + '"]');
      else if (roll < 0.58) clickInFrame('button[data-brow="' + pick(['neutral', 'raised', 'concern', 'focus', 'asym']) + '"]');
      else if (roll < 0.70) clickInFrame('button[data-mouth="' + pick(['rest', 'small', 'wide', 'small']) + '"]');
      else if (roll < 0.78) clickInFrame('button[data-state="' + pick(['open', 'open', 'half', 'smile']) + '"]');
      else if (roll < 0.86) clickInFrame(pick(['#tiltLeft', '#tiltRight', '#headReset']));
      else if (roll < 0.92) clickInFrame('#nod');
      else if (roll < 0.97) clickInFrame('#blink');
      else if (!talkUntil) { if (clickInFrame('#talk')) talkUntil = now + 2200 + Math.random() * 2500; }
      const st = d.querySelector('#status');
      if (st) $('devModeStatus').textContent = 'ランダム演出中： ' + st.textContent;
    }
    randomTimer = setTimeout(randomStep, 1800 + Math.random() * 3200);
  }
  function setRandom(on) {
    randomOn = on;
    const btn = $('randomModeBtn');
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = on ? 'ランダム演出 ON' : 'ランダム演出 OFF';
    btn.style.background = on ? '#b56d2d' : '#fff';
    btn.style.color = on ? '#fff' : '#222';
    clearTimeout(randomTimer);
    if (on) { randomTimer = setTimeout(randomStep, 600); $('devModeStatus').textContent = 'ランダム演出を開始しました（約2〜5秒間隔）。'; }
    else {
      if (talkUntil) { clickInFrame('#talk'); talkUntil = 0; }
      $('devModeStatus').textContent = 'ランダム演出を停止しました。現在の表情・姿勢はそのままです（戻す場合は全動作リセット）。';
    }
  }

  $('bustModeBtn').addEventListener('click', () => setBust(!bustOn));
  $('randomModeBtn').addEventListener('click', () => setRandom(!randomOn));

  window.pawnDevModes = {
    stopAll() {
      if (randomOn) setRandom(false);
      if (bustOn) setBust(false);
    },
    state: () => ({ bust: bustOn, random: randomOn })
  };
})();
