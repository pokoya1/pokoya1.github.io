import { transformPoint } from "../src/core/math2d.js";
import { evaluateEasing } from "../src/compute/slotResolver.js";

const summaryEl = document.getElementById("summary");
const outputEl = document.getElementById("output");
const mainFrame = /** @type {HTMLIFrameElement} */ (document.getElementById("app-frame"));

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function approxEq(a, b, tol = 1e-6) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
}

async function waitForApp(iframe) {
  for (let i = 0; i < 300; i++) {
    const win = iframe.contentWindow;
    if (win && win.__modularAvatarApp && win.__modularAvatarApp.rigEngine) {
      return win.__modularAvatarApp;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Timed out waiting for ModularAvatarApp in iframe");
}

async function loadIframe(src) {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.style.width = "960px";
    iframe.style.height = "680px";
    iframe.style.position = "fixed";
    iframe.style.left = "-2000px";
    iframe.style.top = "0";
    iframe.src = src;
    iframe.onerror = () => reject(new Error(`Failed to load iframe ${src}`));
    document.body.appendChild(iframe);
    waitForApp(iframe)
      .then((app) => resolve({ iframe, app }))
      .catch((err) => {
        iframe.remove();
        reject(err);
      });
  });
}

function collectDeepDiffs(a, b, path = "$", diffs = []) {
  if (Object.is(a, b)) return diffs;
  if (typeof a !== typeof b || a === null || b === null) {
    diffs.push({ path, before: a, after: b });
    return diffs;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      diffs.push({ path, before: a, after: b });
      return diffs;
    }
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
      collectDeepDiffs(a[i], b[i], `${path}[${i}]`, diffs);
    }
    return diffs;
  }
  if (typeof a === "object") {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (JSON.stringify(keysA) !== JSON.stringify(keysB)) {
      diffs.push({ path: `${path}.__keys__`, before: keysA, after: keysB });
    }
    const allKeys = new Set([...keysA, ...keysB]);
    for (const k of allKeys) {
      collectDeepDiffs(a[k], b[k], `${path}.${k}`, diffs);
    }
    return diffs;
  }
  diffs.push({ path, before: a, after: b });
  return diffs;
}

function comparePixelBuffers(a, b, channelTol = 0) {
  if (a.width !== b.width || a.height !== b.height || a.data.length !== b.data.length) {
    return { equal: false, maxDiff: Infinity, diffPixels: -1 };
  }
  let maxDiff = 0;
  let diffPixels = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d0 = Math.abs(a.data[i] - b.data[i]);
    const d1 = Math.abs(a.data[i + 1] - b.data[i + 1]);
    const d2 = Math.abs(a.data[i + 2] - b.data[i + 2]);
    const d3 = Math.abs(a.data[i + 3] - b.data[i + 3]);
    const d = Math.max(d0, d1, d2, d3);
    if (d > maxDiff) maxDiff = d;
    if (d > channelTol) diffPixels++;
  }
  return { equal: diffPixels === 0, maxDiff, diffPixels };
}

function computeTriangleStats(renderItems) {
  let totalTriangles = 0;
  let minSignedArea = Infinity;
  let badTriangles = 0;
  let nonFiniteVerts = 0;
  for (const item of renderItems) {
    const verts = item.mesh.worldVertices;
    const indices = item.mesh.indices;
    for (let i = 0; i < verts.length; i++) {
      if (!Number.isFinite(verts[i])) nonFiniteVerts++;
    }
    for (let i = 0; i < indices.length; i += 3) {
      totalTriangles++;
      const i0 = indices[i] * 2;
      const i1 = indices[i + 1] * 2;
      const i2 = indices[i + 2] * 2;
      const x0 = verts[i0], y0 = verts[i0 + 1];
      const x1 = verts[i1], y1 = verts[i1 + 1];
      const x2 = verts[i2], y2 = verts[i2 + 1];
      const area = ((x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)) * 0.5;
      if (!Number.isFinite(area) || area <= 1e-6) badTriangles++;
      if (area < minSignedArea) minSignedArea = area;
    }
  }
  return { totalTriangles, minSignedArea, badTriangles, nonFiniteVerts };
}

/**
 * Advance logical time by totalMs using chunks <= 50ms (default 50ms chunks).
 */
function advanceMs(app, totalMs, chunkMs = 50) {
  let rem = totalMs;
  while (rem > 1e-9) {
    const step = Math.min(rem, chunkMs);
    app.stepFrame(step / 1000);
    rem -= step;
  }
}

function findSlotItem(items, nodeId, slotName) {
  return items.find((it) => it.nodeId === nodeId && it.slotName === slotName) || null;
}

function maxMatrixDiff(m1, m2) {
  return Math.max(
    Math.abs(m1.a - m2.a),
    Math.abs(m1.b - m2.b),
    Math.abs(m1.c - m2.c),
    Math.abs(m1.d - m2.d),
    Math.abs(m1.tx - m2.tx),
    Math.abs(m1.ty - m2.ty)
  );
}

