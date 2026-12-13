/**
 * l2d-warp-pwa 検証ハーネス追加モジュール（2026-12-13、Pawn指示）
 * 1) ランダム試走: プリセットとパラメータをランダムに切り替えて動き続ける
 * 2) 録画: canvas を合成して captureStream + MediaRecorder（MP4優先、最大40秒）
 *
 * コア（src/engine 等）には触れず、既存UI（プリセットボタン／スライダー）を
 * 操作することで HUD・表示状態と同期させる。
 */
(function () {
  'use strict';

  const PRESETS = [
    { id: 'idle', weight: 3 },
    { id: 'nod', weight: 2 },
    { id: 'talk', weight: 2 },
    { id: 'gentle', weight: 3 },
  ];
  const MAX_RECORD_SEC = 40;

  let randomOn = false;
  let randomTimer = null;
  let blinkTimer = null;
  let currentPreset = 'idle';

  let recorder = null;
  let recordChunks = [];
  let recordStream = null;
  let recordRaf = null;
  let recordStopTimer = null;
  let recordStartedAt = 0;
  let recordTickTimer = null;

  const rand = (min, max) => min + Math.random() * (max - min);

  function pickPreset() {
    const pool = PRESETS.filter((p) => p.id !== currentPreset);
    const total = pool.reduce((s, p) => s + p.weight, 0);
    let r = Math.random() * total;
    for (const p of pool) {
      r -= p.weight;
      if (r <= 0) return p.id;
    }
    return pool[pool.length - 1].id;
  }

  function setSlider(index, value) {
    const inputs = document.querySelectorAll('#sliders input[type="range"]');
    const input = inputs[index];
    if (!input) return;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  // スライダー順: breath, head, sway, blink, mouth, speed（PARAM_RANGES順）

  function randomStep(statusEl) {
    if (!randomOn) return;
    currentPreset = pickPreset();
    const btn = document.querySelector(
      `#preset-buttons button[data-preset="${currentPreset}"]`
    );
    if (btn) btn.click();

    setSlider(0, rand(0.35, 0.85)); // 呼吸
    setSlider(1, rand(0.35, 0.9)); // 首・頭
    setSlider(2, rand(0.35, 0.95)); // 揺れ
    setSlider(3, rand(0.3, 0.8)); // まばたき頻度
    setSlider(4, currentPreset === 'talk' ? rand(0.4, 0.9) : 0); // 口パク
    setSlider(5, rand(0.85, 1.2)); // 速度

    if (statusEl) statusEl.textContent = `ランダム試走中: ${currentPreset}`;
    randomTimer = setTimeout(() => randomStep(statusEl), rand(2800, 5500));
  }

  function scheduleBlink() {
    if (!randomOn) return;
    blinkTimer = setTimeout(() => {
      const b = document.getElementById('btn-blink');
      if (b && Math.random() < 0.6) b.click();
      scheduleBlink();
    }, rand(1800, 4200));
  }

  function startRandom(statusEl, toggleBtn) {
    if (randomOn) return;
    randomOn = true;
    toggleBtn.textContent = '🎲 ランダム試走 ON（停止）';
    toggleBtn.classList.add('active');
    randomStep(statusEl);
    scheduleBlink();
  }

  function stopRandom(statusEl, toggleBtn) {
    randomOn = false;
    clearTimeout(randomTimer);
    clearTimeout(blinkTimer);
    toggleBtn.textContent = '🎲 ランダム試走 OFF（開始）';
    toggleBtn.classList.remove('active');
    if (statusEl) statusEl.textContent = 'ランダム試走: 停止中';
  }

  // ---- 録画 ----
  function pickMimeType() {
    const candidates = [
      'video/mp4;codecs="avc1.42E01E"',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    for (const c of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(c)) return c;
    }
    return '';
  }

  function startRecording(statusEl, btn, linkWrap) {
    const src = document.querySelector('#canvas-container canvas');
    if (!src) {
      statusEl.textContent = '録画: canvas が見つかりません';
      return;
    }
    if (!window.MediaRecorder || !src.captureStream) {
      statusEl.textContent = '録画: このブラウザは MediaRecorder 非対応です';
      return;
    }
    // 透過canvasを暗背景に合成して録る（ピン/HUDはDOMなので映らない）
    const scale = Math.min(1, 1280 / Math.max(src.width, 1));
    const comp = document.createElement('canvas');
    comp.width = Math.max(2, Math.round(src.width * scale));
    comp.height = Math.max(2, Math.round(src.height * scale));
    const ctx = comp.getContext('2d');
    const draw = () => {
      ctx.fillStyle = '#0b1120';
      ctx.fillRect(0, 0, comp.width, comp.height);
      ctx.drawImage(src, 0, 0, comp.width, comp.height);
      recordRaf = requestAnimationFrame(draw);
    };
    draw();

    recordStream = comp.captureStream(30);
    const mimeType = pickMimeType();
    recorder = new MediaRecorder(
      recordStream,
      mimeType ? { mimeType, videoBitsPerSecond: 6_000_000 } : undefined
    );
    recordChunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size) recordChunks.push(e.data);
    };
    recorder.onstop = () => {
      cancelAnimationFrame(recordRaf);
      clearTimeout(recordStopTimer);
      clearInterval(recordTickTimer);
      const type = recorder.mimeType || mimeType || 'video/webm';
      const ext = type.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(recordChunks, { type });
      const url = URL.createObjectURL(blob);
      const stamp = new Date()
        .toISOString()
        .replace(/[-:T]/g, '')
        .slice(0, 14);
      linkWrap.innerHTML = '';
      const a = document.createElement('a');
      a.href = url;
      a.download = `l2d-warp_${stamp}.${ext}`;
      a.textContent = `⬇ 録画を保存（${ext.toUpperCase()} ${(blob.size / 1024 / 1024).toFixed(2)}MB）`;
      a.style.cssText = 'color:var(--accent);font-size:12px;';
      linkWrap.appendChild(a);
      statusEl.textContent = `録画完了: ${ext.toUpperCase()} ${(blob.size / 1024 / 1024).toFixed(2)}MB`;
      btn.textContent = '● 録画開始';
      btn.classList.remove('active');
      recorder = null;
    };
    recorder.start(250);
    recordStartedAt = Date.now();
    btn.textContent = '■ 録画停止';
    btn.classList.add('active');
    const tick = () => {
      const sec = ((Date.now() - recordStartedAt) / 1000).toFixed(1);
      statusEl.textContent = `録画中… ${sec}秒 / 最大${MAX_RECORD_SEC}秒`;
    };
    tick();
    recordTickTimer = setInterval(tick, 200);
    recordStopTimer = setTimeout(() => stopRecording(), MAX_RECORD_SEC * 1000);
  }

  function stopRecording() {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  // ---- UI注入 ----
  function inject() {
    const panel = document.querySelector('.panel');
    if (!panel || document.getElementById('addon-random-record')) return;

    const wrap = document.createElement('div');
    wrap.id = 'addon-random-record';
    wrap.innerHTML = `
      <h2>ランダム試走・録画（追加モジュール）</h2>
      <div class="btn-row">
        <button id="btn-random-toggle">🎲 ランダム試走 OFF（開始）</button>
        <button id="btn-record-toggle">● 録画開始</button>
      </div>
      <div id="addon-status" style="font-size:11px;color:var(--muted);margin:4px 0;">ランダム試走: 起動待ち…</div>
      <div id="record-link"></div>`;
    panel.appendChild(wrap);

    const statusEl = wrap.querySelector('#addon-status');
    const toggleBtn = wrap.querySelector('#btn-random-toggle');
    const recordBtn = wrap.querySelector('#btn-record-toggle');
    const linkWrap = wrap.querySelector('#record-link');

    toggleBtn.addEventListener('click', () => {
      if (randomOn) stopRandom(statusEl, toggleBtn);
      else startRandom(statusEl, toggleBtn);
    });
    recordBtn.addEventListener('click', () => {
      if (recorder) stopRecording();
      else startRecording(statusEl, recordBtn, linkWrap);
    });

    // セルフテスト完了後にランダム試走を自動開始（テスト中の干渉回避）
    const wait = setInterval(() => {
      if (window.__PHASE2C_TEST_RESULT__) {
        clearInterval(wait);
        startRandom(statusEl, toggleBtn);
      }
    }, 300);
    setTimeout(() => clearInterval(wait), 30000);

    // セルフテスト再実行時は一時停止し、終わったら再開
    const testBtn = document.getElementById('btn-run-tests');
    if (testBtn) {
      testBtn.addEventListener('click', () => {
        if (!randomOn) return;
        const wasOn = true;
        stopRandom(statusEl, toggleBtn);
        const prev = window.__PHASE2C_TEST_RESULT__;
        const iv = setInterval(() => {
          if (window.__PHASE2C_TEST_RESULT__ !== prev) {
            clearInterval(iv);
            if (wasOn) startRandom(statusEl, toggleBtn);
          }
        }, 300);
        setTimeout(() => clearInterval(iv), 30000);
      });
    }

    window.__RANDOM_RECORD_ADDON__ = {
      get randomOn() { return randomOn; },
      get recording() { return !!recorder; },
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();
