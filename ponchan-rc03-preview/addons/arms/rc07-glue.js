// addons/arms/rc07-glue.js - RC07 trial wiring (2026-12-12).
// Connects hair-strands.js + rc07-patches.js to RC06 without modifying any
// existing module. Loaded only by rc07-trial.html; removing its script tags
// restores plain RC06 behavior. No extra requestAnimationFrame loop:
// updates ride on Integrated.sample calls from the existing single loop.
(() => {
  if (!window.PawnHairStrands || !window.PawnRC07) return;
  const hair = new window.PawnHairStrands();
  const perf = new window.PawnRC07.PerfGuard();
  window.__rc07 = { hair, perf, summary: () => perf.getSummary() };

  // 1) Step hair physics + perf metrics inside the existing sample path,
  //    and wire armLean into torso lean with the soft clamp.
  const origSample = PerformanceRig.sample;
  let lastT = performance.now();
  PerformanceRig.sample = function (t, opt, poses) {
    const state = origSample(t, opt, poses);
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    perf.recordFrame(now);
    const totalLean = window.PawnRC07.combineTorsoLean(
      (state.shoulder || 0) * 3.8, state.armLean || 0, 3.8);
    state.shoulder = totalLean / 3.8;
    hair.step(dt, {
      yaw: state.yaw || 0, pitch: state.pitch || 0, roll: state.roll || 0,
      lean: totalLean, breath: state.breath || 0,
    });
    return state;
  };

  // 2) Hair strand sway added to the existing front/back hair warp.
  //    At rest the offsets are 0, so the neutral frame matches RC06.
  const origDrawHair = PawnRenderer.prototype.drawHair;
  PawnRenderer.prototype.drawHair = function (s, key, dx, dy, source = null) {
    const strand = key === 'front' ? 'bangsCenter' : 'backCenter';
    const tf = hair.sampleAt(strand, 1);
    return origDrawHair.call(this, s, key, dx + tf.dx, dy + tf.dy, source);
  };

  // 3) Smile + blink eye crossfade fix.
  const origDrawEyes = Integrated.Actor.prototype.drawEyes;
  Integrated.Actor.prototype.drawEyes = function (eyes, s, frame) {
    if (!s || !s.smile || !frame) return origDrawEyes.call(this, eyes, s, frame);
    const base = PawnRenderer.prototype.drawEyes;
    window.PawnRC07.drawEyeExpressionSafe(this.ctx, {
      blink: frame / 12,
      smile: 1,
      drawOpenEye: () => base.call(this, this.d.frames[s.gaze][0]),
      drawClosedEye: () => base.call(this, this.d.frames[s.gaze][12]),
      drawSmileEye: () => base.call(this, eyes),
    });
  };

  // 4) History-restore resync: slider positions restored by the browser can
  //    disagree with FaceControl locks; re-assert outputs from locks.
  const guard = new window.PawnRC07.TimelineSyncGuard({
    seekInput: null, timeOutput: null,
    onApplyTime: () => {
      if (!window.FaceControl) return;
      const locks = FaceControl.opts().locks;
      ['yaw', 'pitch', 'roll'].forEach((k, i) => {
        const out = document.getElementById('face_' + k + '_v');
        const slider = document.getElementById('face_' + k);
        if (!out || !slider) return;
        if (locks[i] == null) { slider.value = 0; out.textContent = '自動'; }
        else { slider.value = locks[i]; out.textContent = locks[i].toFixed(1) + '°'; }
      });
    },
    onResetLocks: null,
  });
  guard.bindHistoryRestore();
  window.__rc07.guard = guard;
})();
