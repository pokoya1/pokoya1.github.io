"use strict";
/*
 * addons/arms/hair-strands.js — Hair 01 / Hair 02 独立モジュール試作
 * - 前髪・左右横髪・後ろ髪を毛束単位で物理シミュレーション（減衰バネ＋固定サブステップ）
 * - 水平帯（ストリップ）分割により「根元(0) → 中間 → 毛先(1)」の非線形しなりを描画
 * - 星形ピン等のアクセサリ座標を、対応毛束と同一の変形関数から算出してズレを防止
 * - Canvasバッファ生成を排除し、GC負荷（iPhone Safari長時間動作）を抑制
 */
(function (global) {
  const DEG = Math.PI / 180;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  const DEFAULT_STRANDS = {
    bangsCenter: { hz: 3.1, damping: 0.72, lag: 0.14, maxBendPx: 9,  maxTiltDeg: 2.2, rootRatio: 0.12, power: 2.0, strips: 10 },
    sideLeft:    { hz: 2.6, damping: 0.66, lag: 0.16, maxBendPx: 14, maxTiltDeg: 3.5, rootRatio: 0.10, power: 1.85, strips: 12 },
    sideRight:   { hz: 2.6, damping: 0.66, lag: 0.16, maxBendPx: 14, maxTiltDeg: 3.5, rootRatio: 0.10, power: 1.85, strips: 12 },
    backLeft:    { hz: 2.0, damping: 0.62, lag: 0.23, maxBendPx: 16, maxTiltDeg: 3.8, rootRatio: 0.08, power: 1.75, strips: 12 },
    backCenter:  { hz: 1.9, damping: 0.65, lag: 0.25, maxBendPx: 12, maxTiltDeg: 2.8, rootRatio: 0.08, power: 1.80, strips: 10 },
    backRight:   { hz: 2.0, damping: 0.62, lag: 0.23, maxBendPx: 16, maxTiltDeg: 3.8, rootRatio: 0.08, power: 1.75, strips: 12 },
  };

  class HairStrandSystem {
    constructor(strandConfigs = {}) {
      this.configs = {};
      this.state = {};
      for (const [id, base] of Object.entries(DEFAULT_STRANDS)) {
        this.configs[id] = { ...base, ...(strandConfigs[id] || {}) };
        this.state[id] = { sway: 0, vel: 0, lift: 0, liftVel: 0, lagYaw: 0, lagRoll: 0 };
      }
      this._prevHead = null;
      this.enabled = true;
      this.strength = 1.0;
    }

    reset() {
      for (const s of Object.values(this.state)) {
        s.sway = 0; s.vel = 0; s.lift = 0; s.liftVel = 0; s.lagYaw = 0; s.lagRoll = 0;
      }
      this._prevHead = null;
    }

    step(dt, head) {
      if (!this.enabled || !Number.isFinite(dt) || dt <= 0) return;
      const safeDt = Math.min(dt, 0.05);
      const cur = {
        yaw: head.yaw || 0,
        pitch: head.pitch || 0,
        roll: head.roll || 0,
        lean: head.lean || 0,
        breath: head.breath || 0,
      };
      const prev = this._prevHead || cur;
      this._prevHead = cur;

      const vYaw  = clamp((cur.yaw  - prev.yaw)  / safeDt, -180, 180);
      const vRoll = clamp((cur.roll - prev.roll) / safeDt, -120, 120);
      const vLean = clamp((cur.lean - prev.lean) / safeDt, -90,  90);

      const subSteps = Math.max(1, Math.ceil(safeDt / (1 / 120)));
      const h = safeDt / subSteps;

      for (const [id, cfg] of Object.entries(this.configs)) {
        const s = this.state[id];
        const kLag = 1 - Math.exp(-safeDt / Math.max(0.02, cfg.lag));
        s.lagYaw  += (cur.yaw  - s.lagYaw)  * kLag;
        s.lagRoll += (cur.roll - s.lagRoll) * kLag;

        const gravityPull = clamp((cur.roll + cur.lean * 0.6) / 10, -1, 1);
        const inertiaPull = clamp((-vYaw * 0.0045 - vRoll * 0.006 - vLean * 0.004), -1, 1);
        const targetSway  = clamp(gravityPull * 0.55 + inertiaPull * 0.65, -1, 1);
        const targetLift  = clamp((-cur.pitch / 12) + cur.breath * 0.12, -0.6, 0.6);

        const w = 2 * Math.PI * cfg.hz;
        for (let i = 0; i < subSteps; i++) {
          s.vel     += (w * w * (targetSway - s.sway) - 2 * cfg.damping * w * s.vel) * h;
          s.sway    += s.vel * h;
          s.liftVel += (w * w * (targetLift - s.lift) - 2 * cfg.damping * w * s.liftVel) * h;
          s.lift    += s.liftVel * h;
        }
        s.sway = clamp(s.sway, -1.15, 1.15);
        s.lift = clamp(s.lift, -0.8, 0.8);

        if (Math.abs(targetSway) < 1e-4 && Math.abs(s.sway) < 1e-4 && Math.abs(s.vel) < 1e-3) {
          s.sway = 0; s.vel = 0;
        }
        if (Math.abs(targetLift) < 1e-4 && Math.abs(s.lift) < 1e-4 && Math.abs(s.liftVel) < 1e-3) {
          s.lift = 0; s.liftVel = 0;
        }
      }
    }

    sampleAt(id, u) {
      const cfg = this.configs[id];
      const s = this.state[id];
      if (!cfg || !s || !this.enabled || this.strength <= 0) {
        return { dx: 0, dy: 0, rotRad: 0 };
      }
      const clampedU = clamp(u, 0, 1);
      const eff = clampedU <= cfg.rootRatio
        ? 0
        : (clampedU - cfg.rootRatio) / (1 - cfg.rootRatio);
      const curve = Math.pow(eff, cfg.power);
      const gain = this.strength;

      const dx = (s.sway * cfg.maxBendPx + (s.lagYaw * 0.18)) * curve * gain;
      const dy = (s.lift * cfg.maxBendPx * 0.35 + Math.abs(s.sway) * 1.2) * curve * gain;
      const rotRad = (s.sway * cfg.maxTiltDeg * curve * gain) * DEG;
      return { dx, dy, rotRad };
    }

    renderStrand(ctx, id, img, rect) {
      if (!img) return;
      const cfg = this.configs[id];
      const s = this.state[id];
      if (!cfg || !s || !this.enabled || (Math.abs(s.sway) < 1e-4 && Math.abs(s.lift) < 1e-4 && Math.abs(s.lagYaw) < 1e-3)) {
        ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
        return;
      }

      const n = cfg.strips;
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      const overlapDst = 0.75;
      const overlapSrc = (overlapDst / rect.h) * srcH;

      for (let i = 0; i < n; i++) {
        const u0 = i / n;
        const u1 = (i + 1) / n;
        const uMid = (u0 + u1) * 0.5;
        const tf = this.sampleAt(id, uMid);

        const sy = u0 * srcH;
        const sh = Math.min(srcH - sy, (u1 - u0) * srcH + (i < n - 1 ? overlapSrc : 0));
        const dyPos = rect.y + u0 * rect.h;
        const dh = (u1 - u0) * rect.h + (i < n - 1 ? overlapDst : 0);

        ctx.save();
        const cx = rect.x + rect.w * 0.5 + tf.dx;
        const cy = dyPos + dh * 0.5 + tf.dy;
        ctx.translate(cx, cy);
        if (tf.rotRad) ctx.rotate(tf.rotRad * 0.45);
        ctx.drawImage(img, 0, sy, srcW, sh, -rect.w * 0.5, -dh * 0.5, rect.w, dh);
        ctx.restore();
      }
    }

    renderPinnedAccessory(ctx, strandId, uOnStrand, img, pinRect) {
      if (!img) return;
      const tf = this.sampleAt(strandId, uOnStrand);
      const cx = pinRect.x + pinRect.w * 0.5;
      const cy = pinRect.y + pinRect.h * 0.5;
      ctx.save();
      ctx.translate(cx + tf.dx, cy + tf.dy);
      if (tf.rotRad) ctx.rotate(tf.rotRad);
      ctx.drawImage(img, -pinRect.w * 0.5, -pinRect.h * 0.5, pinRect.w, pinRect.h);
      ctx.restore();
    }
  }

  global.PawnHairStrands = HairStrandSystem;
})(window);