async function runSuite() {
  const query = new URLSearchParams(window.location.search);
  const dpr = Number(query.get("dpr") || 1);
  mainFrame.src = `../index.html?dpr=${dpr}&model=./assets/stage0-phase4/model.json`;
  const app = await waitForApp(mainFrame);
  app.setLoopPaused(true);

  const stage0Phase4Url = new URL("../assets/stage0-phase4/model.json", window.location.href).href;
  const stage0Phase4Raw = await fetch(stage0Phase4Url).then((r) => r.json());
  const stage1Url = new URL("../assets/pawn-stage1/model.json", window.location.href).href;
  const stage1Raw = await fetch(stage1Url).then((r) => r.json());
  const stage2Url = new URL("../assets/pawn-stage2/model.json", window.location.href).href;
  const stage2Raw = await fetch(stage2Url).then((r) => r.json());
  const stage2HipUrl = new URL("../assets/pawn-stage2/model.hip-test.json", window.location.href).href;
  const stage2HipRaw = await fetch(stage2HipUrl).then((r) => r.json());

  const resStatsInit = app.renderer.getResourceStats();
  const sceneInit = app.renderer.getSceneStructure();

  /** @type {Record<string, any>} */
  const report = {
    env: {
      dpr,
      userAgent: navigator.userAgent,
      rendererName: sceneInit.rendererName,
      canvasSize: [sceneInit.canvasWidth, sceneInit.canvasHeight],
      logicalSize: [sceneInit.logicalWidth, sceneInit.logicalHeight],
      webglInfo: resStatsInit ? resStatsInit.webglInfo : null,
    },
  };
  window.__phase4PartialReport = report;

  // =========================================================================
  // P12a: Math, easing formulas, §3.1 table, 0ms, variants, invalid JSON, dim mismatch
  // =========================================================================
  {
    // 1) Standalone enter: none -> a at 0/25/50/75/100%
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0); // initial none rendered once
    const initialMarkItems = app.rigEngine.getRenderItems().filter((i) => i.nodeId === "mark");
    app.setParameter("panel", "a");
    app.stepFrame(0);
    const enterSamples = [];
    for (const ms of [0, 50, 100, 150, 200]) {
      if (ms > 0) advanceMs(app, 50, 50);
      const it = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
      const t = ms / 200;
      const e = 1 - Math.pow(1 - t, 3);
      const expY = 40 * (1 - e);
      const expG = e;
      enterSamples.push({
        ms,
        ok: Boolean(it) && approxEq(it.transition.offset[0], 0) && approxEq(it.transition.offset[1], expY) && approxEq(it.transition.g, expG),
        got: it ? [it.transition.offset[1], it.transition.g] : null,
        exp: [expY, expG],
      });
    }
    const enterAllOk = enterSamples.every((s) => s.ok);

    // 2) Split dt accumulation matches single-chunk dt at t=100ms
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    for (const dtMs of [16, 16, 18, 25, 25]) {
      app.stepFrame(dtMs / 1000);
    }
    const splitIt = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const splitDtOk = Boolean(splitIt) && approxEq(splitIt.transition.offset[1], 5) && approxEq(splitIt.transition.g, 0.875);

    // 3) Standalone exit from settled a: 80ms -> (16, 0.5), 160ms -> disposed
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 200);
    app.setParameter("panel", "none");
    app.stepFrame(0);
    advanceMs(app, 80, 40);
    const ex80 = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const exit80Ok = Boolean(ex80) && approxEq(ex80.transition.offset[1], 16) && approxEq(ex80.transition.g, 0.5);
    advanceMs(app, 80, 40);
    const ex160 = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const exit160Ok = ex160 === null;

    // 4) Settled a -> b at 80ms: a=(16, 0.5), b=(8.64, 0.784)
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 200);
    app.setParameter("panel", "b");
    app.stepFrame(0);
    advanceMs(app, 80, 40);
    const abA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const abB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    const ab80Ok =
      Boolean(abA) && approxEq(abA.transition.offset[1], 16) && approxEq(abA.transition.g, 0.5) &&
      Boolean(abB) && approxEq(abB.transition.offset[1], 8.64) && approxEq(abB.transition.g, 0.784);

    // 5) Full §3.1 deterministic rapid table
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0); // initial none rendered
    const tableChecks = [];

    // t=0: request a
    app.setParameter("panel", "a");
    app.stepFrame(0);
    let rA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    let rB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    tableChecks.push({
      ms: 0,
      ok: Boolean(rA) && approxEq(rA.transition.offset[1], 40) && approxEq(rA.transition.g, 0) && rB === null,
    });

    // t=50: request b (sample before switching is implicit in engine; verify post-switch at same t=50)
    app.setParameter("panel", "b");
    app.stepFrame(0.05);
    rA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    rB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    tableChecks.push({
      ms: 50,
      ok:
        Boolean(rA) && rA.transition.state === "exiting" && approxEq(rA.transition.offset[1], 16.875) && approxEq(rA.transition.g, 0.578125) &&
        Boolean(rB) && rB.transition.state === "entering" && approxEq(rB.transition.offset[1], 40) && approxEq(rB.transition.g, 0),
    });

    // t=100: request a
    app.setParameter("panel", "a");
    app.stepFrame(0.05);
    rA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    rB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    tableChecks.push({
      ms: 100,
      ok:
        Boolean(rA) && rA.transition.state === "entering" && approxEq(rA.transition.offset[1], 21.6015625) && approxEq(rA.transition.g, 0.3974609375) &&
        Boolean(rB) && rB.transition.state === "exiting" && approxEq(rB.transition.offset[1], 16.875) && approxEq(rB.transition.g, 0.578125),
    });

    // t=150: request none
    app.setParameter("panel", "none");
    app.stepFrame(0.05);
    rA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    rB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    tableChecks.push({
      ms: 150,
      ok:
        Boolean(rA) && rA.transition.state === "exiting" && approxEq(rA.transition.offset[1], 9.1131591796875) && approxEq(rA.transition.g, 0.7458038330078125) &&
        Boolean(rB) && rB.transition.state === "exiting" && approxEq(rB.transition.offset[1], 21.6015625) && approxEq(rB.transition.g, 0.3974609375),
    });

    // t=260 (+110ms = 50 + 50 + 10)
    advanceMs(app, 110, 50);
    rA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    rB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    tableChecks.push({
      ms: 260,
      ok:
        Boolean(rA) && rA.transition.state === "exiting" && approxEq(rA.transition.offset[1], 24.847862243652344) && approxEq(rA.transition.g, 0.2330636978149414) &&
        rB === null,
    });

    // t=310 (+50ms)
    advanceMs(app, 50, 50);
    rA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    rB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");
    tableChecks.push({
      ms: 310,
      ok: rA === null && rB === null,
    });
    const table31Ok = tableChecks.every((c) => c.ok);

    // 6) easeOutBack standalone + safety clamp [-8192, 8192] + all 5 easing endpoints
    const easingEndpointsOk = ["linear", "easeInCubic", "easeOutCubic", "easeInOutCubic", "easeOutBack"].every(
      (name) => evaluateEasing(name, 0) === 0 && evaluateEasing(name, 1) === 1
    );
    const backModel = deepClone(stage0Phase4Raw);
    backModel.nodes.find((n) => n.id === "mark").render.transition = {
      type: "easing",
      enter: { durationMs: 200, easing: "easeOutBack", fromOffset: [0, 40], fromOpacity: 0 },
    };
    await app.loadModelFromData(backModel, stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 100, 50);
    const backIt = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const backOk = Boolean(backIt) && approxEq(backIt.transition.offset[1], -3.5079) && approxEq(backIt.transition.g, 1.0);

    // 7) 0ms enter/exit, enter-only, exit-only, v1.4 type-omitted, initial non-null settled, unknown runtime enum
    const zeroModel = deepClone(stage0Phase4Raw);
    zeroModel.nodes.find((n) => n.id === "mark").render.transition = {
      enter: { durationMs: 0, easing: "easeOutCubic", fromOffset: [0, 40], fromOpacity: 0 },
      exit: { durationMs: 0, easing: "linear", toOffset: [0, 32], toOpacity: 0 },
    };
    await app.loadModelFromData(zeroModel, stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    const zeroEnterIt = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const zeroEnterOk = Boolean(zeroEnterIt) && zeroEnterIt.transition.state === "steady" && zeroEnterIt.transition.offset[1] === 0 && zeroEnterIt.transition.g === 1;
    app.setParameter("panel", "none");
    app.stepFrame(0);
    const zeroExitOk = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a") === null;

    // enter-only & exit-only & non-null default settled
    const nonNullDefModel = deepClone(stage0Phase4Raw);
    nonNullDefModel.parameters.find((p) => p.id === "panel").default = "a";
    nonNullDefModel.nodes.find((n) => n.id === "mark").render.defaultSlot = "a";
    nonNullDefModel.nodes.find((n) => n.id === "mark").render.transition = {
      type: "easing",
      exit: { durationMs: 100, easing: "linear", toOffset: [0, 20] },
    };
    await app.loadModelFromData(nonNullDefModel, stage0Phase4Url);
    const initSettledIt = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const initNonNullSettledOk =
      Boolean(initSettledIt) &&
      initSettledIt.transition.state === "steady" &&
      initSettledIt.transition.offset[0] === 0 &&
      initSettledIt.transition.offset[1] === 0 &&
      initSettledIt.transition.g === 1;
    // Unknown runtime enum rejected without disturbing transition
    app.setParameter("panel", "none");
    app.stepFrame(0);
    advanceMs(app, 50, 50);
    const badEnumAccepted = app.setParameter("panel", "nonexistent_val");
    app.stepFrame(0);
    const stillExiting = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const unknownEnumIgnoredOk = !badEnumAccepted && Boolean(stillExiting) && approxEq(stillExiting.transition.g, 0.5);

    // 8) Invalid JSON rejections + dimension mismatch rejection
    const invalidCases = [
      { name: "empty_obj", mutate: (m) => { m.nodes[3].render.transition = {}; }, expectPath: "$.nodes[3].render.transition" },
      { name: "null_tr", mutate: (m) => { m.nodes[3].render.transition = null; }, expectPath: "$.nodes[3].render.transition" },
      { name: "array_tr", mutate: (m) => { m.nodes[3].render.transition = []; }, expectPath: "$.nodes[3].render.transition" },
      { name: "unknown_top_key", mutate: (m) => { m.nodes[3].render.transition.extra = 1; }, expectPath: "$.nodes[3].render.transition.extra" },
      { name: "unknown_type", mutate: (m) => { m.nodes[3].render.transition = { type: "spring", enter: {} }; }, expectPath: "$.nodes[3].render.transition.type" },
      { name: "instant_with_enter", mutate: (m) => { m.nodes[3].render.transition = { type: "instant", enter: { durationMs: 100 } }; }, expectPath: "$.nodes[3].render.transition.enter" },
      { name: "easing_no_legs", mutate: (m) => { m.nodes[3].render.transition = { type: "easing" }; }, expectPath: "$.nodes[3].render.transition" },
      { name: "duration_str", mutate: (m) => { m.nodes[3].render.transition.enter.durationMs = "200"; }, expectPath: "$.nodes[3].render.transition.enter.durationMs" },
      { name: "duration_neg", mutate: (m) => { m.nodes[3].render.transition.enter.durationMs = -1; }, expectPath: "$.nodes[3].render.transition.enter.durationMs" },
      { name: "duration_float", mutate: (m) => { m.nodes[3].render.transition.enter.durationMs = 100.5; }, expectPath: "$.nodes[3].render.transition.enter.durationMs" },
      { name: "duration_over", mutate: (m) => { m.nodes[3].render.transition.enter.durationMs = 10001; }, expectPath: "$.nodes[3].render.transition.enter.durationMs" },
      { name: "bad_easing_at_0ms", mutate: (m) => { m.nodes[3].render.transition.enter = { durationMs: 0, easing: "EaseOutCubic" }; }, expectPath: "$.nodes[3].render.transition.enter.easing" },
      { name: "unknown_leg_key", mutate: (m) => { m.nodes[3].render.transition.enter.bogus = 1; }, expectPath: "$.nodes[3].render.transition.enter.bogus" },
      { name: "offset_over_4096", mutate: (m) => { m.nodes[3].render.transition.enter.fromOffset = [0, 4097]; }, expectPath: "$.nodes[3].render.transition.enter.fromOffset" },
      { name: "exit_nonzero_fromOffset", mutate: (m) => { m.nodes[3].render.transition.exit.fromOffset = [0, 10]; }, expectPath: "$.nodes[3].render.transition.exit.fromOffset" },
      { name: "enter_nonzero_toOffset", mutate: (m) => { m.nodes[3].render.transition.enter.toOffset = [0, 10]; }, expectPath: "$.nodes[3].render.transition.enter.toOffset" },
      { name: "exit_bad_fromOpacity", mutate: (m) => { m.nodes[3].render.transition.exit.fromOpacity = 0.5; }, expectPath: "$.nodes[3].render.transition.exit.fromOpacity" },
      { name: "enter_bad_toOpacity", mutate: (m) => { m.nodes[3].render.transition.enter.toOpacity = 0.5; }, expectPath: "$.nodes[3].render.transition.enter.toOpacity" },
      { name: "exit_bad_toOpacity", mutate: (m) => { m.nodes[3].render.transition.exit.toOpacity = 0.5; }, expectPath: "$.nodes[3].render.transition.exit.toOpacity" },
      { name: "single_with_transition", mutate: (m) => { m.nodes[1].render.transition = { type: "instant" }; }, expectPath: "$.nodes[1].render.transition" },
      {
        name: "slot_dim_mismatch",
        mutate: (m) => {
          m.assets.trimmed = { path: "../../qa/rod_trimmed.png" };
          m.nodes[3].render.slots.b = "trimmed";
        },
        expectPath: "$.nodes[3].render.slots.b",
      },
    ];

    let allInvalidRejected = true;
    const invalidDetails = {};
    for (const tc of invalidCases) {
      const m = deepClone(stage0Phase4Raw);
      tc.mutate(m);
      let rejected = false;
      let errMsg = "";
      try {
        await app.loadModelFromData(m, stage0Phase4Url);
      } catch (err) {
        rejected = true;
        errMsg = err.message || String(err);
      }
      const cleanCanvas = app.renderer.getSceneStructure().flatChildIds.length === 0;
      const hasPath = errMsg.includes(tc.expectPath);
      const ok = rejected && cleanCanvas && hasPath;
      if (!ok) allInvalidRejected = false;
      invalidDetails[tc.name] = { rejected, cleanCanvas, hasPath };
    }

    report.P12a = {
      pass:
        initialMarkItems.length === 0 &&
        enterAllOk &&
        splitDtOk &&
        exit80Ok &&
        exit160Ok &&
        ab80Ok &&
        table31Ok &&
        easingEndpointsOk &&
        backOk &&
        zeroEnterOk &&
        zeroExitOk &&
        initNonNullSettledOk &&
        unknownEnumIgnoredOk &&
        allInvalidRejected,
      enterAllOk,
      splitDtOk,
      exit80Ok,
      exit160Ok,
      ab80Ok,
      table31Ok,
      easingEndpointsOk,
      backOk,
      backObserved: backIt ? [backIt.transition.offset[1], backIt.transition.g] : null,
      zeroEnterOk,
      zeroExitOk,
      initNonNullSettledOk,
      unknownEnumIgnoredOk,
      allInvalidRejected,
      invalidCount: invalidCases.length,
    };
    console.log("[QA] P12a:", report.P12a.pass);
  }

  // =========================================================================
  // P12b: Source-over RGB/order verification, same-Z node tie-break, none control
  // =========================================================================
  {
    // Build isolated solid-color overlap model on transparent background (premultiplied WebGL framebuffer)
    const solidModel = {
      schemaVersion: "1.0.0",
      meta: { name: "p12b-solid-test", designUnit: "px" },
      viewports: { default: "bust", presets: { bust: { center: [256, 256], viewHeight: 512 } } },
      parameters: [{ id: "panel", type: "enum", values: ["none", "a", "b"], default: "none" }],
      assets: {
        solid_a: { path: "./parts/solid_a.png" },
        solid_b: { path: "./parts/solid_b.png" },
      },
      nodes: [
        {
          id: "root",
          parent: null,
          zIndex: 0,
          transform: { position: [0, 0], rotation: 0, scale: [1, 1], opacity: 1 },
          pivot: [0.5, 0.5],
          render: null,
        },
        {
          id: "mark",
          parent: "root",
          zIndex: 400,
          transform: { position: [0, 0], rotation: 0, scale: [1, 1], opacity: 1 },
          pivot: [0.5, 0.5],
          render: {
            mode: "slot",
            defaultSlot: "none",
            slots: { none: null, a: "solid_a", b: "solid_b" },
            transition: {
              type: "easing",
              enter: { durationMs: 200, easing: "linear", fromOffset: [0, 0], fromOpacity: 0 },
              exit: { durationMs: 160, easing: "linear", toOffset: [0, 0], toOpacity: 0 },
            },
          },
        },
        {
          id: "mark_peer",
          parent: "root",
          zIndex: 400,
          transform: { position: [0, 0], rotation: 0, scale: [1, 1], opacity: 0 },
          pivot: [0.5, 0.5],
          render: { mode: "single", asset: "solid_a" },
        },
      ],
      bindings: [{ param: "panel", target: "mark", property: "slot", mode: "set", directMap: true }],
      physics: [],
      controllers: [],
    };

    await app.loadModelFromData(solidModel, stage0Phase4Url);
    app.stepFrame(0);

    // 1) Settle A (rgb 220,40,40), then transition to B (rgb 40,80,230) -> sample at 80ms
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 200);
    app.setParameter("panel", "b");
    app.stepFrame(0);
    advanceMs(app, 80, 40);
    const pxAB = app.renderer.readPixelRGBA(256, 256);
    // Expected premultiplied source-over: B (aB=0.4) over A (aA=0.5)
    // Aout = 0.4 + 0.5*0.6 = 0.7 -> 178.5
    // R' = 40*0.4 + 220*0.3 = 82, G' = 80*0.4 + 40*0.3 = 44, B' = 230*0.4 + 40*0.3 = 104
    const expAB = [82, 44, 104, 178.5];
    const diffAB = Math.max(
      Math.abs(pxAB[0] - expAB[0]),
      Math.abs(pxAB[1] - expAB[1]),
      Math.abs(pxAB[2] - expAB[2]),
      Math.abs(pxAB[3] - expAB[3])
    );
    const sceneAB = app.renderer.getSceneStructure();
    // Same-Z ASCII order: mark(a exiting), mark(b entering), then mark_peer
    const orderABOk =
      JSON.stringify(sceneAB.flatChildKeys) ===
      JSON.stringify(['["mark","slot","a"]', '["mark","slot","b"]', '["mark_peer","single"]']);

    // Wait for A exit expiry (another 80ms -> total 160ms)
    advanceMs(app, 80, 40);
    const sceneAfterExit = app.renderer.getSceneStructure();
    const expiredCleanedOk =
      JSON.stringify(sceneAfterExit.flatChildKeys) ===
      JSON.stringify(['["mark","slot","b"]', '["mark_peer","single"]']);

    // 2) Reverse: settle B, then transition to A -> sample at 80ms (A on top of B!)
    advanceMs(app, 40, 40); // B now settled at 200ms
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 80, 40);
    const pxBA = app.renderer.readPixelRGBA(256, 256);
    // Expected premultiplied source-over: A (aA=0.4) over B (aB=0.5)
    // R' = 220*0.4 + 40*0.3 = 100, G' = 40*0.4 + 80*0.3 = 40, B' = 40*0.4 + 230*0.3 = 85, A = 178.5
    const expBA = [100, 40, 85, 178.5];
    const diffBA = Math.max(
      Math.abs(pxBA[0] - expBA[0]),
      Math.abs(pxBA[1] - expBA[1]),
      Math.abs(pxBA[2] - expBA[2]),
      Math.abs(pxBA[3] - expBA[3])
    );

    // 3) Equal alpha case (enter=160ms, exit=160ms, sample at 80ms -> both g=0.5; B over A)
    const eqModel = deepClone(solidModel);
    eqModel.nodes[1].render.transition.enter.durationMs = 160;
    await app.loadModelFromData(eqModel, stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 160, 40);
    app.setParameter("panel", "b");
    app.stepFrame(0);
    advanceMs(app, 80, 40);
    const pxEq = app.renderer.readPixelRGBA(256, 256);
    const expEq = [40 * 0.5 + 220 * 0.25, 80 * 0.5 + 40 * 0.25, 230 * 0.5 + 40 * 0.25, 0.75 * 255]; // [75, 50, 125, 191.25]
    const diffEq = Math.max(
      Math.abs(pxEq[0] - expEq[0]),
      Math.abs(pxEq[1] - expEq[1]),
      Math.abs(pxEq[2] - expEq[2]),
      Math.abs(pxEq[3] - expEq[3])
    );
    const eqOrder = app.renderer.getSceneStructure().flatChildKeys;

    // 4) Stage 2 handGesture="none" vs Stage 1 (no hand node) RGBA exact match
    await app.loadModelFromData(deepClone(stage1Raw), stage1Url);
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.stepFrame(0);
    const pxStage1 = app.renderer.readFramePixels();

    await app.loadModelFromData(deepClone(stage2Raw), stage2Url);
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.stepFrame(0);
    const pxStage2None = app.renderer.readFramePixels();
    const noneControlCmp = comparePixelBuffers(pxStage1, pxStage2None, 0);

    report.P12b = {
      pass:
        diffAB <= 2 &&
        diffBA <= 2 &&
        diffEq <= 2 &&
        orderABOk &&
        expiredCleanedOk &&
        noneControlCmp.equal,
      readbackMode: "webgl-readPixels-premultiplied-rgba",
      pxAB,
      expAB,
      diffAB,
      pxBA,
      expBA,
      diffBA,
      pxEq,
      expEq,
      diffEq,
      eqOrder,
      orderABOk,
      expiredCleanedOk,
      noneControlCmp,
    };
    console.log("[QA] P12b:", report.P12b.pass);
  }

  // =========================================================================
  // P13a: Rapid interruption, meshId continuity, same-tick aggregation, 3-item A/B/C, exact-expiry re-request
  // =========================================================================
  {
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);

    // 1) Mesh ID continuity across a -> b -> a re-selection while a is exiting
    app.setParameter("panel", "a");
    app.stepFrame(0);
    const meshA0 = app.renderer.getMeshDebugInfo(["mark", "slot", "a"]).meshId;

    // Same-target repeat a -> a must not reset timer or meshId
    advanceMs(app, 25, 25);
    app.setParameter("panel", "a");
    app.stepFrame(0.025); // total 50ms
    const aAt50 = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const sameTargetNoResetOk =
      Boolean(aAt50) &&
      approxEq(aAt50.transition.offset[1], 16.875) &&
      approxEq(aAt50.transition.g, 0.578125) &&
      app.renderer.getMeshDebugInfo(["mark", "slot", "a"]).meshId === meshA0;

    // Switch to b at 50ms (a enters exiting), then back to a at 100ms
    app.setParameter("panel", "b");
    app.stepFrame(0);
    const meshAExiting = app.renderer.getMeshDebugInfo(["mark", "slot", "a"]).meshId;
    const meshB0 = app.renderer.getMeshDebugInfo(["mark", "slot", "b"]).meshId;
    advanceMs(app, 50, 50); // t=100ms
    app.setParameter("panel", "a");
    app.stepFrame(0);
    const meshAReentered = app.renderer.getMeshDebugInfo(["mark", "slot", "a"]).meshId;
    const meshIdPreservedOk = meshA0 === meshAExiting && meshA0 === meshAReentered && meshB0 !== meshA0;

    // 2) Same-tick aggregation: b -> a -> none before stepFrame => only none applied
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "b");
    app.setParameter("panel", "a");
    app.setParameter("panel", "none");
    app.stepFrame(0.016);
    const sameTickMarkCount = app.rigEngine.getRenderItems().filter((i) => i.nodeId === "mark").length;
    const sameTickOk = sameTickMarkCount === 0;

    // 3) 3 simultaneous items A/B/C at 0/30/60ms + unrelated exit unaffected
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0); // t=0: a enters
    app.setParameter("panel", "b");
    app.stepFrame(0.03); // t=30: a exits (expires at 30+160=190ms), b enters
    app.setParameter("panel", "c");
    app.stepFrame(0.03); // t=60: a still exiting (expires 190ms), b exits (expires 220ms), c enters
    const items60 = app.rigEngine.getRenderItems().filter((i) => i.nodeId === "mark");
    const threeItemsOk =
      items60.length === 3 &&
      items60[0].slotName === "a" && items60[0].transition.state === "exiting" &&
      items60[1].slotName === "b" && items60[1].transition.state === "exiting" &&
      items60[2].slotName === "c" && items60[2].transition.state === "entering";

    // Switch c -> none at 90ms; verify a STILL expires at 190ms (not extended!)
    app.setParameter("panel", "none");
    app.stepFrame(0.03); // t=90
    advanceMs(app, 90, 45); // t=180: a still alive
    const aAliveAt180 = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a") !== null;
    advanceMs(app, 10, 10); // t=190: a expires!
    const aGoneAt190 = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a") === null;
    const unrelatedExitUnaffectedOk = aAliveAt180 && aGoneAt190;

    // 4) Exact expiry + re-request at same timestamp => treated as brand-new enter
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 200); // a settled
    app.setParameter("panel", "none");
    app.stepFrame(0); // a exit starts at 200ms, expires at 360ms
    advanceMs(app, 150, 50); // t=350ms
    app.setParameter("panel", "a");
    app.stepFrame(0.01); // t=360ms: old exit expires FIRST, then new enter starts from (40, 0)!
    const reReqIt = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const exactExpiryReReqOk =
      Boolean(reReqIt) &&
      reReqIt.transition.state === "entering" &&
      approxEq(reReqIt.transition.offset[1], 40) &&
      approxEq(reReqIt.transition.g, 0);

    // 5) Duplicate key error check in PixiRenderer
    let dupKeyThrew = false;
    const curItems = app.rigEngine.getRenderItems();
    if (curItems.length > 0) {
      try {
        app.renderer.render([curItems[0], curItems[0]]);
      } catch {
        dupKeyThrew = true;
      }
      app.renderer.render(curItems);
    }

    // 6) Same image / two slots => 2 meshes, 1 shared texture
    const sharedTexModel = deepClone(stage0Phase4Raw);
    sharedTexModel.nodes[3].render.slots = { none: null, a: "mark_a", b: "mark_a", c: "disk" };
    await app.loadModelFromData(sharedTexModel, stage0Phase4Url);
    app.stepFrame(0);
    const texCountBefore = app.renderer.getResourceStats().loadedTextureCount;
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 50, 50);
    app.setParameter("panel", "b");
    app.stepFrame(0);
    const mA = app.renderer.getMeshDebugInfo(["mark", "slot", "a"]);
    const mB = app.renderer.getMeshDebugInfo(["mark", "slot", "b"]);
    const texCountDuring = app.renderer.getResourceStats().loadedTextureCount;
    const sameImageTwoSlotsOk =
      Boolean(mA) && Boolean(mB) && mA.mesh !== mB.mesh && mA.texture === mB.texture && texCountBefore === texCountDuring;

    report.P13a = {
      pass:
        sameTargetNoResetOk &&
        meshIdPreservedOk &&
        sameTickOk &&
        threeItemsOk &&
        unrelatedExitUnaffectedOk &&
        exactExpiryReReqOk &&
        dupKeyThrew &&
        sameImageTwoSlotsOk,
      sameTargetNoResetOk,
      meshIdPreservedOk,
      sameTickOk,
      threeItemsOk,
      unrelatedExitUnaffectedOk,
      exactExpiryReReqOk,
      dupKeyThrew,
      sameImageTwoSlotsOk,
    };
    console.log("[QA] P13a:", report.P13a.pass);
  }

  // =========================================================================
  // P13b: 10,000 requests stress test, zero mesh/geometry/buffer leaks, dispose check
  // =========================================================================
  {
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    // Warmup all non-null slots once so every texture uploads to GPU before baseline capture
    for (const s of ["a", "b", "c"]) {
      app.setParameter("panel", s);
      app.stepFrame(0.016);
    }
    app.setParameter("panel", "none");
    app.stepFrame(0.016);
    advanceMs(app, 200, 50);

    const baseline = app.renderer.getResourceStats();
    const choices = ["a", "b", "c", "none"];
    let rng = 123456789;
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    const checkpoints = [];
    let maxItemsSeen = 0;
    let totalRequests = 0;
    let glErrors = 0;

    for (let batch = 1; batch <= 10; batch++) {
      for (let i = 0; i < 1000; i++) {
        const pick = choices[Math.floor(nextRand() * choices.length)];
        const dtMs = 8 + Math.floor(nextRand() * 26); // 8..33ms
        app.setParameter("panel", pick);
        const items = app.stepFrame(dtMs / 1000);
        const markCount = items.filter((it) => it.nodeId === "mark").length;
        if (markCount > maxItemsSeen) maxItemsSeen = markCount;
        totalRequests++;
      }
      // Settle to none + 200ms
      app.setParameter("panel", "none");
      app.stepFrame(0.016);
      advanceMs(app, 200, 50);
      const st = app.renderer.getResourceStats();
      if (st.glError && st.glError !== 0) glErrors++;
      checkpoints.push({
        batch,
        requests: totalRequests,
        liveMeshCount: st.liveMeshCount,
        rootChildCount: st.rootChildCount,
        loadedTextureCount: st.loadedTextureCount,
        pixiManagedBuffers: st.pixiManagedBuffers,
        pixiManagedGeometries: st.pixiManagedGeometries,
        pixiManagedTextures: st.pixiManagedTextures,
        glError: st.glError,
      });
      await new Promise((r) => setTimeout(r, 0));
    }

    const settleLeakZero = checkpoints.every(
      (cp) =>
        cp.liveMeshCount === baseline.liveMeshCount &&
        cp.rootChildCount === baseline.rootChildCount &&
        cp.loadedTextureCount === baseline.loadedTextureCount &&
        cp.pixiManagedBuffers === baseline.pixiManagedBuffers &&
        cp.pixiManagedGeometries === baseline.pixiManagedGeometries &&
        cp.pixiManagedTextures === baseline.pixiManagedTextures &&
        cp.glError === 0
    );

    // Model swap & dispose verification in a temporary iframe
    const temp = await loadIframe(`../index.html?dpr=${dpr}&model=./assets/stage0-phase4/model.json`);
    temp.app.setLoopPaused(true);
    temp.app.setParameter("panel", "a");
    temp.app.stepFrame(0.016);
    await temp.app.loadModel("./assets/pawn-stage2/model.json");
    temp.app.setParameter("handGesture", "wave");
    temp.app.stepFrame(0.016);
    temp.app.renderer.clearModel();
    const afterClear = temp.app.renderer.getResourceStats();
    temp.app.destroy();
    const disposeOk =
      afterClear.liveMeshCount === 0 &&
      afterClear.rootChildCount === 0 &&
      afterClear.loadedTextureCount === 0 &&
      afterClear.glError === 0;
    temp.iframe.remove();

    report.P13b = {
      pass: settleLeakZero && maxItemsSeen <= 3 && glErrors === 0 && disposeOk,
      totalRequests,
      maxMarkItemsSeen: maxItemsSeen,
      baseline: {
        liveMeshCount: baseline.liveMeshCount,
        loadedTextureCount: baseline.loadedTextureCount,
        pixiManagedBuffers: baseline.pixiManagedBuffers,
        pixiManagedGeometries: baseline.pixiManagedGeometries,
        pixiManagedTextures: baseline.pixiManagedTextures,
      },
      firstCheckpoint: checkpoints[0],
      lastCheckpoint: checkpoints[checkpoints.length - 1],
      settleLeakZero,
      disposeOk,
      glErrors,
    };
    console.log("[QA] P13b:", report.P13b.pass);
  }

  // =========================================================================
  // P14: Space & Non-Backflow (§3.2 numerical oracle + spring non-trigger + moving parent)
  // =========================================================================
  {
    // 1) §3.2 Matrix oracle: plate=Rcw(90)*S(2,3), mark=Rcw(30)*S(0.75,1.25), offset=[10,20] => world diff [-60, 20], child diff [0, 0]
    const oracleModel = deepClone(stage0Phase4Raw);
    oracleModel.nodes.find((n) => n.id === "plate").transform.rotation = 90;
    oracleModel.nodes.find((n) => n.id === "plate").transform.scale = [2, 3];
    oracleModel.nodes.find((n) => n.id === "mark").transform.rotation = 30;
    oracleModel.nodes.find((n) => n.id === "mark").transform.scale = [0.75, 1.25];
    oracleModel.nodes.find((n) => n.id === "mark").render.transition = {
      type: "easing",
      enter: { durationMs: 200, easing: "linear", fromOffset: [20, 40], fromOpacity: 0 },
      exit: { durationMs: 160, easing: "linear", toOffset: [0, 0], toOpacity: 0 },
    };

    // Settled control (instant)
    const ctrlModel = deepClone(oracleModel);
    ctrlModel.nodes.find((n) => n.id === "mark").render.transition = { type: "instant" };
    await app.loadModelFromData(ctrlModel, stage0Phase4Url);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    const ctrlMarkMat = app.rigEngine.getWorldMatrix("mark");
    const ctrlRodMat = app.rigEngine.getWorldMatrix("rod");
    const ctrlMarkItem = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    if (!ctrlMarkItem) {
      throw new Error(
        `P14 ctrlMarkItem null! hidden=${app.rigEngine._isHidden} docHidden=${mainFrame.contentDocument.hidden} panel=${app.parameterStore.get("panel")} items=${JSON.stringify(app.rigEngine.getRenderItems().map((x) => x.key))} snap=${JSON.stringify(app.rigEngine.getSlotTransitionSnapshot("mark"))}`
      );
    }
    const ctrlMarkVerts = new Float32Array(ctrlMarkItem.mesh.worldVertices);
    const ctrlRodVerts = new Float32Array(app.rigEngine.getRenderItems().find((i) => i.nodeId === "rod").mesh.worldVertices);

    // Transition test at t=100ms -> offset = [10, 20]
    await app.loadModelFromData(oracleModel, stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 100, 50);
    const transMarkItem = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const transMarkNodeMat = app.rigEngine.getWorldMatrix("mark");
    const transRodMat = app.rigEngine.getWorldMatrix("rod");
    const transRodItem = app.rigEngine.getRenderItems().find((i) => i.nodeId === "rod");

    const v0dx = transMarkItem.mesh.worldVertices[0] - ctrlMarkVerts[0];
    const v0dy = transMarkItem.mesh.worldVertices[1] - ctrlMarkVerts[1];
    const matDiffTx = transMarkItem.worldMatrix.tx - ctrlMarkMat.tx;
    const matDiffTy = transMarkItem.worldMatrix.ty - ctrlMarkMat.ty;
    let maxRodVertDiff = 0;
    for (let i = 0; i < ctrlRodVerts.length; i++) {
      maxRodVertDiff = Math.max(maxRodVertDiff, Math.abs(transRodItem.mesh.worldVertices[i] - ctrlRodVerts[i]));
    }
    const oracleMatrixOk =
      approxEq(matDiffTx, -60, 1e-6) &&
      approxEq(matDiffTy, 20, 1e-6) &&
      approxEq(v0dx, -60, 1e-3) &&
      approxEq(v0dy, 20, 1e-3) &&
      maxMatrixDiff(transMarkNodeMat, ctrlMarkMat) <= 1e-6 &&
      maxMatrixDiff(transRodMat, ctrlRodMat) <= 1e-6 &&
      maxRodVertDiff <= 1e-6;

    // 2) §3.2 Opacity oracle: parent=0.5, mark=0.8, g=0.25 => mark renderAlpha=0.1, child rod worldAlpha=0.4
    const alphaModel = deepClone(oracleModel);
    alphaModel.nodes.find((n) => n.id === "plate").transform.opacity = 0.5;
    alphaModel.nodes.find((n) => n.id === "mark").transform.opacity = 0.8;
    alphaModel.nodes.find((n) => n.id === "rod").transform.opacity = 1.0;
    await app.loadModelFromData(alphaModel, stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 50, 50); // linear 50/200 => g = 0.25
    const aMarkItem = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const aRodItem = app.rigEngine.getRenderItems().find((i) => i.nodeId === "rod");
    const oracleAlphaOk =
      approxEq(aMarkItem.opacity, 0.1, 1e-6) &&
      approxEq(app.rigEngine.getWorldOpacity("mark"), 0.4, 1e-6) &&
      approxEq(app.rigEngine.getWorldOpacity("rod"), 0.4, 1e-6) &&
      approxEq(aRodItem.opacity, 0.4, 1e-6);

    // 3) Stationary parent spring non-trigger during rapid transitions
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    let maxStaticSpringQ = 0;
    let maxStaticSpringV = 0;
    for (const target of ["a", "b", "c", "none", "a", "none"]) {
      app.setParameter("panel", target);
      for (let f = 0; f < 4; f++) {
        app.stepFrame(1 / 60);
        const snap = app.rigEngine.getPhysicsSnapshot();
        maxStaticSpringQ = Math.max(maxStaticSpringQ, Math.abs(snap.rod_turn.q), Math.abs(snap.bead_slide.q));
        maxStaticSpringV = Math.max(maxStaticSpringV, Math.abs(snap.rod_turn.v), Math.abs(snap.bead_slide.v));
      }
    }
    const staticSpringZeroOk = maxStaticSpringQ === 0 && maxStaticSpringV === 0;

    // 4) Moving parent: identical child matrices & physics with vs without slot transitions
    const runParentMotion = async (triggerTransitions) => {
      await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
      app.stepFrame(0);
      for (let f = 1; f <= 30; f++) {
        app.setParameter("shiftX", Math.sin(f * 0.2));
        app.setParameter("tilt", Math.cos(f * 0.15) * 0.5);
        if (triggerTransitions && f % 5 === 0) {
          app.setParameter("panel", ["a", "b", "c", "none"][(f / 5) % 4]);
        }
        app.stepFrame(1 / 60);
      }
      return {
        rodMat: app.rigEngine.getWorldMatrix("rod"),
        markMat: app.rigEngine.getWorldMatrix("mark"),
        phys: app.rigEngine.getPhysicsSnapshot(),
      };
    };
    const mNoTrans = await runParentMotion(false);
    const mWithTrans = await runParentMotion(true);
    const movingParentIdenticalOk =
      maxMatrixDiff(mNoTrans.rodMat, mWithTrans.rodMat) <= 1e-6 &&
      maxMatrixDiff(mNoTrans.markMat, mWithTrans.markMat) <= 1e-6 &&
      approxEq(mNoTrans.phys.rod_turn.q, mWithTrans.phys.rod_turn.q, 1e-6) &&
      approxEq(mNoTrans.phys.rod_turn.v, mWithTrans.phys.rod_turn.v, 1e-6);

    // 5) Viewport switch does not alter compute matrices or transition state
    const beforeVpMat = app.rigEngine.getWorldMatrix("mark");
    const beforeVpClock = app.rigEngine.getTransitionClockMs();
    app.setViewport("full");
    app.setViewport("bust");
    const vpInvariantOk =
      maxMatrixDiff(beforeVpMat, app.rigEngine.getWorldMatrix("mark")) === 0 &&
      app.rigEngine.getTransitionClockMs() === beforeVpClock;

    report.P14 = {
      pass: oracleMatrixOk && oracleAlphaOk && staticSpringZeroOk && movingParentIdenticalOk && vpInvariantOk,
      oracleMatrixDiff: [matDiffTx, matDiffTy],
      oracleVertexDiff: [v0dx, v0dy],
      maxRodVertDiff,
      oracleMatrixOk,
      oracleAlphaObserved: { markRenderAlpha: aMarkItem.opacity, rodWorldAlpha: aRodItem.opacity },
      oracleAlphaOk,
      maxStaticSpringQ,
      maxStaticSpringV,
      staticSpringZeroOk,
      movingParentIdenticalOk,
      vpInvariantOk,
    };
    console.log("[QA] P14:", report.P14.pass);
  }

  // =========================================================================
  // P15a: Large dt clamp, non-finite dt, substep independence, visibility freeze/resume (API part)
  // =========================================================================
  {
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    const clk0 = app.rigEngine.getTransitionClockMs();
    app.stepFrame(2.0); // large dt -> clamped to 50ms
    const clkAfterBig = app.rigEngine.getTransitionClockMs();
    const bigDtClampedOk = approxEq(clkAfterBig - clk0, 50, 1e-6);

    // Non-finite & negative dt -> 0ms
    app.stepFrame(NaN);
    app.stepFrame(Infinity);
    app.stepFrame(-0.5);
    const nonFiniteZeroOk = approxEq(app.rigEngine.getTransitionClockMs(), clkAfterBig, 1e-6);

    // Visibility freeze & resume (no input while hidden)
    const frozenBefore = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const frozenY = frozenBefore.transition.offset[1];
    const frozenG = frozenBefore.transition.g;
    app.setVisibilityHidden(true, "qa-test");
    app.stepFrame(0.05); // hidden -> must not advance
    app.setVisibilityHidden(false, "qa-test"); // resumes with dt=0
    const resumedNoIn = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const resumeNoInputOk =
      approxEq(app.rigEngine.getTransitionClockMs(), clkAfterBig, 1e-6) &&
      approxEq(resumedNoIn.transition.offset[1], frozenY, 1e-6) &&
      approxEq(resumedNoIn.transition.g, frozenG, 1e-6);
    // Subsequent step advances normally (+50ms -> total 100ms -> (5, 0.875))
    app.stepFrame(0.05);
    const afterResumeStep = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const resumeNormalStepOk =
      approxEq(afterResumeStep.transition.offset[1], 5, 1e-6) &&
      approxEq(afterResumeStep.transition.g, 0.875, 1e-6);

    // Visibility freeze & resume WITH multiple external inputs while hidden -> only latest applies at frozen clockMs
    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 50, 50); // t=50ms: a=(16.875, 0.578125)
    app.setVisibilityHidden(true, "qa-test");
    app.setParameter("panel", "b");
    app.setParameter("panel", "c"); // latest valid while hidden
    app.stepFrame(0.05); // still hidden -> frozen!
    const whileHiddenC = findSlotItem(app.rigEngine.getRenderItems(), "mark", "c");
    app.setVisibilityHidden(false, "qa-test"); // resumes with dt=0 at frozen clock=50ms!
    const onResumeItems = app.rigEngine.getRenderItems().filter((i) => i.nodeId === "mark");
    const resA = findSlotItem(onResumeItems, "mark", "a");
    const resB = findSlotItem(onResumeItems, "mark", "b");
    const resC = findSlotItem(onResumeItems, "mark", "c");
    const hiddenLatestOnlyOk =
      whileHiddenC === null &&
      resB === null &&
      Boolean(resA) && resA.transition.state === "exiting" && approxEq(resA.transition.offset[1], 16.875) && approxEq(resA.transition.g, 0.578125) &&
      Boolean(resC) && resC.transition.state === "entering" && approxEq(resC.transition.offset[1], 40) && approxEq(resC.transition.g, 0) &&
      approxEq(app.rigEngine.getTransitionClockMs(), 50, 1e-6);

    report.P15a = {
      pass: bigDtClampedOk && nonFiniteZeroOk && resumeNoInputOk && resumeNormalStepOk && hiddenLatestOnlyOk,
      bigDtDeltaMs: clkAfterBig - clk0,
      bigDtClampedOk,
      nonFiniteZeroOk,
      resumeNoInputOk,
      resumeNormalStepOk,
      hiddenLatestOnlyOk,
      note: "Real Chrome tab-switch visibilityState=hidden (>2s) verified separately in real-tab test",
    };
    console.log("[QA] P15a (deterministic):", report.P15a.pass);
  }

  // =========================================================================
  // P15b: ?editor=1 null-default slot selection, gizmo, 4-path edit, reload, normal overhead = 0
  // =========================================================================
  {
    // 1) Normal URL cold-load zero editor overhead
    const cold = await loadIframe(`../index.html?dpr=${dpr}&model=./assets/pawn-stage2/model.json`);
    const coldDiag = cold.app.getEditorDiagnostics();
    const coldRes = cold.iframe.contentWindow.performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .filter((n) => n.includes("editorPanel") || n.includes("gizmoOverlay") || n.includes("editor.css"));
    const normalZeroOverheadOk =
      !coldDiag.isOpen &&
      !coldDiag.editorModuleLoaded &&
      !coldDiag.hasEditorDom &&
      !coldDiag.hasEditorStylesheet &&
      coldDiag.overlayChildCount === 0 &&
      coldDiag.activeListenerCount === 0 &&
      !coldDiag.pixiTickerStarted &&
      coldRes.length === 0;
    cold.iframe.remove();

    // 2) ?editor=1 workflow on pawn-stage2
    const edFrame = await loadIframe(`../index.html?dpr=${dpr}&model=./assets/pawn-stage2/model.json&editor=1`);
    const edApp = edFrame.app;
    for (let i = 0; i < 100 && !edApp.getEditor(); i++) {
      await new Promise((r) => setTimeout(r, 30));
    }
    edApp.setLoopPaused(true);
    const ed = edApp.getEditor();

    // Switch to preview, start mid-transition (none -> wave -> peace), then enter adjust mode
    ed.setMode("preview");
    edApp.setParameterAuto("breath", false, 0);
    edApp.setParameterAuto("eyeBlink", false, 0);
    edApp.setParameter("handGesture", "wave");
    edApp.stepFrame(0);
    advanceMs(edApp, 50, 50);
    edApp.setParameter("handGesture", "peace");
    edApp.stepFrame(0);
    advanceMs(edApp, 40, 40);
    const midItems = edApp.rigEngine.getRenderItems().filter((i) => i.nodeId === "hand_right");

    // Enter adjust mode -> exiting/entering legs must clear immediately; defaultSlot "none" -> 0 hand_right items
    ed.setMode("adjust");
    const adjustHandItems = edApp.rigEngine.getRenderItems().filter((i) => i.nodeId === "hand_right");
    const clearedOnAdjustOk = midItems.length === 2 && adjustHandItems.length === 0;

    // Select null-default hand_right -> gizmo crosshair + bounds rectangle drawn
    const selectedOk = ed.selectNode("hand_right") && ed.getSelectedNodeId() === "hand_right";
    const gizmoGeom = ed.gizmo.getLastGizmoGeometry();
    const nullSlotGizmoOk =
      selectedOk &&
      Boolean(gizmoGeom) &&
      gizmoGeom.nodeId === "hand_right" &&
      !gizmoGeom.isVirtual &&
      Number.isFinite(gizmoGeom.crosshairScreen.x) &&
      Number.isFinite(gizmoGeom.crosshairScreen.y) &&
      gizmoGeom.boundsCornersScreen.length === 4;

    // Edit position, pivot, zIndex on hand_right + spring damping on hair_front_bend
    const posOk = ed.setNodePosition("hand_right", 12, -8);
    const pivOk = ed.setNodePivot("hand_right", 0.88, 0.96);
    const zOk = ed.setNodeZIndex("hand_right", 620);
    const physOk = ed.setPhysicsParam("hair_front_bend", "damping", 13);

    const exportedObj = ed.exportModelObject();
    const diffs = collectDeepDiffs(edApp.originalModel, exportedObj);
    const allowedDiffPaths = new Set([
      "$.nodes[7].transform.position[0]",
      "$.nodes[7].transform.position[1]",
      "$.nodes[7].pivot[0]",
      "$.nodes[7].pivot[1]",
      "$.nodes[7].zIndex",
      "$.physics[2].params.damping",
    ]);
    const diffsOnlyAllowedOk =
      diffs.length === allowedDiffPaths.size && diffs.every((d) => allowedDiffPaths.has(d.path));

    // Reload exported JSON and switch to read-only preview
    await edApp.loadModelFromData(exportedObj, stage2Url);
    ed.setMode("preview");
    edApp.setParameterAuto("breath", false, 0);
    edApp.setParameterAuto("eyeBlink", false, 0);
    edApp.stepFrame(0.05);
    const preEditNotResumedOk = edApp.rigEngine.getRenderItems().filter((i) => i.nodeId === "hand_right").length === 0;

    // Trigger fresh wave transition in preview -> starts cleanly with edited zIndex=620
    edApp.setParameter("handGesture", "wave");
    edApp.stepFrame(0);
    advanceMs(edApp, 100, 50);
    const freshHand = findSlotItem(edApp.rigEngine.getRenderItems(), "hand_right", "wave");
    const freshTransitionOk =
      Boolean(freshHand) &&
      freshHand.zIndex === 620 &&
      freshHand.transition.state === "entering" &&
      approxEq(freshHand.transition.offset[1], 26 * 0.125, 1e-6);

    edFrame.iframe.remove();

    report.P15b = {
      pass:
        normalZeroOverheadOk &&
        clearedOnAdjustOk &&
        nullSlotGizmoOk &&
        posOk &&
        pivOk &&
        zOk &&
        physOk &&
        diffsOnlyAllowedOk &&
        preEditNotResumedOk &&
        freshTransitionOk,
      normalZeroOverheadOk,
      clearedOnAdjustOk,
      nullSlotGizmoOk,
      diffsCount: diffs.length,
      diffPaths: diffs.map((d) => d.path),
      diffsOnlyAllowedOk,
      preEditNotResumedOk,
      freshTransitionOk,
    };
    console.log("[QA] P15b:", report.P15b.pass);
  }

  // =========================================================================
  // P16: Stage 2 all 6 poses + simultaneous motion + identity hip match + bust<->full
  // =========================================================================
  {
    const runStage2Sequence = async (modelData, baseUrl) => {
      await app.loadModelFromData(deepClone(modelData), baseUrl);
      app.stepFrame(0);
      const gestures = ["wave", "peace", "point", "thumbsup", "fist", "present", "none"];
      const snapshots = [];
      let badTri = 0;
      let nonFinite = 0;
      let maxSettledHandCount = 0;
      let zOrdersOk = true;
      let tSec = 0;

      for (let gIdx = 0; gIdx < gestures.length; gIdx++) {
        const gName = gestures[gIdx];
        app.setParameter("handGesture", gName);
        // Step 360ms (18 frames @ 20ms) with simultaneous headTilt / faceX / faceY / mouthOpen + auto breath/eyeBlink
        for (let f = 0; f < 18; f++) {
          tSec += 0.02;
          app.setParameter("headTilt", Math.sin(tSec * 2.5));
          app.setParameter("faceX", Math.cos(tSec * 2.0));
          app.setParameter("faceY", Math.sin(tSec * 1.7));
          app.setParameter("mouthOpen", (f % 6) < 3 ? 0.8 : 0.1);
          const items = app.stepFrame(0.02);
          const stats = computeTriangleStats(items);
          badTri += stats.badTriangles;
          nonFinite += stats.nonFiniteVerts;
          // Check Z-order monotonically non-decreasing
          for (let k = 1; k < items.length; k++) {
            if (items[k].zIndex < items[k - 1].zIndex) zOrdersOk = false;
          }
          if (f === 4 || f === 17) {
            snapshots.push({
              gesture: gName,
              frame: f,
              keys: items.map((i) => i.key),
              handItems: items
                .filter((i) => i.nodeId === "hand_right")
                .map((i) => ({ slot: i.slotName, state: i.transition.state, offset: i.transition.offset, g: i.transition.g })),
              handMatrix: app.rigEngine.getWorldMatrix("hand_right"),
              faceMatrix: app.rigEngine.getWorldMatrix("face_base"),
              phys: app.rigEngine.getPhysicsSnapshot(),
              pixels: f === 4 && gIdx === 1 ? app.renderer.readFramePixels() : null,
            });
          }
          if (f === 17) {
            const hItems = items.filter((i) => i.nodeId === "hand_right");
            if (gName !== "none") {
              if (hItems.length > maxSettledHandCount) maxSettledHandCount = hItems.length;
            }
          }
        }
      }
      const finalHandItems = app.rigEngine.getRenderItems().filter((i) => i.nodeId === "hand_right");
      const finalBustPixels = app.renderer.readFramePixels();
      return { snapshots, badTri, nonFinite, maxSettledHandCount, zOrdersOk, finalHandCount: finalHandItems.length, finalBustPixels };
    };

    const s2Normal = await runStage2Sequence(stage2Raw, stage2Url);
    const s2Hip = await runStage2Sequence(stage2HipRaw, stage2HipUrl);

    let hipOrderMatch = true;
    let hipMaxMatDiff = 0;
    let hipMidPixelCmp = { equal: false, maxDiff: Infinity, diffPixels: -1 };
    for (let i = 0; i < s2Normal.snapshots.length; i++) {
      const a = s2Normal.snapshots[i];
      const b = s2Hip.snapshots[i];
      if (JSON.stringify(a.keys) !== JSON.stringify(b.keys)) hipOrderMatch = false;
      hipMaxMatDiff = Math.max(
        hipMaxMatDiff,
        maxMatrixDiff(a.handMatrix, b.handMatrix),
        maxMatrixDiff(a.faceMatrix, b.faceMatrix)
      );
      if (a.pixels && b.pixels) {
        hipMidPixelCmp = comparePixelBuffers(a.pixels, b.pixels, 0);
      }
    }
    const hipFinalPixelCmp = comparePixelBuffers(s2Normal.finalBustPixels, s2Hip.finalBustPixels, 0);

    // Full viewport comparison between normal & hip-test while gesture="wave" settled
    await app.loadModelFromData(deepClone(stage2Raw), stage2Url);
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.setParameter("handGesture", "wave");
    app.stepFrame(0);
    advanceMs(app, 200);
    const bustBefore = app.renderer.readFramePixels();
    const matBeforeVp = app.rigEngine.getWorldMatrix("hand_right");
    app.setViewport("full");
    const fullNormalPx = app.renderer.readFramePixels();
    app.setViewport("bust");
    const bustAfter = app.renderer.readFramePixels();
    const bustRoundTripCmp = comparePixelBuffers(bustBefore, bustAfter, 0);
    const bustMatInvariant = maxMatrixDiff(matBeforeVp, app.rigEngine.getWorldMatrix("hand_right")) === 0;

    await app.loadModelFromData(deepClone(stage2HipRaw), stage2HipUrl);
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.setParameter("handGesture", "wave");
    app.stepFrame(0);
    advanceMs(app, 200);
    app.setViewport("full");
    const fullHipPx = app.renderer.readFramePixels();
    const hipFullPixelCmp = comparePixelBuffers(fullNormalPx, fullHipPx, 0);

    report.P16 = {
      pass:
        s2Normal.badTri === 0 &&
        s2Normal.nonFinite === 0 &&
        s2Normal.maxSettledHandCount === 1 &&
        s2Normal.zOrdersOk &&
        s2Normal.finalHandCount === 0 &&
        hipOrderMatch &&
        hipMaxMatDiff <= 1e-6 &&
        hipMidPixelCmp.equal &&
        hipFinalPixelCmp.equal &&
        hipFullPixelCmp.equal &&
        bustRoundTripCmp.equal &&
        bustMatInvariant,
      badTriangles: s2Normal.badTri,
      nonFiniteVerts: s2Normal.nonFinite,
      maxSettledHandCount: s2Normal.maxSettledHandCount,
      finalHandCountAfterNone: s2Normal.finalHandCount,
      zOrdersOk: s2Normal.zOrdersOk,
      hipOrderMatch,
      hipMaxMatDiff,
      hipMidPixelCmp,
      hipFinalPixelCmp,
      hipFullPixelCmp,
      bustRoundTripCmp,
      bustMatInvariant,
    };
    console.log("[QA] P16:", report.P16.pass);
  }

  // =========================================================================
  // P17: Unmodified legacy loads, rename genericity, single root, SW/manifest = 0
  // =========================================================================
  {
    const legacyUrls = [
      "./assets/stage0-dummy/model.json",
      "./assets/stage0-phase2/model.json",
      "./assets/pawn-stage1/model.json",
    ];
    let allLegacyLoaded = true;
    for (const url of legacyUrls) {
      try {
        await app.loadModel(url);
        app.stepFrame(1 / 60);
      } catch {
        allLegacyLoaded = false;
      }
    }
    // Stage 0.5 uses placeholder parts/avatar.png; verify unmodified schema + qa/stage05_dummy.png (same as phase2-verify)
    try {
      const s05Url = new URL("../assets/stage05-single/model.json", window.location.href).href;
      const s05Raw = await fetch(s05Url).then((r) => r.json());
      s05Raw.assets.art.path = "../../qa/stage05_dummy.png";
      await app.loadModelFromData(s05Raw, s05Url);
      app.stepFrame(1 / 60);
    } catch {
      allLegacyLoaded = false;
    }

    // Existing instant path: switch tick <= 1 item
    await app.loadModel("./assets/pawn-stage1/model.json");
    app.setParameterAuto("eyeBlink", false, 0);
    app.stepFrame(0);
    app.setParameter("eyeBlink", 1);
    app.stepFrame(0.016);
    const instantEyeCount = app.rigEngine.getRenderItems().filter((i) => i.nodeId === "eyes").length;
    const instantPathOk = instantEyeCount === 1;

    // Rename genericity test: rename node/param/asset/slot IDs in stage0-phase4
    const renamed = deepClone(stage0Phase4Raw);
    renamed.parameters[3].id = "selector_x";
    renamed.parameters[3].values = ["off", "s1", "s2", "s3"];
    renamed.parameters[3].default = "off";
    renamed.assets.tex_one = renamed.assets.mark_a;
    renamed.assets.tex_two = renamed.assets.mark_b;
    renamed.assets.tex_three = renamed.assets.disk;
    delete renamed.assets.mark_a;
    delete renamed.assets.mark_b;
    // keep disk for disk node
    const mNode = renamed.nodes.find((n) => n.id === "mark");
    mNode.id = "widget_z";
    mNode.render.defaultSlot = "off";
    mNode.render.slots = { off: null, s1: "tex_one", s2: "tex_two", s3: "tex_three" };
    renamed.nodes.find((n) => n.id === "rod").parent = "widget_z";
    renamed.bindings[3].param = "selector_x";
    renamed.bindings[3].target = "widget_z";

    await app.loadModelFromData(deepClone(stage0Phase4Raw), stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("panel", "a");
    app.stepFrame(0);
    advanceMs(app, 50, 50);
    app.setParameter("panel", "b");
    app.stepFrame(0);
    advanceMs(app, 40, 40);
    const origPx = app.renderer.readFramePixels();
    const origA = findSlotItem(app.rigEngine.getRenderItems(), "mark", "a");
    const origB = findSlotItem(app.rigEngine.getRenderItems(), "mark", "b");

    await app.loadModelFromData(renamed, stage0Phase4Url);
    app.stepFrame(0);
    app.setParameter("selector_x", "s1");
    app.stepFrame(0);
    advanceMs(app, 50, 50);
    app.setParameter("selector_x", "s2");
    app.stepFrame(0);
    advanceMs(app, 40, 40);
    const renPx = app.renderer.readFramePixels();
    const renA = findSlotItem(app.rigEngine.getRenderItems(), "widget_z", "s1");
    const renB = findSlotItem(app.rigEngine.getRenderItems(), "widget_z", "s2");
    const renamePxCmp = comparePixelBuffers(origPx, renPx, 0);
    const renameOk =
      renamePxCmp.equal &&
      approxEq(origA.transition.offset[1], renA.transition.offset[1]) &&
      approxEq(origA.transition.g, renA.transition.g) &&
      approxEq(origB.transition.offset[1], renB.transition.offset[1]) &&
      approxEq(origB.transition.g, renB.transition.g);

    const sceneFinal = app.renderer.getSceneStructure();
    const swRegs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    const manifestLinks = mainFrame.contentDocument.querySelectorAll('link[rel="manifest"]').length;
    const archOk =
      sceneFinal.allDirectChildrenOfSingleRoot &&
      sceneFinal.nestedChildrenCount === 0 &&
      swRegs.length === 0 &&
      manifestLinks === 0;

    report.P17 = {
      pass: allLegacyLoaded && instantPathOk && renameOk && archOk,
      allLegacyLoaded,
      instantPathOk,
      renameOk,
      renamePxCmp,
      singleRootFlat: sceneFinal.allDirectChildrenOfSingleRoot,
      nestedChildrenCount: sceneFinal.nestedChildrenCount,
      swRegistrations: swRegs.length,
      manifestLinks,
    };
    console.log("[QA] P17:", report.P17.pass);
  }

  const keys = ["P12a", "P12b", "P13a", "P13b", "P14", "P15a", "P15b", "P16", "P17"];
  const allPass = keys.every((k) => report[k] && report[k].pass === true);
  report.ALL_PASS = allPass;

  window.__phase4Report = report;
  summaryEl.textContent = allPass
    ? `ALL PHASE 4 CHECKS PASSED (P12a〜P17, DPR=${dpr})`
    : `SOME PHASE 4 CHECKS FAILED (DPR=${dpr})`;
  summaryEl.className = allPass ? "pass" : "fail";
  outputEl.textContent = JSON.stringify(report, null, 2);
}

runSuite().catch((err) => {
  window.__phase4Report = {
    ...(window.__phase4PartialReport || {}),
    ALL_PASS: false,
    error: err instanceof Error ? err.stack || err.message : String(err),
  };
  summaryEl.textContent = `PHASE 4 QA ERROR: ${err instanceof Error ? err.message : String(err)}`;
  summaryEl.className = "fail";
  outputEl.textContent = JSON.stringify(window.__phase4Report, null, 2);
});
