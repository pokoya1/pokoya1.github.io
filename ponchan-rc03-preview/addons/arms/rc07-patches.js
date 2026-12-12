"use strict";
/*
 * addons/arms/rc07-patches.js — RC07 既知課題の修正ヘルパー＆長時間試験ガード
 * 1) drawEyeExpressionSafe : 笑顔＋瞬きの中間フレームで目が淡くなる現象の解消
 * 2) combineTorsoLean      : 頭由来leanと腕由来armLeanの合算をleanMax(3.8°)へソフトクランプ
 * 3) TimelineSyncGuard     : 「戻る」/正面復帰時のシーク欄と内部時刻・手動ロックの不整合防止
 * 4) PerfGuard             : 角度・座標DOM更新の変化時限定化＋P04長時間試験メトリクス収集
 */
(function (global) {
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function drawEyeExpressionSafe(ctx, opts) {
    const {
      drawOpenEye,
      drawClosedEye,
      drawSmileEye,
      blink = 0,
      smile = 0,
    } = opts;

    const b = clamp(blink, 0, 1);
    const s = clamp(smile, 0, 1);

    if (s >= 0.85) {
      ctx.save();
      ctx.globalAlpha = 1;
      drawSmileEye();
      ctx.restore();
      return;
    }

    if (s > 0.05) {
      const merged = clamp(Math.max(s, b), 0, 1);
      ctx.save();
      ctx.globalAlpha = 1;
      if (merged < 0.5) {
        drawOpenEye();
        ctx.globalAlpha = merged * 2;
        drawSmileEye();
      } else {
        drawSmileEye();
      }
      ctx.restore();
      return;
    }

    ctx.save();
    if (b >= 0.92) {
      ctx.globalAlpha = 1;
      drawClosedEye();
    } else if (b <= 0.05) {
      ctx.globalAlpha = 1;
      drawOpenEye();
    } else {
      ctx.globalAlpha = 1;
      drawOpenEye();
      ctx.globalAlpha = clamp((b - 0.55) / 0.37, 0, 1);
      if (ctx.globalAlpha > 0.01) drawClosedEye();
    }
    ctx.restore();
  }

  function combineTorsoLean(headLeanDeg, armLeanDeg, leanMaxDeg = 3.8) {
    const raw = (Number(headLeanDeg) || 0) + (Number(armLeanDeg) || 0);
    if (Math.abs(raw) <= leanMaxDeg * 0.7) return raw;
    return leanMaxDeg * Math.tanh(raw / leanMaxDeg);
  }

  class TimelineSyncGuard {
    constructor({ seekInput, timeOutput, onApplyTime, onResetLocks }) {
      this.seekInput = seekInput || null;
      this.timeOutput = timeOutput || null;
      this.onApplyTime = onApplyTime;
      this.onResetLocks = onResetLocks;
      this.t = 0;
      this._lastText = "";
    }

    setTime(seconds, { clearLocks = false, renderNow = true } = {}) {
      const nextT = Math.max(0, Number(seconds) || 0);
      this.t = nextT;
      if (clearLocks && this.onResetLocks) this.onResetLocks();
      if (this.seekInput) this.seekInput.value = String(nextT);
      this._writeTimeLabel(nextT);
      if (this.onApplyTime) this.onApplyTime(nextT, { immediate: renderNow });
    }

    bindHistoryRestore() {
      const resync = () => {
        const domT = this.seekInput ? Number(this.seekInput.value) : this.t;
        this.setTime(Number.isFinite(domT) ? domT : 0, { clearLocks: false, renderNow: true });
      };
      window.addEventListener("pageshow", resync);
      window.addEventListener("popstate", resync);
      return () => {
        window.removeEventListener("pageshow", resync);
        window.removeEventListener("popstate", resync);
      };
    }

    _writeTimeLabel(sec) {
      if (!this.timeOutput) return;
      const text = `${sec.toFixed(1)} 秒`;
      if (text !== this._lastText) {
        this._lastText = text;
        this.timeOutput.textContent = text;
      }
    }
  }

  class PerfGuard {
    constructor() {
      this._textCache = new WeakMap();
      this._samples = [];
      this._maxSamples = 1800;
      this._lastFrameTs = 0;
      this.droppedFrames = 0;
      this.startedAt = performance.now();
    }

    setTextIfChanged(el, text) {
      if (!el) return;
      const str = String(text);
      if (this._textCache.get(el) === str) return;
      this._textCache.set(el, str);
      el.textContent = str;
    }

    setAngleText(el, deg) {
      const rounded = Math.round((Number(deg) || 0) * 10) / 10;
      this.setTextIfChanged(el, `${rounded.toFixed(1)}°`);
    }

    recordFrame(now = performance.now()) {
      if (this._lastFrameTs > 0) {
        const ms = now - this._lastFrameTs;
        if (ms < 500) {
          this._samples.push(ms);
          if (this._samples.length > this._maxSamples) this._samples.shift();
          if (ms > 50) this.droppedFrames++;
        }
      }
      this._lastFrameTs = now;
    }

    getSummary() {
      const n = this._samples.length;
      if (!n) return { elapsedMin: 0, medianMs: 0, p95Ms: 0, estFps: 0, droppedFrames: this.droppedFrames, jsHeapMB: null };
      const sorted = this._samples.slice().sort((a, b) => a - b);
      const medianMs = sorted[Math.floor(n * 0.5)];
      const p95Ms = sorted[Math.floor(n * 0.95)];
      const mem = performance.memory ? Math.round((performance.memory.usedJSHeapSize / 1048576) * 10) / 10 : null;
      return {
        elapsedMin: Math.round(((performance.now() - this.startedAt) / 60000) * 10) / 10,
        medianMs: Math.round(medianMs * 10) / 10,
        p95Ms: Math.round(p95Ms * 10) / 10,
        estFps: medianMs > 0 ? Math.round((1000 / medianMs) * 10) / 10 : 0,
        droppedFrames: this.droppedFrames,
        jsHeapMB: mem,
      };
    }
  }

  global.PawnRC07 = {
    drawEyeExpressionSafe,
    combineTorsoLean,
    TimelineSyncGuard,
    PerfGuard,
  };
})(window);
