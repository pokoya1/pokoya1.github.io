import { transformPoint } from "../src/core/math2d.js";

const summaryEl = document.getElementById("summary");
const outputEl = document.getElementById("output");
const frame = /** @type {HTMLIFrameElement} */ (document.getElementById("app-frame"));

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function approxEq(a, b, tol) {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;
}

function dist2D(x1, y1, x2, y2) {
  return Math.hypot(x1 - x2, y1 - y2);
}

async function waitForApp(iframe) {
  for (let i = 0; i < 200; i++) {
    const win = iframe.contentWindow;
    if (win && win.__modularAvatarApp && win.__modularAvatarApp.rigEngine) {
      return win.__modularAvatarApp;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("Timed out waiting for ModularAvatarApp in iframe");
}

async function loadImagePixels(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, c.width, c.height);
      resolve({ width: c.width, height: c.height, data: imgData.data });
    };
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

function comparePixelBuffers(a, b, channelTol = 2) {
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

function computeTriangleAreas(verts, indices) {
  const areas = [];
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 2;
    const i1 = indices[i + 1] * 2;
    const i2 = indices[i + 2] * 2;
    const x0 = verts[i0], y0 = verts[i0 + 1];
    const x1 = verts[i1], y1 = verts[i1 + 1];
    const x2 = verts[i2], y2 = verts[i2 + 1];
    // Signed area * 2 in Y-down coordinates: (p1 - p0) x (p2 - p0)
    const cross = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    areas.push(cross * 0.5);
  }
  return areas;
}

function advanceControllerScenario(app, dtSequence, sampleTimes) {
  // Advance deterministically from t=0 across exact target sample times by splitting only when needed
  // OR collect samples at exact timestamps while stepping with the given dtSequence.
  // For exact comparison across 30/60/120fps and jitter, step along dtSequence and check exact timestamps
  // plus evaluate at exact target instants by splitting the crossing frame into (tTarget - cur) + remainder.
  const sortedSamples = [...sampleTimes].sort((a, b) => a - b);
  const results = new Map();
  let curT = 0;
  let seqIdx = 0;
  let sIdx = 0;

  // Record t=0 if requested
  while (sIdx < sortedSamples.length && Math.abs(sortedSamples[sIdx] - curT) <= 1e-12) {
    results.set(sortedSamples[sIdx], {
      breath: app.parameterStore.get("breath"),
      mark: app.parameterStore.get("mark"),
      controllers: app.getControllersSnapshot(),
    });
    sIdx++;
  }

  const maxT = sortedSamples[sortedSamples.length - 1] + 0.05;
  while (curT < maxT && seqIdx < 50000) {
    const baseDt = dtSequence[seqIdx % dtSequence.length];
    seqIdx++;
    let remaining = baseDt;

    while (sIdx < sortedSamples.length && curT + remaining + 1e-12 >= sortedSamples[sIdx]) {
      const targetT = sortedSamples[sIdx];
      const delta = Math.max(0, targetT - curT);
      if (delta > 0) {
        app.stepFrame(delta);
        curT += delta;
        remaining = Math.max(0, remaining - delta);
      }
      results.set(targetT, {
        breath: app.parameterStore.get("breath"),
        mark: app.parameterStore.get("mark"),
        controllers: app.getControllersSnapshot(),
      });
      sIdx++;
    }

    if (remaining > 1e-12) {
      app.stepFrame(remaining);
      curT += remaining;
    }
  }

  return { results, finalSnapshot: app.getControllersSnapshot() };
}

async function runSuite() {
  const app = await waitForApp(frame);
  app.setLoopPaused(true);

  const expected = await (await fetch("./expected.json")).json();
  const phase2ModelRaw = await (await fetch("../assets/stage0-phase2/model.json")).json();
  const stage0ModelRaw = await (await fetch("../assets/stage0-dummy/model.json")).json();
  const stage0HipRaw = await (await fetch("../assets/stage0-dummy/model.hip-test.json")).json();
  const stage05ModelRaw = await (await fetch("../assets/stage05-single/model.json")).json();
  const phase2BaseUrl = new URL("../assets/stage0-phase2/model.json", window.location.href).href;
  const stage0BaseUrl = new URL("../assets/stage0-dummy/model.json", window.location.href).href;

  const report = {};

  // =========================================================================
  // P6a: Neutral match, parent TRS + mesh.bounds, exact vertex & pivot coords
  // =========================================================================
  {
    // 1) Verify neutral rod matches original rod.png pixel-for-pixel
    const rodOnlyModel = deepClone(phase2ModelRaw);
    rodOnlyModel.nodes = rodOnlyModel.nodes.filter((n) => n.id === "upper_body" || n.id === "plate" || n.id === "rod");
    rodOnlyModel.nodes.find((n) => n.id === "plate").render = null;
    rodOnlyModel.bindings = rodOnlyModel.bindings.filter((b) => ["plate", "rod"].includes(b.target));
    rodOnlyModel.controllers = [];
    await app.loadModelFromData(rodOnlyModel, phase2BaseUrl);
    app.stepFrame(0);
    const neutralFrame = app.renderer.readFramePixels();
    const rodPng = await loadImagePixels("../assets/stage0-phase2/parts/rod.png");
    const neutralCmp = comparePixelBuffers(neutralFrame, rodPng, 2);

    // 2) Load full stage0-phase2 model, turn off auto controllers, apply P6 inputs
    await app.loadModel("./assets/stage0-phase2/model.json");
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("mark", false, 0);
    app.stepFrame(0);

    const neutralItems = app.rigEngine.getRenderItems();
    const neutralRod = neutralItems.find((it) => it.nodeId === "rod");
    const vIdx = 3 * (neutralRod.mesh.cols + 1) + 2; // (i=2, j=3) -> 17
    const uvBefore = [neutralRod.mesh.uvs[vIdx * 2], neutralRod.mesh.uvs[vIdx * 2 + 1]];

    app.setParameters(expected.P6.inputs);
    app.stepFrame(0);

    const items = app.rigEngine.getRenderItems();
    const rodItem = items.find((it) => it.nodeId === "rod");
    const uvAfter = [rodItem.mesh.uvs[vIdx * 2], rodItem.mesh.uvs[vIdx * 2 + 1]];
    const defPt = [
      rodItem.mesh.deformedLocalVertices[vIdx * 2],
      rodItem.mesh.deformedLocalVertices[vIdx * 2 + 1],
    ];
    const worldPt = [
      rodItem.mesh.worldVertices[vIdx * 2],
      rodItem.mesh.worldVertices[vIdx * 2 + 1],
    ];
    const rodPivotPx = app.rigEngine.getNodePivotPx("rod");
    const rodWorldMat = app.rigEngine.getWorldMatrix("rod");
    const pivotWorld = transformPoint(rodWorldMat, rodPivotPx.x, rodPivotPx.y);
    const pixiDebug = app.renderer.getMeshDebugInfo("rod");

    const uvErr = Math.max(
      Math.abs(uvAfter[0] - expected.P6.vertexUV[0]),
      Math.abs(uvAfter[1] - expected.P6.vertexUV[1]),
      Math.abs(uvBefore[0] - uvAfter[0]),
      Math.abs(uvBefore[1] - uvAfter[1])
    );
    const defErr = dist2D(defPt[0], defPt[1], expected.P6.vertexDeformedImagePx[0], expected.P6.vertexDeformedImagePx[1]);
    const worldErr = dist2D(worldPt[0], worldPt[1], expected.P6.vertexWorldPx[0], expected.P6.vertexWorldPx[1]);
    const pivotErr = dist2D(pivotWorld.x, pivotWorld.y, expected.P6.pivotWorldPx[0], expected.P6.pivotWorldPx[1]);

    const pass =
      neutralCmp.equal &&
      rodItem.mesh.vertexCount === expected.P6.vertexCount &&
      rodItem.mesh.triangleCount === expected.P6.triangleCount &&
      uvErr <= expected.P6.uvTolerance &&
      defErr <= expected.P6.coordinateTolerancePx &&
      worldErr <= expected.P6.coordinateTolerancePx &&
      pivotErr <= expected.P6.coordinateTolerancePx &&
      pixiDebug.localTransformIsIdentity === true;

    report.P6a = {
      pass,
      neutralRodMatchesPng: neutralCmp,
      vertexCount: rodItem.mesh.vertexCount,
      triangleCount: rodItem.mesh.triangleCount,
      uvAfter,
      uvErr,
      deformedLocalPt: defPt,
      deformedErrPx: defErr,
      worldPt,
      worldErrPx: worldErr,
      pivotWorld: [pivotWorld.x, pivotWorld.y],
      pivotErrPx: pivotErr,
      pixiLocalTransformIsIdentity: pixiDebug.localTransformIsIdentity,
    };
    console.log("[QA] P6a done:", report.P6a.pass);
  }

  // =========================================================================
  // P6b: Root seam under max sway, 16-sign saturation area check, bounds omit vs full, invalid rejections
  // =========================================================================
  {
    // 1) Root seam check: perspective=0, sway at +/- max under parent TRS
    await app.loadModel("./assets/stage0-phase2/model.json");
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("mark", false, 0);
    let maxSeamErr = 0;
    for (const bx of [-1, 1]) {
      for (const by of [-1, 1]) {
        app.setParameters({
          shiftX: 0.5,
          shiftY: -0.5,
          tilt: 2 / 3,
          stretch: 1,
          perspX: 0,
          perspY: 0,
          bendX: bx,
          bendY: by,
        });
        app.stepFrame(0);
        const rodItem = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
        const plateMat = app.rigEngine.getWorldMatrix("plate");
        // Top row j=0 (i=0..4) lies on y=268 == pivot.y == anchorY -> t=0, zero local displacement
        for (let i = 0; i <= rodItem.mesh.cols; i++) {
          const qx = 272 + (56 * i) / 4;
          const qy = 268;
          const expectedWorld = transformPoint(plateMat, qx, qy);
          const wx = rodItem.mesh.worldVertices[i * 2];
          const wy = rodItem.mesh.worldVertices[i * 2 + 1];
          const err = dist2D(wx, wy, expectedWorld.x, expectedWorld.y);
          if (err > maxSeamErr) maxSeamErr = err;
        }
      }
    }

    // 2) 16-sign saturation test (exceeding safety limits to verify clamping & sign preservation & area > 0)
    const satModel = deepClone(phase2ModelRaw);
    satModel.controllers = [];
    for (const b of satModel.bindings) {
      if (b.property === "mesh.perspectiveX" || b.property === "mesh.perspectiveY") {
        b.map.outMin = -0.8;
        b.map.outMax = 0.8;
      } else if (b.property === "mesh.swayX") {
        b.map.outMin = -40;
        b.map.outMax = 40;
      } else if (b.property === "mesh.swayY") {
        b.map.outMin = -60;
        b.map.outMax = 60;
      }
    }
    await app.loadModelFromData(satModel, phase2BaseUrl);
    app.stepFrame(0);
    const meta = app.rigEngine.getNodeMeshMeta("rod");
    const neutralRod = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
    const baseAreas = computeTriangleAreas(neutralRod.mesh.deformedLocalVertices, neutralRod.mesh.indices);

    let minAreaRatio = Infinity;
    let nonFiniteCount = 0;
    let invertedCount = 0;
    let clampSignOk = true;
    const signs = [-1, 1];
    for (const px of signs) {
      for (const py of signs) {
        for (const sx of signs) {
          for (const sy of signs) {
            app.setParameters({ perspX: px, perspY: py, bendX: sx, bendY: sy });
            app.stepFrame(0);
            const rodItem = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
            const ap = rodItem.mesh.appliedParams;
            if (
              !approxEq(ap.perspectiveX, px * meta.maxPerspective, 1e-9) ||
              !approxEq(ap.perspectiveY, py * meta.maxPerspective, 1e-9) ||
              !approxEq(ap.swayX, sx * meta.maxSwayX, 1e-9) ||
              !approxEq(ap.swayY, sy * meta.maxSwayY, 1e-9)
            ) {
              clampSignOk = false;
            }
            for (const val of rodItem.mesh.worldVertices) {
              if (!Number.isFinite(val)) nonFiniteCount++;
            }
            const areas = computeTriangleAreas(rodItem.mesh.deformedLocalVertices, rodItem.mesh.indices);
            for (let t = 0; t < areas.length; t++) {
              if (!Number.isFinite(areas[t]) || areas[t] <= 0) invertedCount++;
              const ratio = areas[t] / baseAreas[t];
              if (ratio < minAreaRatio) minAreaRatio = ratio;
            }
          }
        }
      }
    }

    // 3) bounds omitted vs explicit [0, 0, 512, 512]
    const omitModel = deepClone(phase2ModelRaw);
    omitModel.controllers = [];
    delete omitModel.nodes.find((n) => n.id === "rod").mesh.bounds;
    await app.loadModelFromData(omitModel, phase2BaseUrl);
    app.setParameters(expected.P6.inputs);
    app.stepFrame(0);
    const omitRod = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
    const omitVerts = new Float32Array(omitRod.mesh.worldVertices);
    const omitUvs = new Float32Array(omitRod.mesh.uvs);
    const omitFrame = app.renderer.readFramePixels();

    const fullModel = deepClone(phase2ModelRaw);
    fullModel.controllers = [];
    fullModel.nodes.find((n) => n.id === "rod").mesh.bounds = [0, 0, 512, 512];
    await app.loadModelFromData(fullModel, phase2BaseUrl);
    app.setParameters(expected.P6.inputs);
    app.stepFrame(0);
    const fullRod = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
    let maxOmitFullVertDiff = 0;
    for (let i = 0; i < omitVerts.length; i++) {
      maxOmitFullVertDiff = Math.max(maxOmitFullVertDiff, Math.abs(omitVerts[i] - fullRod.mesh.worldVertices[i]));
    }
    let maxOmitFullUvDiff = 0;
    for (let i = 0; i < omitUvs.length; i++) {
      maxOmitFullUvDiff = Math.max(maxOmitFullUvDiff, Math.abs(omitUvs[i] - fullRod.mesh.uvs[i]));
    }
    const omitFullPixCmp = comparePixelBuffers(omitFrame, app.renderer.readFramePixels(), 0);

    // 4) Invalid bounds / grid divisions / virtual mesh / non-mesh bindings & physics
    const invalidCases = [
      {
        name: "bounds_negative_origin",
        mutate: (m) => { m.nodes.find((n) => n.id === "rod").mesh.bounds = [-1, 0, 56, 132]; },
        expectPath: "mesh.bounds",
      },
      {
        name: "bounds_zero_width",
        mutate: (m) => { m.nodes.find((n) => n.id === "rod").mesh.bounds = [0, 0, 0, 132]; },
        expectPath: "mesh.bounds",
      },
      {
        name: "bounds_overflow_image",
        mutate: (m) => { m.nodes.find((n) => n.id === "rod").mesh.bounds = [480, 268, 56, 132]; },
        expectPath: "mesh.bounds",
      },
      {
        name: "cols_33",
        mutate: (m) => { m.nodes.find((n) => n.id === "rod").mesh.cols = 33; },
        expectPath: "mesh.cols",
      },
      {
        name: "rows_float",
        mutate: (m) => { m.nodes.find((n) => n.id === "rod").mesh.rows = 2.5; },
        expectPath: "mesh.rows",
      },
      {
        name: "virtual_node_mesh",
        mutate: (m) => { m.nodes.find((n) => n.id === "upper_body").mesh = { cols: 2, rows: 2 }; },
        expectPath: "mesh",
      },
      {
        name: "binding_mesh_on_non_mesh_node",
        mutate: (m) => {
          m.bindings.push({
            param: "perspX",
            target: "plate",
            property: "mesh.perspectiveX",
            mode: "add",
            map: { inMin: -1, inMax: 1, outMin: -0.1, outMax: 0.1 },
          });
        },
        expectPath: "bindings",
      },
      {
        name: "physics_mesh_on_non_mesh_node",
        mutate: (m) => {
          m.physics.push({
            id: "bad_sway",
            target: "plate",
            property: "mesh.swayX",
            source: "parentVelocity",
            params: { stiffness: 100, damping: 10, mass: 1, inputScale: 0.1, maxOutput: 10 },
          });
        },
        expectPath: "physics",
      },
    ];

    const invalidResults = {};
    let allInvalidRejected = true;
    for (const tc of invalidCases) {
      const m = deepClone(phase2ModelRaw);
      tc.mutate(m);
      let rejected = false;
      let errMsg = "";
      try {
        await app.loadModelFromData(m, phase2BaseUrl);
      } catch (err) {
        rejected = true;
        errMsg = err.message;
      }
      const sceneAfter = app.renderer.getSceneStructure();
      const cleanCanvas = sceneAfter.flatChildIds.length === 0;
      const hasPath = errMsg.includes(tc.expectPath);
      const ok = rejected && cleanCanvas && hasPath;
      if (!ok) allInvalidRejected = false;
      invalidResults[tc.name] = { rejected, cleanCanvas, hasPath, errMsg: errMsg.split("\n")[1] || errMsg };
    }

    const pass =
      maxSeamErr <= 0.01 &&
      clampSignOk &&
      nonFiniteCount === 0 &&
      invertedCount === 0 &&
      minAreaRatio > 0 &&
      maxOmitFullVertDiff === 0 &&
      maxOmitFullUvDiff === 0 &&
      omitFullPixCmp.equal &&
      allInvalidRejected;

    report.P6b = {
      pass,
      maxSeamErrPx: maxSeamErr,
      saturation16: { clampSignOk, minAreaRatio, nonFiniteCount, invertedCount },
      boundsOmitVsFull: {
        maxVertDiff: maxOmitFullVertDiff,
        maxUvDiff: maxOmitFullUvDiff,
        pixelEqual: omitFullPixCmp.equal,
      },
      invalidRejections: invalidResults,
    };
    console.log("[QA] P6b done:", report.P6b.pass);
  }

  // =========================================================================
  // P6 Additional Control: Trimmed rod PNG (56x132 at [272, 268], pivot [26/56, 0], bounds omitted)
  // =========================================================================
  {
    const origModel = deepClone(phase2ModelRaw);
    origModel.controllers = [];
    await app.loadModelFromData(origModel, phase2BaseUrl);
    app.setParameters(expected.P6.inputs);
    app.stepFrame(0);
    const origRod = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
    const origVerts = new Float32Array(origRod.mesh.worldVertices);
    const origUvs = new Float32Array(origRod.mesh.uvs);
    const origFrame = app.renderer.readFramePixels();

    const trimModel = deepClone(phase2ModelRaw);
    trimModel.controllers = [];
    trimModel.assets.rod.path = "../../qa/rod_trimmed.png";
    const trimRodNode = trimModel.nodes.find((n) => n.id === "rod");
    trimRodNode.transform.position = [272, 268];
    trimRodNode.pivot = [26 / 56, 0];
    delete trimRodNode.mesh.bounds;

    await app.loadModelFromData(trimModel, phase2BaseUrl);
    app.setParameters(expected.P6.inputs);
    app.stepFrame(0);
    const trimRod = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
    const trimFrame = app.renderer.readFramePixels();

    let maxVertDiff = 0;
    for (let i = 0; i < origVerts.length; i += 2) {
      const d = dist2D(origVerts[i], origVerts[i + 1], trimRod.mesh.worldVertices[i], trimRod.mesh.worldVertices[i + 1]);
      if (d > maxVertDiff) maxVertDiff = d;
    }

    const vIdx = 17; // (i=2, j=3) -> trimmed UV should be (0.5, 0.5)
    const trimUvCenter = [trimRod.mesh.uvs[vIdx * 2], trimRod.mesh.uvs[vIdx * 2 + 1]];
    const uvChangedToTrimSpace = approxEq(trimUvCenter[0], 0.5, 1e-6) && approxEq(trimUvCenter[1], 0.5, 1e-6) && trimUvCenter[0] !== origUvs[vIdx * 2];

    // Compare RGBA colors at corresponding deformed world sample points along the rod interior
    const sampleVertIndices = [7, 12, 17, 22, 27]; // column i=2 (center of rod), rows j=1..5
    const samplePointColors = [];
    let allSampleColorsMatch = true;
    for (const idx of sampleVertIndices) {
      const wx = Math.round(origVerts[idx * 2]);
      const wy = Math.round(origVerts[idx * 2 + 1]);
      const off = (wy * origFrame.width + wx) * 4;
      const cOrig = [origFrame.data[off], origFrame.data[off + 1], origFrame.data[off + 2], origFrame.data[off + 3]];
      const cTrim = [trimFrame.data[off], trimFrame.data[off + 1], trimFrame.data[off + 2], trimFrame.data[off + 3]];
      const diff = Math.max(
        Math.abs(cOrig[0] - cTrim[0]),
        Math.abs(cOrig[1] - cTrim[1]),
        Math.abs(cOrig[2] - cTrim[2]),
        Math.abs(cOrig[3] - cTrim[3])
      );
      if (diff > 2) allSampleColorsMatch = false;
      samplePointColors.push({ vIdx: idx, screenPx: [wx, wy], cOrig, cTrim, maxChannelDiff: diff });
    }

    const pixCmp = comparePixelBuffers(origFrame, trimFrame, 2);

    const pass = maxVertDiff <= 0.01 && uvChangedToTrimSpace && allSampleColorsMatch;
    report.P6_trim = {
      pass,
      maxWorldVertexDiffPx: maxVertDiff,
      origCenterUV: [origUvs[vIdx * 2], origUvs[vIdx * 2 + 1]],
      trimmedCenterUV: trimUvCenter,
      uvChangedToTrimSpace,
      allSampleColorsMatch,
      samplePointColors,
      fullFramePixelComparison: pixCmp,
    };
    console.log("[QA] P6_trim done:", report.P6_trim.pass);
  }

  // =========================================================================
  // P6c: Spring mesh.swayX + 30s repeat buffer/identity reuse
  // =========================================================================
  {
    const springModel = deepClone(phase2ModelRaw);
    springModel.controllers = [];
    springModel.physics.push({
      id: "rod_sway_spring",
      target: "rod",
      property: "mesh.swayX",
      source: "parentVelocity",
      params: { stiffness: 110, damping: 9, mass: 1, inputScale: 0.11, maxOutput: 24 },
    });

    await app.loadModelFromData(springModel, phase2BaseUrl);
    app.stepFrame(0);

    const meta = app.rigEngine.getNodeMeshMeta("rod");
    const initDebug = app.renderer.getMeshDebugInfo("rod");
    const initScene = app.renderer.getSceneStructure();

    // Ramp parent X by +48px (shiftX 0 -> 0.75) over 0.2s, then stop and settle for 2.5s
    const dt = 1 / 60;
    let minInitialQ = 0;
    let maxAbsAppliedSway = 0;
    let maxPivotDrift = 0;
    let identityPreserved = true;

    const checkInvariants = () => {
      const rodItem = app.rigEngine.getRenderItems().find((it) => it.nodeId === "rod");
      const ap = rodItem.mesh.appliedParams;
      maxAbsAppliedSway = Math.max(maxAbsAppliedSway, Math.abs(ap.swayX));

      const rodPivotPx = app.rigEngine.getNodePivotPx("rod");
      const plateMat = app.rigEngine.getWorldMatrix("plate");
      const expectedPivotWorld = transformPoint(plateMat, rodPivotPx.x, rodPivotPx.y);
      const rodMat = app.rigEngine.getWorldMatrix("rod");
      const actualPivotWorld = transformPoint(rodMat, rodPivotPx.x, rodPivotPx.y);
      maxPivotDrift = Math.max(
        maxPivotDrift,
        dist2D(expectedPivotWorld.x, expectedPivotWorld.y, actualPivotWorld.x, actualPivotWorld.y)
      );

      const curDebug = app.renderer.getMeshDebugInfo("rod");
      if (
        curDebug.mesh !== initDebug.mesh ||
        curDebug.uvBuffer !== initDebug.uvBuffer ||
        curDebug.uvData !== initDebug.uvData ||
        curDebug.indexBuffer !== initDebug.indexBuffer ||
        curDebug.indexData !== initDebug.indexData ||
        curDebug.texture !== initDebug.texture
      ) {
        identityPreserved = false;
      }
    };

    // 1) Ramp 0.2s (12 frames)
    for (let f = 1; f <= 12; f++) {
      const targetShiftX = 0.75 * (f / 12);
      app.setParameter("shiftX", targetShiftX);
      app.stepFrame(dt);
      const snap = app.rigEngine.getPhysicsSnapshot();
      if (snap.rod_sway_spring.q < minInitialQ) minInitialQ = snap.rod_sway_spring.q;
      checkInvariants();
    }

    // 2) Hold at +48px and settle for 3s (180 frames)
    for (let f = 0; f < 180; f++) {
      app.stepFrame(dt);
      checkInvariants();
    }
    const settledQ = app.rigEngine.getPhysicsSnapshot().rod_sway_spring.q;

    // 3) 30-second repeat loop (1800 frames @ 60fps)
    for (let f = 0; f < 1800; f++) {
      const phase = (f % 120) / 120;
      const sx = phase < 0.2 ? 0.75 * (phase / 0.2) : phase < 0.6 ? 0.75 : 0.75 * (1 - (phase - 0.6) / 0.4);
      app.setParameter("shiftX", sx);
      app.stepFrame(dt);
      if (f % 60 === 0 || f === 1799) checkInvariants();
    }

    const finalScene = app.renderer.getSceneStructure();
    const zeroNewAllocations =
      finalScene.meshCreationCount === initScene.meshCreationCount &&
      finalScene.textureCreationCount === initScene.textureCreationCount;

    const pass =
      minInitialQ < -1.0 &&
      Math.abs(settledQ) < 0.05 &&
      maxAbsAppliedSway <= meta.maxSwayX + 1e-9 &&
      maxPivotDrift <= 1e-6 &&
      identityPreserved &&
      zeroNewAllocations;

    report.P6c = {
      pass,
      minInitialNegativeSwayPx: minInitialQ,
      settledResidualQ: settledQ,
      maxAbsAppliedSwayX: maxAbsAppliedSway,
      maxAllowedSwayX: meta.maxSwayX,
      maxPivotDriftPx: maxPivotDrift,
      identityPreserved,
      zeroNewAllocations,
      meshCreationCountDelta: finalScene.meshCreationCount - initScene.meshCreationCount,
      textureCreationCountDelta: finalScene.textureCreationCount - initScene.textureCreationCount,
    };
    console.log("[QA] P6c done:", report.P6c.pass);
  }

  // =========================================================================
  // P7a: Clock, sineWave & randomPulse waveform, seed=42, 30/60/120fps + jitter
  // =========================================================================
  {
    const sineTimes = expected.P7.sineSamples.map((s) => s[0]);
    const p0 = expected.P7.pulseStartsSec[0];
    const pulseSampleTimes = expected.P7.pulseRelativeSamples.map((s) => p0 + s[0]);
    const allSampleTimes = Array.from(new Set([...sineTimes, ...pulseSampleTimes, 4.5]));

    const modes = {
      fps30: [1 / 30],
      fps60: [1 / 60],
      fps120: [1 / 120],
      jitter: [0.016, 0.033, 0.008, 0.025],
    };

    const modeReports = {};
    let allModesPass = true;
    let refRngDraws = null;

    for (const [modeName, seq] of Object.entries(modes)) {
      await app.loadModel("./assets/stage0-phase2/model.json");
      const { results, finalSnapshot } = advanceControllerScenario(app, seq, allSampleTimes);

      let maxSineErr = 0;
      for (const [t, expVal] of expected.P7.sineSamples) {
        const got = results.get(t).breath;
        maxSineErr = Math.max(maxSineErr, Math.abs(got - expVal));
      }

      let maxPulseValErr = 0;
      for (const [relT, expVal] of expected.P7.pulseRelativeSamples) {
        const got = results.get(p0 + relT).mark;
        maxPulseValErr = Math.max(maxPulseValErr, Math.abs(got - expVal));
      }

      const starts = finalSnapshot.mark.pulseStarts.slice(0, 3);
      let maxStartErr = 0;
      for (let i = 0; i < 3; i++) {
        maxStartErr = Math.max(maxStartErr, Math.abs((starts[i] ?? NaN) - expected.P7.pulseStartsSec[i]));
      }

      let inRange = true;
      for (const entry of results.values()) {
        if (entry.breath < 0 || entry.breath > 1 || entry.mark < 0 || entry.mark > 1) {
          inRange = false;
        }
      }

      const rngDraws = finalSnapshot.mark.rngDrawCount;
      if (refRngDraws === null) refRngDraws = rngDraws;
      const rngCountMatches = rngDraws === refRngDraws;

      const ok =
        maxSineErr <= expected.P7.valueTolerance &&
        maxPulseValErr <= expected.P7.valueTolerance &&
        maxStartErr <= 1e-6 &&
        inRange &&
        rngCountMatches;
      if (!ok) allModesPass = false;

      modeReports[modeName] = {
        ok,
        maxSineErr,
        maxPulseValErr,
        maxStartErrSec: maxStartErr,
        pulseStarts: starts,
        rngDraws,
        inRange,
      };
    }

    report.P7a = {
      pass: allModesPass,
      modes: modeReports,
    };
    console.log("[QA] P7a done:", report.P7a.pass);
  }

  // =========================================================================
  // P7b: Auto/Manual conflict & visibility hide/resume (simulation)
  // =========================================================================
  {
    await app.loadModel("./assets/stage0-phase2/model.json");

    // 1) Write mark=1 while Auto ON -> must be ignored, no queueing
    const writeWhileAutoAccepted = app.setParameter("mark", 1);
    app.stepFrame(0);
    const markWhileAuto = app.parameterStore.get("mark");

    // Switch OFF only -> must keep last auto value (0), NOT the ignored queued 1
    app.setParameterAuto("mark", false);
    const markAfterOffOnly = app.parameterStore.get("mark");
    // Redundant OFF->OFF must not reset manual value
    app.setParameter("mark", 0.35);
    app.setParameterAuto("mark", false);
    const markAfterRedundantOff = app.parameterStore.get("mark");

    // Back ON -> pulse restarts at base (0) + fresh wait; redundant ON->ON must not re-draw RNG
    app.setParameterAuto("mark", true);
    const snapAfterOn = app.getControllersSnapshot().mark;
    app.setParameterAuto("mark", true);
    const snapAfterRedundantOn = app.getControllersSnapshot().mark;
    const redundantOnNoReset =
      snapAfterOn.rngDrawCount === snapAfterRedundantOn.rngDrawCount &&
      snapAfterOn.nextPulseStart === snapAfterRedundantOn.nextPulseStart;

    // 2) Advance into a non-zero sine value (t=1.0s -> breath=0.5), test OFF keeps 0.5, ON keeps phase
    await app.loadModel("./assets/stage0-phase2/model.json");
    for (let i = 0; i < 60; i++) app.stepFrame(1 / 60);
    const breathBeforeOff = app.parameterStore.get("breath");
    app.setParameterAuto("breath", false);
    const breathAfterOffOnly = app.parameterStore.get("breath");

    // Atomic OFF + 0.8 on mark -> same draw immediately has 0.8 & slot 'b'
    app.setParameterAuto("mark", false, 0.8);
    const markAfterAtomicOff = app.parameterStore.get("mark");
    const markItemAfterAtomicOff = app.rigEngine.getRenderItems().find((it) => it.nodeId === "mark");
    const markSlotAfterAtomicOff = markItemAfterAtomicOff ? markItemAfterAtomicOff.slotName : null;

    // ON returns pulse to base (0)
    app.setParameterAuto("mark", true);
    const markAfterReOn = app.parameterStore.get("mark");

    // 3) Hide during mark===1 hold interval, wait 2s hidden, then resume
    await app.loadModel("./assets/stage0-phase2/model.json");
    const holdTime = expected.P7.pulseStartsSec[0] + 0.05; // inside [0.04, 0.06) hold interval -> mark == 1
    let tAcc = 0;
    while (tAcc + 1 / 60 < holdTime) {
      app.stepFrame(1 / 60);
      tAcc += 1 / 60;
    }
    app.stepFrame(holdTime - tAcc);

    const markAtHide = app.parameterStore.get("mark");
    const breathAtHide = app.parameterStore.get("breath");
    const ctrlAtHide = app.getControllersSnapshot();

    app.setVisibilityHidden(true, "qa-sim");
    // Simulate 2 seconds passing while hidden (should not advance timers)
    for (let i = 0; i < 40; i++) {
      app.stepFrame(0.05);
    }
    app.setVisibilityHidden(false, "qa-sim");

    const markRightAfterResume = app.parameterStore.get("mark");
    const breathRightAfterResume = app.parameterStore.get("breath");
    const ctrlRightAfterResume = app.getControllersSnapshot();
    const rngDiffOnResume = ctrlRightAfterResume.mark.rngDrawCount - ctrlAtHide.mark.rngDrawCount;
    const minWaitEnforced =
      ctrlRightAfterResume.mark.nextPulseStart - ctrlRightAfterResume.mark.localTime >= 1.0 - 1e-9;

    // Step 0.99s after resume: mark must stay 0 (no early pulse)
    let maxMarkWithin1s = 0;
    for (let i = 0; i < 59; i++) {
      app.stepFrame(1 / 60);
      maxMarkWithin1s = Math.max(maxMarkWithin1s, app.parameterStore.get("mark"));
    }

    const pass =
      writeWhileAutoAccepted === false &&
      markWhileAuto === 0 &&
      markAfterOffOnly === 0 &&
      approxEq(markAfterRedundantOff, 0.35, 1e-9) &&
      redundantOnNoReset &&
      approxEq(breathBeforeOff, 0.5, 1e-4) &&
      approxEq(breathAfterOffOnly, breathBeforeOff, 1e-9) &&
      approxEq(markAfterAtomicOff, 0.8, 1e-9) &&
      markSlotAfterAtomicOff === "b" &&
      markAfterReOn === 0 &&
      approxEq(markAtHide, 1.0, 1e-4) &&
      markRightAfterResume === 0 &&
      approxEq(breathRightAfterResume, breathAtHide, 1e-9) &&
      approxEq(ctrlRightAfterResume.breath.phaseTime, ctrlAtHide.breath.phaseTime, 1e-9) &&
      rngDiffOnResume === 1 &&
      minWaitEnforced &&
      maxMarkWithin1s === 0;

    report.P7b = {
      pass,
      writeWhileAutoAccepted,
      markWhileAuto,
      markAfterOffOnly,
      markAfterRedundantOff,
      redundantOnNoReset,
      breathBeforeOff,
      breathAfterOffOnly,
      markAfterAtomicOff,
      markSlotAfterAtomicOff,
      markAfterReOn,
      visibilityResume: {
        markAtHide,
        markRightAfterResume,
        breathAtHide,
        breathRightAfterResume,
        rngDiffOnResume,
        minWaitEnforced,
        maxMarkWithin1s,
      },
    };
    console.log("[QA] P7b done:", report.P7b.pass);
  }

  // =========================================================================
  // P8: Stage 0 P1-P4 Regression + Updated P5 Validator + Delivery/SW checks
  // =========================================================================
  {
    // P1 & P2 & P4 on stage0-dummy/model.json vs model.hip-test.json
    await app.loadModel("./assets/stage0-dummy/model.json");
    app.stepFrame(0);
    const sceneP1 = app.renderer.getSceneStructure();
    const expectedOrder = ["disk", "plate", "rod", "bead", "mark"];
    const orderOk = JSON.stringify(sceneP1.flatChildIds) === JSON.stringify(expectedOrder);

    // P1: disk behind plate pixel check & slot switch
    app.setParameters({ shiftX: 0.5, tilt: 0.5, mark: 0.8 });
    app.stepFrame(0);
    const stage0Items = app.rigEngine.getRenderItems();
    const markSlotB = stage0Items.find((it) => it.nodeId === "mark")?.slotName === "b";

    // P2: invalid input NaN ignored
    const beforeNaN = app.parameterStore.get("shiftX");
    const nanAccepted = app.setParameter("shiftX", Number.NaN);
    const afterNaN = app.parameterStore.get("shiftX");
    const nanIgnored = nanAccepted === false && afterNaN === beforeNaN;

    // P3: spring physics negative initial + settle + visibility resume without spike
    await app.loadModel("./assets/stage0-dummy/model.json");
    app.stepFrame(0);
    let p3MinBeadQ = 0;
    for (let f = 1; f <= 12; f++) {
      app.setParameter("shiftX", 0.5 * (f / 12));
      app.stepFrame(1 / 60);
      p3MinBeadQ = Math.min(p3MinBeadQ, app.rigEngine.getPhysicsSnapshot().bead_slide.q);
    }
    const qBeforeHide = app.rigEngine.getPhysicsSnapshot().bead_slide.q;
    app.setVisibilityHidden(true, "qa-p3");
    app.setVisibilityHidden(false, "qa-p3");
    const snapAfterResume = app.rigEngine.getPhysicsSnapshot().bead_slide;
    const p3ResumeOk = approxEq(snapAfterResume.q, qBeforeHide, 1e-9) && snapAfterResume.v === 0;
    for (let f = 0; f < 240; f++) app.stepFrame(1 / 60);
    const p3SettledQ = app.rigEngine.getPhysicsSnapshot().bead_slide.q;

    // P4: hip-test identity parent pixel & world matrix match + viewport independence
    await app.loadModel("./assets/stage0-dummy/model.json");
    app.setParameters({ shiftX: 0.25, shiftY: -0.25, tilt: 0.3, mark: 0.2 });
    app.stepFrame(0);
    const matsBase = app.rigEngine.getAllWorldMatrices();
    const frameBase = app.renderer.readFramePixels();
    app.setViewport("full");
    const matsAfterViewport = app.rigEngine.getAllWorldMatrices();
    const viewportComputeInvariant = JSON.stringify(matsBase) === JSON.stringify(matsAfterViewport);

    await app.loadModel("./assets/stage0-dummy/model.hip-test.json");
    app.setParameters({ shiftX: 0.25, shiftY: -0.25, tilt: 0.3, mark: 0.2 });
    app.stepFrame(0);
    const matsHip = app.rigEngine.getAllWorldMatrices();
    const frameHip = app.renderer.readFramePixels();
    const hipPixCmp = comparePixelBuffers(frameBase, frameHip, 0);
    let maxHipMatDiff = 0;
    for (const id of Object.keys(matsBase)) {
      for (const k of ["a", "b", "c", "d", "tx", "ty"]) {
        maxHipMatDiff = Math.max(maxHipMatDiff, Math.abs(matsBase[id][k] - matsHip[id][k]));
      }
    }

    // Updated P5: accept valid non-empty controllers; reject invalid controllers & schema violations
    let validNonEmptyAccepted = false;
    try {
      await app.loadModel("./assets/stage0-phase2/model.json");
      validNonEmptyAccepted = true;
    } catch {
      validNonEmptyAccepted = false;
    }

    const p5InvalidCases = [
      {
        name: "unknown_controller_type",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => { m.controllers[0].type = "triangleWave"; },
        expectPath: "$.controllers[0].type",
      },
      {
        name: "duplicate_controller_param",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => {
          m.controllers.push({ type: "sineWave", param: "breath", periodSec: 2, min: 0, max: 1 });
        },
        expectPath: "$.controllers[2].param",
      },
      {
        name: "enum_controller_target",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => {
          m.parameters.push({ id: "mode", type: "enum", values: ["a", "b"], default: "a" });
          m.controllers.push({ type: "sineWave", param: "mode", periodSec: 2, min: 0, max: 1 });
        },
        expectPath: "$.controllers[2].param",
      },
      {
        name: "reversed_interval_range",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => {
          m.controllers[1].minIntervalSec = 3;
          m.controllers[1].maxIntervalSec = 1;
        },
        expectPath: "$.controllers[1].minIntervalSec",
      },
      {
        name: "seed_negative",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => { m.controllers[1].seed = -1; },
        expectPath: "$.controllers[1].seed",
      },
      {
        name: "seed_float",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => { m.controllers[1].seed = 1.5; },
        expectPath: "$.controllers[1].seed",
      },
      {
        name: "seed_over_uint32",
        base: phase2ModelRaw,
        url: phase2BaseUrl,
        mutate: (m) => { m.controllers[1].seed = 4294967296; },
        expectPath: "$.controllers[1].seed",
      },
      {
        name: "unsupported_schema_version",
        base: stage0ModelRaw,
        url: stage0BaseUrl,
        mutate: (m) => { m.schemaVersion = "2.0.0"; },
        expectPath: "$.schemaVersion",
      },
      {
        name: "parent_cycle",
        base: stage0ModelRaw,
        url: stage0BaseUrl,
        mutate: (m) => { m.nodes[0].parent = "plate"; },
        expectPath: "parent",
      },
      {
        name: "leading_slash_asset_path",
        base: stage0ModelRaw,
        url: stage0BaseUrl,
        mutate: (m) => { m.assets.plate.path = "/parts/plate.png"; },
        expectPath: "$.assets.plate.path",
      },
    ];

    const p5Results = {};
    let allP5Rejected = true;
    for (const tc of p5InvalidCases) {
      const m = deepClone(tc.base);
      tc.mutate(m);
      let rejected = false;
      let errMsg = "";
      try {
        await app.loadModelFromData(m, tc.url);
      } catch (err) {
        rejected = true;
        errMsg = err.message;
      }
      const cleanCanvas = app.renderer.getSceneStructure().flatChildIds.length === 0;
      const hasPath = errMsg.includes(tc.expectPath);
      const ok = rejected && cleanCanvas && hasPath;
      if (!ok) allP5Rejected = false;
      p5Results[tc.name] = { rejected, cleanCanvas, hasPath };
    }

    const swRegs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    const manifestLinks = frame.contentDocument.querySelectorAll('link[rel="manifest"]').length;
    const isNonRootSubpath = frame.contentWindow.location.pathname.includes("/modular-avatar-2d/");

    const pass =
      sceneP1.allDirectChildrenOfSingleRoot &&
      orderOk &&
      markSlotB &&
      nanIgnored &&
      p3MinBeadQ < -0.5 &&
      p3ResumeOk &&
      Math.abs(p3SettledQ) < 0.05 &&
      viewportComputeInvariant &&
      hipPixCmp.equal &&
      maxHipMatDiff <= 1e-9 &&
      validNonEmptyAccepted &&
      allP5Rejected &&
      swRegs.length === 0 &&
      manifestLinks === 0 &&
      isNonRootSubpath;

    report.P8 = {
      pass,
      stage0Regression: {
        flatRoot: sceneP1.allDirectChildrenOfSingleRoot,
        orderOk,
        markSlotB,
        nanIgnored,
        p3MinBeadQ,
        p3ResumeOk,
        p3SettledQ,
        viewportComputeInvariant,
        hipPixelEqual: hipPixCmp.equal,
        maxHipMatDiff,
      },
      updatedP5: {
        validNonEmptyAccepted,
        invalidRejections: p5Results,
        swCount: swRegs.length,
        manifestLinks,
        isNonRootSubpath,
      },
    };
    console.log("[QA] P8 done:", report.P8.pass);
  }

  // =========================================================================
  // Stage 0.5 Template Check (with QA dummy 512x512 RGBA PNG)
  // =========================================================================
  {
    const s05 = deepClone(stage05ModelRaw);
    s05.assets.art.path = "../../qa/stage05_dummy.png";
    const s05BaseUrl = new URL("../assets/stage05-single/model.json", window.location.href).href;
    await app.loadModelFromData(s05, s05BaseUrl);

    const sampleHeightAndSway = () => {
      const it = app.rigEngine.getRenderItems()[0];
      const mat = app.rigEngine.getWorldMatrix("art");
      const pivotPx = app.rigEngine.getNodePivotPx("art");
      const pivotWorld = transformPoint(mat, pivotPx.x, pivotPx.y);
      return {
        scaleY: mat.d,
        swayX: it.mesh.appliedParams.swayX,
        pivotWorld: [pivotWorld.x, pivotWorld.y],
      };
    };

    const s0 = sampleHeightAndSway();
    for (let i = 0; i < 120; i++) app.stepFrame(1 / 60); // t=2s
    const s2 = sampleHeightAndSway();
    for (let i = 0; i < 120; i++) app.stepFrame(1 / 60); // t=4s
    const s4 = sampleHeightAndSway();

    const pass =
      approxEq(s0.scaleY, 1.0, 1e-4) &&
      approxEq(s2.scaleY, 1.012, 1e-4) &&
      approxEq(s4.scaleY, 1.0, 1e-4) &&
      approxEq(s0.swayX, 0, 1e-4) &&
      approxEq(s2.swayX, 3.0, 1e-4) &&
      approxEq(s4.swayX, 0, 1e-4) &&
      dist2D(s0.pivotWorld[0], s0.pivotWorld[1], s2.pivotWorld[0], s2.pivotWorld[1]) <= 1e-6;

    report.Stage05 = { pass, t0: s0, t2: s2, t4: s4 };
  }

  // Leave app loaded with stage0-phase2 at the end
  await app.loadModel("./assets/stage0-phase2/model.json");

  const allPass = Object.values(report).every((r) => r.pass);
  window.__qaReport = { allPass, report };
  summaryEl.textContent = allPass
    ? "ALL PHASE 2 CHECKS PASSED (P6a, P6b, P6_trim, P6c, P7a, P7b, P8, Stage05)"
    : "SOME CHECKS FAILED — see details below";
  summaryEl.className = allPass ? "pass" : "fail";
  outputEl.textContent = JSON.stringify(window.__qaReport, null, 2);

  if (new URLSearchParams(window.location.search).get("postResult") === "1") {
    fetch("/__qa_report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(window.__qaReport, null, 2),
    }).catch(() => {});
  }
}

runSuite().catch((err) => {
  summaryEl.textContent = `QA Runner Error: ${err.message}`;
  summaryEl.className = "fail";
  outputEl.textContent = err.stack || String(err);
  window.__qaReport = { allPass: false, error: err.stack || String(err) };
  if (new URLSearchParams(window.location.search).get("postResult") === "1") {
    fetch("/__qa_report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(window.__qaReport, null, 2),
    }).catch(() => {});
  }
});
