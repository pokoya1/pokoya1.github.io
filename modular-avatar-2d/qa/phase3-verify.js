import { composeLocalMat2D, multiplyMat2D, transformPoint } from "../src/core/math2d.js";
import {
  clientToLogicalScreen,
  computePivotDrag,
  computePositionDrag,
  logicalScreenToWorld,
} from "../src/editor/gizmoOverlay.js";

const summaryEl = document.getElementById("summary");
const outputEl = document.getElementById("output");
const mainFrame = /** @type {HTMLIFrameElement} */ (document.getElementById("app-frame"));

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
      if (!Number.isFinite(area) || area <= 1e-6) {
        badTriangles++;
      }
      if (area < minSignedArea) minSignedArea = area;
    }
  }

  return { totalTriangles, minSignedArea, badTriangles, nonFiniteVerts };
}

function snapshotRenderVertices(renderItems) {
  const map = new Map();
  for (const item of renderItems) {
    map.set(item.nodeId, new Float32Array(item.mesh.worldVertices));
  }
  return map;
}

function maxVertexDiff(mapA, mapB) {
  let maxDiff = 0;
  for (const [id, vertsA] of mapA.entries()) {
    const vertsB = mapB.get(id);
    if (!vertsB || vertsA.length !== vertsB.length) return Infinity;
    for (let i = 0; i < vertsA.length; i += 2) {
      const d = dist2D(vertsA[i], vertsA[i + 1], vertsB[i], vertsB[i + 1]);
      if (d > maxDiff) maxDiff = d;
    }
  }
  return maxDiff;
}

async function runSuite() {
  const query = new URLSearchParams(window.location.search);
  const testDpr = Number(query.get("dpr") || "1");
  const capturePng = query.get("capturePng") === "1";
  const reportName = query.get("reportName") || `phase3_dpr${testDpr}.json`;

  async function postCompositePng(name, bgColorCss, cropBox) {
    if (!capturePng) return;
    const srcCanvas = app.renderer.getCanvas();
    const out = document.createElement("canvas");
    if (cropBox) {
      out.width = cropBox.w * 2;
      out.height = cropBox.h * 2;
      const ctx = out.getContext("2d");
      if (bgColorCss) {
        ctx.fillStyle = bgColorCss;
        ctx.fillRect(0, 0, out.width, out.height);
      }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(srcCanvas, cropBox.x, cropBox.y, cropBox.w, cropBox.h, 0, 0, out.width, out.height);
    } else {
      out.width = srcCanvas.width;
      out.height = srcCanvas.height;
      const ctx = out.getContext("2d");
      if (bgColorCss) {
        ctx.fillStyle = bgColorCss;
        ctx.fillRect(0, 0, out.width, out.height);
      }
      ctx.drawImage(srcCanvas, 0, 0);
    }
    const blob = await new Promise((resolve) => out.toBlob(resolve, "image/png"));
    if (blob) {
      await fetch(`/__qa_png?name=${encodeURIComponent(name)}`, {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: blob,
      }).catch(() => {});
    }
  }
  const expectedEditor = await (await fetch("./editor-expected.json")).json();
  const assetChecks = await (await fetch("./asset-and-mesh-checks.json")).json();
  const pawnRaw = await (await fetch("../assets/pawn-stage1/model.json")).json();
  const pawnHipRaw = await (await fetch("../assets/pawn-stage1/model.hip-test.json")).json();

  const report = {};

  // =========================================================================
  // P9c: Normal-mode zero overhead + ?editor=1 + open/close toggle round-trip
  // =========================================================================
  {
    const cold = await loadIframe(`../index.html?dpr=${testDpr}&model=./assets/pawn-stage1/model.json`);
    const coldWin = cold.iframe.contentWindow;
    cold.app.setLoopPaused(true);

    const resourcesBefore = coldWin.performance.getEntriesByType("resource").map((r) => r.name);
    const editorRequestsBefore = resourcesBefore.filter(
      (u) => u.includes("/editor/") || u.includes("editor.css")
    );
    const diagBefore = cold.app.getEditorDiagnostics();
    const sceneBefore = cold.app.renderer.getSceneStructure();

    // Open & close repeatedly via button click
    const toggleBtn = coldWin.document.getElementById("editor-toggle-btn");
    toggleBtn.click();
    for (let i = 0; i < 60 && !cold.app.isEditorOpen(); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const diagOpen1 = cold.app.getEditorDiagnostics();
    const sceneOpen1 = cold.app.renderer.getSceneStructure();

    toggleBtn.click(); // close 1
    const diagClosed1 = cold.app.getEditorDiagnostics();
    const sceneClosed1 = cold.app.renderer.getSceneStructure();

    toggleBtn.click(); // open 2
    for (let i = 0; i < 60 && !cold.app.isEditorOpen(); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const diagOpen2 = cold.app.getEditorDiagnostics();

    toggleBtn.click(); // close 2
    const diagClosed2 = cold.app.getEditorDiagnostics();
    const sceneClosed2 = cold.app.renderer.getSceneStructure();

    cold.iframe.remove();

    // Also test ?editor=1 startup
    const edUrl = await loadIframe(`../index.html?dpr=${testDpr}&model=./assets/pawn-stage1/model.json&editor=1`);
    const edWin = edUrl.iframe.contentWindow;
    for (let i = 0; i < 60 && !edUrl.app.isEditorOpen(); i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const resourcesWithParam = edWin.performance.getEntriesByType("resource").map((r) => r.name);
    const editorRequestsWithParam = resourcesWithParam.filter(
      (u) => u.includes("/editor/") || u.includes("editor.css")
    );
    const diagWithParam = edUrl.app.getEditorDiagnostics();
    edUrl.iframe.remove();

    const pass =
      editorRequestsBefore.length === 0 &&
      diagBefore.isOpen === false &&
      diagBefore.editorModuleLoaded === false &&
      diagBefore.hasEditorDom === false &&
      diagBefore.hasEditorStylesheet === false &&
      diagBefore.overlayChildCount === 0 &&
      diagBefore.activeListenerCount === 0 &&
      diagBefore.pixiTickerStarted === false &&
      diagOpen1.pixiTickerStarted === false &&
      diagOpen1.pixiTickerCount === diagBefore.pixiTickerCount &&
      diagClosed1.pixiTickerCount === diagBefore.pixiTickerCount &&
      diagOpen2.pixiTickerCount === diagBefore.pixiTickerCount &&
      diagClosed2.pixiTickerCount === diagBefore.pixiTickerCount &&
      sceneBefore.stageChildCount === 1 &&
      sceneBefore.allDirectChildrenOfSingleRoot === true &&
      diagOpen1.isOpen === true &&
      diagOpen1.hasEditorDom === true &&
      diagOpen1.hasEditorStylesheet === true &&
      diagOpen1.overlayChildCount === 1 &&
      sceneOpen1.modelRootIsFlat === true &&
      diagOpen2.activeListenerCount === diagOpen1.activeListenerCount &&
      diagClosed1.isOpen === false &&
      diagClosed1.hasEditorDom === false &&
      diagClosed1.hasEditorStylesheet === false &&
      diagClosed1.overlayChildCount === 0 &&
      diagClosed1.activeListenerCount === 0 &&
      sceneClosed1.allDirectChildrenOfSingleRoot === true &&
      diagClosed2.overlayChildCount === 0 &&
      diagClosed2.activeListenerCount === 0 &&
      sceneClosed2.allDirectChildrenOfSingleRoot === true &&
      diagWithParam.isOpen === true &&
      editorRequestsWithParam.length >= 2;

    report.P9c = {
      pass,
      normalColdLoad: {
        editorRequestCount: editorRequestsBefore.length,
        diagBefore,
        stageChildCount: sceneBefore.stageChildCount,
      },
      toggleRoundTrip: {
        open1Listeners: diagOpen1.activeListenerCount,
        open2Listeners: diagOpen2.activeListenerCount,
        tickerCountBefore: diagBefore.pixiTickerCount,
        tickerCountOpen1: diagOpen1.pixiTickerCount,
        tickerCountClosed1: diagClosed1.pixiTickerCount,
        tickerCountOpen2: diagOpen2.pixiTickerCount,
        tickerCountClosed2: diagClosed2.pixiTickerCount,
        closed1: diagClosed1,
        closed2: diagClosed2,
      },
      queryParamEditor1: {
        editorRequestCount: editorRequestsWithParam.length,
        isOpen: diagWithParam.isOpen,
        overlayChildCount: diagWithParam.overlayChildCount,
      },
    };
    console.log("[QA] P9c done:", pass);
  }

  // =========================================================================
  // P9a: Drag, Camera/Parent/Node Inverse Transform, Non-Identity Pivot, Cancel
  // =========================================================================
  const app = await waitForApp(mainFrame);
  app.setLoopPaused(true);

  {
    const p9 = expectedEditor.P9;

    // 1. Analytical check against qa/editor-expected.json (DPR 2, logical 1000x800, CSS 500x400, bust)
    const [lw, lh] = p9.rendererLogical;
    const [rx, ry, rw, rh] = p9.canvasCssRect;
    const cssRect = { left: rx, top: ry, width: rw, height: rh };
    const bustPreset = pawnRaw.viewports.presets.bust;
    const camScale = lh / bustPreset.viewHeight;
    const camMat = {
      a: camScale,
      b: 0,
      c: 0,
      d: camScale,
      tx: lw * 0.5 - bustPreset.center[0] * camScale,
      ty: lh * 0.5 - bustPreset.center[1] * camScale,
    };

    const startClient = { x: rx + 200, y: ry + 150 };
    const endClient = { x: startClient.x + p9.pointerDeltaCss[0], y: startClient.y + p9.pointerDeltaCss[1] };
    const sStart = clientToLogicalScreen(startClient.x, startClient.y, cssRect, lw, lh);
    const sEnd = clientToLogicalScreen(endClient.x, endClient.y, cssRect, lw, lh);
    const wStart = logicalScreenToWorld(sStart.x, sStart.y, camMat);
    const wEnd = logicalScreenToWorld(sEnd.x, sEnd.y, camMat);

    const wPar = composeLocalMat2D(
      p9.parent.position[0],
      p9.parent.position[1],
      p9.parent.rotation,
      p9.parent.scale[0],
      p9.parent.scale[1],
      0,
      0
    );
    const posAfter = computePositionDrag([0, 0], wPar, wStart, wEnd);
    const posDeltaErr = dist2D(posAfter[0], posAfter[1], p9.deltaParentPx[0], p9.deltaParentPx[1]);

    const selLocal0 = composeLocalMat2D(
      0,
      0,
      p9.selectedNonIdentity.rotation,
      p9.selectedNonIdentity.scale[0],
      p9.selectedNonIdentity.scale[1],
      p9.pivotSeedImagePx[0],
      p9.pivotSeedImagePx[1]
    );
    const wNode0 = multiplyMat2D(wPar, selLocal0);
    const pivDragRes = computePivotDrag(
      { x: p9.pivotSeedImagePx[0], y: p9.pivotSeedImagePx[1] },
      [0, 0],
      p9.selectedNonIdentity.rotation,
      p9.selectedNonIdentity.scale,
      wNode0,
      { width: 1122, height: 1402 },
      wStart,
      wEnd
    );
    const actualDeltaPiv = [
      pivDragRes.pivotPx.x - p9.pivotSeedImagePx[0],
      pivDragRes.pivotPx.y - p9.pivotSeedImagePx[1],
    ];
    const nonIdPivErr = dist2D(
      actualDeltaPiv[0],
      actualDeltaPiv[1],
      p9.nonIdentityDeltaPivotImagePx[0],
      p9.nonIdentityDeltaPivotImagePx[1]
    );
    const nonIdCompErr = dist2D(
      pivDragRes.position[0],
      pivDragRes.position[1],
      p9.nonIdentityPositionCompensationPx[0],
      p9.nonIdentityPositionCompensationPx[1]
    );

    // Check world matrix invariance under non-identity pivot drag
    const selLocal1 = composeLocalMat2D(
      pivDragRes.position[0],
      pivDragRes.position[1],
      p9.selectedNonIdentity.rotation,
      p9.selectedNonIdentity.scale[0],
      p9.selectedNonIdentity.scale[1],
      pivDragRes.pivotPx.x,
      pivDragRes.pivotPx.y
    );
    const wNode1 = multiplyMat2D(wPar, selLocal1);
    let nonIdMatDiff = 0;
    for (const k of ["a", "b", "c", "d", "tx", "ty"]) {
      nonIdMatDiff = Math.max(nonIdMatDiff, Math.abs(wNode0[k] - wNode1[k]));
    }

    // 2. Live editor test at logical 1000x800, DPR=2, CSS 500x400, bust
    await app.loadModel("./assets/pawn-stage1/model.json");
    app.resizeRenderer(1000, 800, 2);
    const canvas = app.renderer.getCanvas();
    const prevCssW = canvas.style.width;
    const prevCssH = canvas.style.height;
    canvas.style.width = "500px";
    canvas.style.height = "400px";

    const ed = await app.openEditor();

    // Verify virtual node upper_body disables pivot & zIndex
    ed.selectNode("upper_body");
    const edDoc = mainFrame.contentDocument;
    const ubPivotInput = edDoc.querySelector('input[data-field-key="node:upper_body:pivotX"]');
    const ubZInput = edDoc.querySelector('input[data-field-key="node:upper_body:zIndex"]');
    const ubPosInput = edDoc.querySelector('input[data-field-key="node:upper_body:posX"]');
    const virtualNodeDisabledOk =
      Boolean(ubPivotInput && ubPivotInput.disabled) &&
      Boolean(ubZInput && ubZInput.disabled) &&
      Boolean(ubPosInput && !ubPosInput.disabled);

    // Neutral hair_front pivot change to [570, 320]: crosshair moves, PNG & children vertices stay within ±0.01px
    ed.selectNode("hair_front");
    const vertsBeforePivot = snapshotRenderVertices(app.rigEngine.getRenderItems());
    const crosshairBefore = ed.gizmo.getLastGizmoGeometry().crosshairScreen;

    ed.setNodePivotPx("hair_front", 570, 320);
    const vertsAfterPivot = snapshotRenderVertices(app.rigEngine.getRenderItems());
    const pivotVertDrift = maxVertexDiff(vertsBeforePivot, vertsAfterPivot);
    const crosshairAfter = ed.gizmo.getLastGizmoGeometry().crosshairScreen;

    const expectedHairFrontCrosshair = transformPoint(
      app.renderer.getCameraMatrix(),
      transformPoint(app.rigEngine.getWorldMatrix("hair_front"), 570, 320).x,
      transformPoint(app.rigEngine.getWorldMatrix("hair_front"), 570, 320).y
    );
    const crosshairScreenErr = dist2D(
      crosshairAfter.x,
      crosshairAfter.y,
      expectedHairFrontCrosshair.x,
      expectedHairFrontCrosshair.y
    );
    const crosshairMoved = dist2D(crosshairBefore.x, crosshairBefore.y, crosshairAfter.x, crosshairAfter.y) > 1;

    // face_base position change to [8, -5]
    ed.selectNode("face_base");
    const faceMatBefore = app.rigEngine.getWorldMatrix("face_base");
    ed.setNodePosition("face_base", 8, -5);
    const faceMatAfter = app.rigEngine.getWorldMatrix("face_base");
    const facePosShiftOk =
      approxEq(faceMatAfter.tx - faceMatBefore.tx, 8, 1e-6) &&
      approxEq(faceMatAfter.ty - faceMatBefore.ty, -5, 1e-6);

    // Live pointer drag on canvas with rotated/scaled parent control model (DPR=2, 1000x800 logical, 500x400 CSS)
    const ctrlModel = deepClone(pawnRaw);
    const ub = ctrlModel.nodes.find((n) => n.id === "upper_body");
    ub.transform.position = [...p9.parent.position];
    ub.transform.rotation = p9.parent.rotation;
    ub.transform.scale = [...p9.parent.scale];
    const fb = ctrlModel.nodes.find((n) => n.id === "face_base");
    fb.transform.rotation = p9.selectedNonIdentity.rotation;
    fb.transform.scale = [...p9.selectedNonIdentity.scale];
    const pawnBaseUrl = new URL("../assets/pawn-stage1/model.json", window.location.href).href;
    await app.loadModelFromData(ctrlModel, pawnBaseUrl);
    app.resizeRenderer(1000, 800, 2);
    canvas.style.width = "500px";
    canvas.style.height = "400px";

    ed.selectNode("face_base");
    ed.setDragTool("position");
    const rectNow = canvas.getBoundingClientRect();
    const downX = rectNow.left + 120;
    const downY = rectNow.top + 120;
    const moveX = downX + p9.pointerDeltaCss[0];
    const moveY = downY + p9.pointerDeltaCss[1];
    const PEvent = mainFrame.contentWindow.PointerEvent;
    canvas.dispatchEvent(new PEvent("pointerdown", { pointerId: 1, button: 0, clientX: downX, clientY: downY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointermove", { pointerId: 1, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointerup", { pointerId: 1, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    const livePos = app.rigEngine.sceneGraph.getNode("face_base").transform.position;
    const livePosDragErr = dist2D(livePos[0], livePos[1], p9.deltaParentPx[0], p9.deltaParentPx[1]);

    // Reset & test live non-identity pivot drag on canvas
    ed.resetAllEdits();
    ed.selectNode("face_base");
    ed.setDragTool("pivot");
    const vertsBeforeNonId = snapshotRenderVertices(app.rigEngine.getRenderItems());
    canvas.dispatchEvent(new PEvent("pointerdown", { pointerId: 2, button: 0, clientX: downX, clientY: downY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointermove", { pointerId: 2, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointerup", { pointerId: 2, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    const vertsAfterNonId = snapshotRenderVertices(app.rigEngine.getRenderItems());
    const liveNonIdVertDrift = maxVertexDiff(vertsBeforeNonId, vertsAfterNonId);
    const liveNonIdNode = app.rigEngine.sceneGraph.getNode("face_base");
    const liveNonIdPivPx = app.rigEngine.getNodePivotPx("face_base");
    const liveNonIdPivErr = dist2D(
      liveNonIdPivPx.x - p9.pivotSeedImagePx[0],
      liveNonIdPivPx.y - p9.pivotSeedImagePx[1],
      p9.nonIdentityDeltaPivotImagePx[0],
      p9.nonIdentityDeltaPivotImagePx[1]
    );
    const liveNonIdCompErr = dist2D(
      liveNonIdNode.transform.position[0],
      liveNonIdNode.transform.position[1],
      p9.nonIdentityPositionCompensationPx[0],
      p9.nonIdentityPositionCompensationPx[1]
    );

    // Drag cancellation: pointercancel
    ed.resetAllEdits();
    ed.selectNode("face_base");
    ed.setDragTool("position");
    canvas.dispatchEvent(new PEvent("pointerdown", { pointerId: 3, button: 0, clientX: downX, clientY: downY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointermove", { pointerId: 3, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    const movedMidDrag = app.rigEngine.sceneGraph.getNode("face_base").transform.position[0] !== 0;
    canvas.dispatchEvent(new PEvent("pointercancel", { pointerId: 3, bubbles: true }));
    const posAfterPointerCancel = [...app.rigEngine.sceneGraph.getNode("face_base").transform.position];
    const pointerCancelRestored =
      movedMidDrag && posAfterPointerCancel[0] === 0 && posAfterPointerCancel[1] === 0 && !ed.gizmo.isDragging();

    // Drag cancellation: Escape
    canvas.dispatchEvent(new PEvent("pointerdown", { pointerId: 4, button: 0, clientX: downX, clientY: downY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointermove", { pointerId: 4, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    mainFrame.contentWindow.dispatchEvent(new mainFrame.contentWindow.KeyboardEvent("keydown", { key: "Escape" }));
    const posAfterEsc = [...app.rigEngine.sceneGraph.getNode("face_base").transform.position];
    const escRestored = posAfterEsc[0] === 0 && posAfterEsc[1] === 0 && !ed.gizmo.isDragging();

    // Drag cancellation: resize mid-drag
    canvas.dispatchEvent(new PEvent("pointerdown", { pointerId: 5, button: 0, clientX: downX, clientY: downY, bubbles: true }));
    canvas.dispatchEvent(new PEvent("pointermove", { pointerId: 5, button: 0, clientX: moveX, clientY: moveY, bubbles: true }));
    app.resizeRenderer(512, 512, testDpr);
    const posAfterResize = [...app.rigEngine.sceneGraph.getNode("face_base").transform.position];
    const resizeRestored = posAfterResize[0] === 0 && posAfterResize[1] === 0 && !ed.gizmo.isDragging();

    canvas.style.width = prevCssW;
    canvas.style.height = prevCssH;
    app.closeEditor();

    const pass =
      posDeltaErr <= 1e-6 &&
      nonIdPivErr <= 1e-6 &&
      nonIdCompErr <= 1e-6 &&
      nonIdMatDiff <= 1e-9 &&
      virtualNodeDisabledOk &&
      pivotVertDrift <= 0.01 &&
      crosshairScreenErr <= 0.5 &&
      crosshairMoved &&
      facePosShiftOk &&
      livePosDragErr <= 1e-4 &&
      liveNonIdVertDrift <= 0.01 &&
      liveNonIdPivErr <= 1e-4 &&
      liveNonIdCompErr <= 1e-4 &&
      pointerCancelRestored &&
      escRestored &&
      resizeRestored;

    report.P9a = {
      pass,
      analytical: { posDeltaErr, nonIdPivErr, nonIdCompErr, nonIdMatDiff },
      live: {
        virtualNodeDisabledOk,
        pivotVertDrift,
        crosshairScreenErr,
        facePosShiftOk,
        livePosDragErr,
        liveNonIdVertDrift,
        liveNonIdPivErr,
        liveNonIdCompErr,
        pointerCancelRestored,
        escRestored,
        resizeRestored,
      },
    };
    console.log("[QA] P9a done:", pass);
  }

  // =========================================================================
  // P9b: Z-order, Physics, No-Impulse Playback Start, Non-Destructive Round-Trip, Validation
  // =========================================================================
  {
    await app.loadModel("./assets/pawn-stage1/model.json");
    const sceneInitial = app.renderer.getSceneStructure();
    const texCount0 = sceneInitial.textureCreationCount;
    const meshCount0 = sceneInitial.meshCreationCount;

    const ed = await app.openEditor();

    // Apply all 4 P9 demo edits
    ed.setNodePosition("face_base", 8, -5);
    ed.setNodePivotPx("hair_front", 570, 320);
    ed.setNodeZIndex("hair_back", 205);
    ed.setPhysicsParam("hair_front_bend", "damping", 13);

    const sceneAfterZ = app.renderer.getSceneStructure();
    const expectedOrderAfterZ = ["torso", "hair_back", "face_base", "eyes", "mouth", "hair_front"];
    const zOrderUpdated = JSON.stringify(sceneAfterZ.flatChildIds) === JSON.stringify(expectedOrderAfterZ);
    const parentUnchanged = app.rigEngine.sceneGraph.getNode("hair_back").parent === "face_base";
    const noAssetOrMeshReload =
      sceneAfterZ.textureCreationCount === texCount0 && sceneAfterZ.meshCreationCount === meshCount0;

    // Verify zero edit-induced spring impulse when switching adjust -> preview
    ed.setMode("preview");
    // Disable auto controllers to check pure static post-edit rest without impulse
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.stepFrame(0);
    const snapStart = app.rigEngine.getPhysicsSnapshot();
    app.stepFrame(1 / 60);
    const snapAfter1Frame = app.rigEngine.getPhysicsSnapshot();
    const zeroImpulse = Object.values(snapStart).every((s) => s.q === 0 && s.v === 0) &&
      Object.values(snapAfter1Frame).every((s) => Math.abs(s.q) <= 1e-12 && Math.abs(s.v) <= 1e-12);

    // Verify damping=13 actually took effect in springPhysics (compare against damping=11? or inspect live rule)
    const liveFrontBendRule = app.rigEngine.springPhysics._rules.find((r) => r.id === "hair_front_bend");
    const dampingAppliedInPreview = liveFrontBendRule && liveFrontBendRule.params.damping === 13;

    // Back to adjust mode, test invalid inputs via DOM input events
    ed.setMode("adjust");
    ed.selectNode("hair_back");
    const edDoc = mainFrame.contentDocument;

    const testInvalidField = (fieldKey, badValue) => {
      const input = /** @type {HTMLInputElement} */ (edDoc.querySelector(`input[data-field-key="${fieldKey}"]`));
      input.value = badValue;
      input.dispatchEvent(new mainFrame.contentWindow.Event("input", { bubbles: true }));
      const blocked = ed.hasValidationErrors();
      let exportThrew = false;
      try {
        ed.exportModelJson();
      } catch {
        exportThrew = true;
      }
      const textPreserved = input.value === badValue;
      return { blocked, exportThrew, textPreserved };
    };

    const zBeforeBad = app.rigEngine.sceneGraph.getNode("hair_back").zIndex;
    const invEmpty = testInvalidField("node:hair_back:posX", "");
    const invNaN = testInvalidField("node:hair_back:posY", "NaN");
    const invNegPivot = testInvalidField("node:hair_back:pivotX", "-0.1");
    const invFloatZ = testInvalidField("node:hair_back:zIndex", "205.5");
    const invZeroMass = testInvalidField("phys:hair_back_bend:mass", "0");
    const zStillValid = app.rigEngine.sceneGraph.getNode("hair_back").zIndex === zBeforeBad;
    const massStillValid = app.rigEngine.springPhysics._rules.find((r) => r.id === "hair_back_bend").params.mass === 1;

    // Restore valid inputs on hair_back
    const restoreField = (fieldKey, goodValue) => {
      const input = /** @type {HTMLInputElement} */ (edDoc.querySelector(`input[data-field-key="${fieldKey}"]`));
      input.value = String(goodValue);
      input.dispatchEvent(new mainFrame.contentWindow.Event("input", { bubbles: true }));
    };
    restoreField("node:hair_back:posX", 0);
    restoreField("node:hair_back:posY", 0);
    restoreField("node:hair_back:pivotX", pawnRaw.nodes.find((n) => n.id === "hair_back").pivot[0]);
    restoreField("node:hair_back:zIndex", 205);
    restoreField("phys:hair_back_bend:mass", 1);

    // Export JSON and verify exact minimal allowed diff
    const exportedJsonText = ed.exportModelJson();
    const exportedObj = JSON.parse(exportedJsonText);
    const diffs = collectDeepDiffs(pawnRaw, exportedObj);
    const diffPaths = diffs.map((d) => d.path).sort();

    // Expected exact diff paths (hair_back idx=1, face_base idx=3, hair_front idx=6, hair_front_bend idx=2)
    const expectedDiffPaths = [
      "$.nodes[1].zIndex",
      "$.nodes[3].transform.position[0]",
      "$.nodes[3].transform.position[1]",
      "$.nodes[6].pivot[0]",
      "$.nodes[6].pivot[1]",
      "$.physics[2].params.damping",
    ].sort();
    const exactAllowedDiffOnly = JSON.stringify(diffPaths) === JSON.stringify(expectedDiffPaths);

    // Close editor (no gizmo), capture frame with edited state at deterministic neutral playback
    app.closeEditor();
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.stepFrame(0);
    const frameBeforeReload = app.renderer.readFramePixels();

    // Reload exported JSON onto same assets and compare pixels + re-export diff
    const pawnBaseUrl = new URL("../assets/pawn-stage1/model.json", window.location.href).href;
    await app.loadModelFromData(exportedObj, pawnBaseUrl);
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.stepFrame(0);
    const frameAfterReload = app.renderer.readFramePixels();
    const reloadPixCmp = comparePixelBuffers(frameBeforeReload, frameAfterReload, 0);

    const ed2 = await app.openEditor();
    const reExportObj = ed2.exportModelObject();
    const reExportDiffs = collectDeepDiffs(exportedObj, reExportObj);
    app.closeEditor();

    const invalidAllBlocked = [invEmpty, invNaN, invNegPivot, invFloatZ, invZeroMass].every(
      (r) => r.blocked && r.exportThrew && r.textPreserved
    );

    const pass =
      zOrderUpdated &&
      parentUnchanged &&
      noAssetOrMeshReload &&
      zeroImpulse &&
      dampingAppliedInPreview &&
      invalidAllBlocked &&
      zStillValid &&
      massStillValid &&
      exactAllowedDiffOnly &&
      reloadPixCmp.equal &&
      reExportDiffs.length === 0;

    report.P9b = {
      pass,
      zOrderUpdated,
      parentUnchanged,
      noAssetOrMeshReload,
      zeroImpulse,
      dampingAppliedInPreview,
      invalidAllBlocked,
      zStillValid,
      massStillValid,
      diffPaths,
      exactAllowedDiffOnly,
      reloadPixelEqual: reloadPixCmp.equal,
      reExportDiffCount: reExportDiffs.length,
    };
    console.log("[QA] P9b done:", pass);
  }

  // =========================================================================
  // P10a: All features simultaneously (20+ sec ramp, mouth threshold, blink, breath, 4 springs, Z order)
  // =========================================================================
  {
    await app.loadModel("./assets/pawn-stage1/model.json");
    app.stepFrame(0);

    // Mouth threshold .38 vs .380001
    app.setParameter("mouthOpen", 0.38);
    app.stepFrame(0);
    const itemsAt38 = app.rigEngine.getRenderItems();
    const mouthClosedAt38 = itemsAt38.find((i) => i.nodeId === "mouth")?.slotName === "closed";
    const mouthCountAt38 = itemsAt38.filter((i) => i.nodeId === "mouth").length;

    app.setParameter("mouthOpen", 0.380001);
    app.stepFrame(0);
    const itemsAt380001 = app.rigEngine.getRenderItems();
    const mouthOpenAt380001 = itemsAt380001.find((i) => i.nodeId === "mouth")?.slotName === "open";
    const mouthCountAt380001 = itemsAt380001.filter((i) => i.nodeId === "mouth").length;

    // 22-second continuous simulation (1320 frames @ 60fps): ramps on headTilt, faceX, faceY + 2s settle
    const expectedOrder = ["hair_back", "torso", "face_base", "eyes", "mouth", "hair_front"];
    const maxPhysLimits = {
      hair_back_bend: 4.5,
      hair_back_turn: 0.42,
      hair_front_bend: 3.4,
      hair_front_turn: 0.3,
    };
    const peakAbsQ = {
      hair_back_bend: 0,
      hair_back_turn: 0,
      hair_front_bend: 0,
      hair_front_turn: 0,
    };
    let zAlwaysCorrect = true;
    let withinLimitsAlways = true;
    let breathMin = Infinity;
    let breathMax = -Infinity;
    let sawEyeOpen = false;
    let sawEyeClosed = false;

    const dt = 1 / 60;
    const totalRampFrames = 1260; // 21s
    for (let f = 0; f < totalRampFrames; f++) {
      const t = f * dt;
      // Continuous piecewise ramp 0 -> +1 -> -1 -> 0 over 4s cycle
      const cycle = t % 4;
      let val = 0;
      if (cycle < 1) val = cycle;
      else if (cycle < 3) val = 1 - (cycle - 1);
      else val = -1 + (cycle - 3);

      // Keep final 1s at 0 before extra 2s settle
      if (t >= 20) val = 0;

      app.setParameters({ headTilt: val, faceX: val, faceY: val * 0.8 });
      const items = app.stepFrame(dt);

      const orderIds = items.map((i) => i.nodeId);
      if (JSON.stringify(orderIds) !== JSON.stringify(expectedOrder)) {
        zAlwaysCorrect = false;
      }

      const bVal = app.parameterStore.get("breath");
      if (bVal < breathMin) breathMin = bVal;
      if (bVal > breathMax) breathMax = bVal;

      const eyeSlot = items.find((i) => i.nodeId === "eyes")?.slotName;
      if (eyeSlot === "open") sawEyeOpen = true;
      if (eyeSlot === "closed") sawEyeClosed = true;

      const physSnap = app.rigEngine.getPhysicsSnapshot();
      for (const [id, lim] of Object.entries(maxPhysLimits)) {
        const aq = Math.abs(physSnap[id].q);
        if (aq > peakAbsQ[id]) peakAbsQ[id] = aq;
        if (!Number.isFinite(aq) || aq > lim + 1e-9) {
          withinLimitsAlways = false;
        }
      }
    }

    // Freeze breath/head at rest and settle for 2.0 seconds (120 frames)
    app.setParameterAuto("breath", false, 0);
    app.setParameters({ headTilt: 0, faceX: 0, faceY: 0 });
    for (let f = 0; f < 120; f++) {
      app.stepFrame(dt);
    }
    const settledSnap = app.rigEngine.getPhysicsSnapshot();
    const settledOk =
      Math.abs(settledSnap.hair_back_bend.q) <= 0.1 &&
      Math.abs(settledSnap.hair_front_bend.q) <= 0.1 &&
      Math.abs(settledSnap.hair_back_turn.q) <= 0.1 &&
      Math.abs(settledSnap.hair_front_turn.q) <= 0.1;

    const all4Activated = Object.values(peakAbsQ).every((v) => v > 1e-3);
    const ctrlSnap = app.getControllersSnapshot();
    const blinkCount = ctrlSnap.eyeBlink ? ctrlSnap.eyeBlink.pulseCount : 0;

    const pass =
      mouthClosedAt38 &&
      mouthOpenAt380001 &&
      mouthCountAt38 === 1 &&
      mouthCountAt380001 === 1 &&
      zAlwaysCorrect &&
      withinLimitsAlways &&
      all4Activated &&
      settledOk &&
      breathMin <= 0.02 &&
      breathMax >= 0.98 &&
      sawEyeOpen &&
      sawEyeClosed &&
      blinkCount >= 3;

    report.P10a = {
      pass,
      mouthSwitch: { mouthClosedAt38, mouthOpenAt380001, mouthCountAt38, mouthCountAt380001 },
      breathRange: [breathMin, breathMax],
      eyeBlink: { sawEyeOpen, sawEyeClosed, blinkCount, pulseStarts: ctrlSnap.eyeBlink?.pulseStarts },
      peakAbsQ,
      settledQ: {
        hair_back_bend: settledSnap.hair_back_bend.q,
        hair_back_turn: settledSnap.hair_back_turn.q,
        hair_front_bend: settledSnap.hair_front_bend.q,
        hair_front_turn: settledSnap.hair_front_turn.q,
      },
      zAlwaysCorrect,
      withinLimitsAlways,
      all4Activated,
      settledOk,
    };
    console.log("[QA] P10a done:", pass);
  }

  // =========================================================================
  // P10b: 32 extreme poses + peak velocity + visibility resume + neck/shoulder seam alpha check
  // =========================================================================
  {
    await app.loadModel("./assets/pawn-stage1/model.json");
    // Render at native 1:1 bust resolution (1122x1402) or 561x701 for crisp alpha seam inspection
    // Using 561x701 @1x means every 2x2 image pixel maps cleanly to 1 logical pixel
    app.resizeRenderer(561, 701, 1);
    app.setViewport("bust");
    app.setParameterAuto("breath", false, 0);
    app.setParameterAuto("eyeBlink", false, 0);
    app.setParameters({ headTilt: 0, faceX: 0, faceY: 0, mouthOpen: 0 });
    app.stepFrame(0);

    const cam = app.renderer.getCameraMatrix();
    const neutralFrame = app.renderer.readFramePixels();

    // Map neck interior region x=500..635, y=805..865 to framebuffer pixel bounds
    const pMin = transformPoint(cam, 500, 805);
    const pMax = transformPoint(cam, 635, 865);
    const nx0 = Math.max(0, Math.ceil(pMin.x));
    const ny0 = Math.max(0, Math.ceil(pMin.y));
    const nx1 = Math.min(neutralFrame.width - 1, Math.floor(pMax.x));
    const ny1 = Math.min(neutralFrame.height - 1, Math.floor(pMax.y));

    // Record pixels that are solid opaque (alpha >= 245) in neutral neck interior
    /** @type {Array<{ x: number, y: number, neutralAlpha: number }>} */
    const neutralNeckOpaquePixels = [];
    for (let y = ny0; y <= ny1; y++) {
      for (let x = nx0; x <= nx1; x++) {
        const a = neutralFrame.data[(y * neutralFrame.width + x) * 4 + 3];
        if (a >= 245) {
          neutralNeckOpaquePixels.push({ x, y, neutralAlpha: a });
        }
      }
    }

    // Capture neutral & zoomed neck/shoulder crop on dark & light backgrounds if requested
    const neckShoulderCrop = { x: 130, y: 340, w: 300, h: 200 }; // covers x=260..860, y=680..1080 in image px
    await postCompositePng("p10b_neutral_dark.png", "#0b0e14", null);
    await postCompositePng("p10b_neutral_light.png", "#f2f4f8", null);
    await postCompositePng("p10b_neutral_seam_dark.png", "#0b0e14", neckShoulderCrop);
    await postCompositePng("p10b_neutral_seam_light.png", "#f2f4f8", neckShoulderCrop);

    let totalBadTriangles = 0;
    let totalNonFinite = 0;
    let globalMinArea = Infinity;
    let maxNeckAlphaDrop = 0;
    let worstNeckHolePose = null;
    let posesChecked = 0;

    for (const headTilt of [-1, 1]) {
      for (const faceX of [-1, 1]) {
        for (const faceY of [-1, 1]) {
          for (const eyeBlink of [0, 1]) {
            for (const mouthOpen of [0, 1]) {
              posesChecked++;
              app.setParameters({ headTilt, faceX, faceY, eyeBlink, mouthOpen });
              const items = app.stepFrame(0);
              const tri = computeTriangleStats(items);
              totalBadTriangles += tri.badTriangles;
              totalNonFinite += tri.nonFiniteVerts;
              if (tri.minSignedArea < globalMinArea) globalMinArea = tri.minSignedArea;

              const frame = app.renderer.readFramePixels();
              let poseMinAlpha = 255;
              let poseHoleCount = 0;
              let holeSample = null;
              for (const px of neutralNeckOpaquePixels) {
                const a = frame.data[(px.y * frame.width + px.x) * 4 + 3];
                const drop = px.neutralAlpha - a;
                if (a < poseMinAlpha) poseMinAlpha = a;
                if (drop > maxNeckAlphaDrop) {
                  maxNeckAlphaDrop = drop;
                }
                if (a < 230) {
                  poseHoleCount++;
                  if (!holeSample) {
                    const invC = { a: 1 / cam.a, b: 0, c: 0, d: 1 / cam.d, tx: -cam.tx / cam.a, ty: -cam.ty / cam.d };
                    const wpt = transformPoint(invC, px.x, px.y);
                    holeSample = { imgX: Math.round(wpt.x), imgY: Math.round(wpt.y), alpha: a };
                  }
                }
              }
              if (poseHoleCount > 0 && !worstNeckHolePose) {
                worstNeckHolePose = {
                  headTilt,
                  faceX,
                  faceY,
                  eyeBlink,
                  mouthOpen,
                  poseHoleCount,
                  poseMinAlpha,
                  holeSample,
                };
              }
              if (capturePng && eyeBlink === 0 && mouthOpen === 1 && headTilt === 1 && faceX === 1 && faceY === 1) {
                await postCompositePng("p10b_extreme_pos_dark.png", "#0b0e14", neckShoulderCrop);
                await postCompositePng("p10b_extreme_pos_light.png", "#f2f4f8", neckShoulderCrop);
              }
              if (capturePng && eyeBlink === 1 && mouthOpen === 0 && headTilt === -1 && faceX === -1 && faceY === -1) {
                await postCompositePng("p10b_extreme_neg_dark.png", "#0b0e14", neckShoulderCrop);
                await postCompositePng("p10b_extreme_neg_light.png", "#f2f4f8", neckShoulderCrop);
              }
            }
          }
        }
      }
    }

    // Velocity peak ramp + visibility hide/resume
    await app.loadModel("./assets/pawn-stage1/model.json");
    app.resizeRenderer(512, 512, testDpr);
    let rampBadTris = 0;
    let rampNonFinite = 0;
    for (let f = 0; f < 30; f++) {
      const s = Math.sin((f / 30) * Math.PI * 2);
      app.setParameters({ headTilt: s, faceX: s, faceY: -s });
      const items = app.stepFrame(1 / 60);
      const tri = computeTriangleStats(items);
      rampBadTris += tri.badTriangles;
      rampNonFinite += tri.nonFiniteVerts;
    }
    const qPreHide = app.rigEngine.getPhysicsSnapshot();
    app.setVisibilityHidden(true, "qa-p10b");
    app.setVisibilityHidden(false, "qa-p10b");
    const qPostResume = app.rigEngine.getPhysicsSnapshot();
    const resumePhysicsOk = Object.keys(qPreHide).every(
      (id) => approxEq(qPostResume[id].q, qPreHide[id].q, 1e-9) && qPostResume[id].v === 0
    );

    const pass =
      posesChecked === 32 &&
      totalBadTriangles === 0 &&
      totalNonFinite === 0 &&
      rampBadTris === 0 &&
      rampNonFinite === 0 &&
      worstNeckHolePose === null &&
      resumePhysicsOk;

    report.P10b = {
      pass,
      posesChecked,
      totalBadTriangles,
      totalNonFinite,
      globalMinArea,
      neutralNeckOpaquePixelCount: neutralNeckOpaquePixels.length,
      maxNeckAlphaDrop,
      worstNeckHolePose,
      rampBadTris,
      rampNonFinite,
      resumePhysicsOk,
    };
    console.log("[QA] P10b done:", pass);
  }

  // =========================================================================
  // P11: pawn-stage1 vs model.hip-test.json identity comparison + bust<->full switching
  // =========================================================================
  {
    // Structural check of model.hip-test.json vs model.json
    const hipNode = pawnHipRaw.nodes[0];
    const hipStructOk =
      hipNode.id === "hip" &&
      hipNode.parent === null &&
      hipNode.render === null &&
      pawnHipRaw.nodes.length === pawnRaw.nodes.length + 1 &&
      pawnHipRaw.nodes[1].id === "upper_body" &&
      pawnHipRaw.nodes[1].parent === "hip" &&
      JSON.stringify(pawnHipRaw.nodes.slice(2)) === JSON.stringify(pawnRaw.nodes.slice(1)) &&
      JSON.stringify(pawnHipRaw.bindings) === JSON.stringify(pawnRaw.bindings) &&
      JSON.stringify(pawnHipRaw.physics) === JSON.stringify(pawnRaw.physics) &&
      JSON.stringify(pawnHipRaw.controllers) === JSON.stringify(pawnRaw.controllers);

    // Run deterministic sequence on base model
    const runDeterministicPawn = async (url) => {
      await app.loadModel(url);
      app.resizeRenderer(512, 512, testDpr);
      app.setViewport("bust");
      app.stepFrame(0);
      const neutralPix = app.renderer.readFramePixels();
      const neutralMats = app.rigEngine.getAllWorldMatrices();
      const neutralVerts = snapshotRenderVertices(app.rigEngine.getRenderItems());

      // Step 200 frames (~3.33s) with active ramps + auto breath + auto blink (seed 42)
      for (let f = 1; f <= 200; f++) {
        const t = f / 60;
        app.setParameters({
          headTilt: Math.sin(t * 2.5),
          faceX: Math.cos(t * 1.9),
          faceY: Math.sin(t * 1.3),
          mouthOpen: f % 60 < 30 ? 0.1 : 0.7,
        });
        app.stepFrame(1 / 60);
      }

      const activePix = app.renderer.readFramePixels();
      const activeMats = app.rigEngine.getAllWorldMatrices();
      const activeVerts = snapshotRenderVertices(app.rigEngine.getRenderItems());
      const activeItems = app.rigEngine.getRenderItems().map((it) => ({
        nodeId: it.nodeId,
        zIndex: it.zIndex,
        slotName: it.slotName,
        assetId: it.assetId,
      }));
      const activePhys = app.rigEngine.getPhysicsSnapshot();

      return { neutralPix, neutralMats, neutralVerts, activePix, activeMats, activeVerts, activeItems, activePhys };
    };

    const baseRes = await runDeterministicPawn("./assets/pawn-stage1/model.json");
    const hipRes = await runDeterministicPawn("./assets/pawn-stage1/model.hip-test.json");

    let maxNeutralMatDiff = 0;
    let maxActiveMatDiff = 0;
    for (const id of Object.keys(baseRes.neutralMats)) {
      for (const k of ["a", "b", "c", "d", "tx", "ty"]) {
        maxNeutralMatDiff = Math.max(maxNeutralMatDiff, Math.abs(baseRes.neutralMats[id][k] - hipRes.neutralMats[id][k]));
        maxActiveMatDiff = Math.max(maxActiveMatDiff, Math.abs(baseRes.activeMats[id][k] - hipRes.activeMats[id][k]));
      }
    }
    const maxNeutralVertDiff = maxVertexDiff(baseRes.neutralVerts, hipRes.neutralVerts);
    const maxActiveVertDiff = maxVertexDiff(baseRes.activeVerts, hipRes.activeVerts);
    const neutralPixCmp = comparePixelBuffers(baseRes.neutralPix, hipRes.neutralPix, 0);
    const activePixCmp = comparePixelBuffers(baseRes.activePix, hipRes.activePix, 0);
    const itemsMatch = JSON.stringify(baseRes.activeItems) === JSON.stringify(hipRes.activeItems);

    let maxPhysDiff = 0;
    for (const id of Object.keys(baseRes.activePhys)) {
      maxPhysDiff = Math.max(
        maxPhysDiff,
        Math.abs(baseRes.activePhys[id].q - hipRes.activePhys[id].q),
        Math.abs(baseRes.activePhys[id].v - hipRes.activePhys[id].v)
      );
    }

    // bust -> full -> bust viewport switch invariance
    await app.loadModel("./assets/pawn-stage1/model.json");
    app.resizeRenderer(512, 512, testDpr);
    app.setViewport("bust");
    app.setParameters({ headTilt: 0.4, faceX: -0.5, faceY: 0.3, mouthOpen: 0.8 });
    app.stepFrame(1 / 60);

    const bust1Mats = app.rigEngine.getAllWorldMatrices();
    const bust1Phys = app.rigEngine.getPhysicsSnapshot();
    const bust1Slots = app.rigEngine.getRenderItems().map((i) => [i.nodeId, i.slotName]);
    const bust1ScreenPt = app.renderer.projectWorldToScreen(561, 701);
    const bust1Pix = app.renderer.readFramePixels();

    app.setViewport("full");
    const fullMats = app.rigEngine.getAllWorldMatrices();
    const fullPhys = app.rigEngine.getPhysicsSnapshot();
    const fullSlots = app.rigEngine.getRenderItems().map((i) => [i.nodeId, i.slotName]);
    const fullScreenPt = app.renderer.projectWorldToScreen(561, 701);

    app.setViewport("bust");
    const bust2Mats = app.rigEngine.getAllWorldMatrices();
    const bust2Pix = app.renderer.readFramePixels();
    const bustRoundTripPixCmp = comparePixelBuffers(bust1Pix, bust2Pix, 0);

    const viewportInvariant =
      JSON.stringify(bust1Mats) === JSON.stringify(fullMats) &&
      JSON.stringify(bust1Mats) === JSON.stringify(bust2Mats) &&
      JSON.stringify(bust1Phys) === JSON.stringify(fullPhys) &&
      JSON.stringify(bust1Slots) === JSON.stringify(fullSlots) &&
      dist2D(bust1ScreenPt.x, bust1ScreenPt.y, fullScreenPt.x, fullScreenPt.y) > 10 &&
      bustRoundTripPixCmp.equal;

    // Also confirm no SW & no manifest & subpath
    const swRegs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    const manifestLinks = mainFrame.contentDocument.querySelectorAll('link[rel="manifest"]').length;
    const isNonRootSubpath = mainFrame.contentWindow.location.pathname.includes("/modular-avatar-2d/");

    const pass =
      hipStructOk &&
      maxNeutralMatDiff <= 1e-6 &&
      maxActiveMatDiff <= 1e-6 &&
      maxNeutralVertDiff <= 0.01 &&
      maxActiveVertDiff <= 0.01 &&
      neutralPixCmp.equal &&
      activePixCmp.equal &&
      itemsMatch &&
      maxPhysDiff <= 1e-9 &&
      viewportInvariant &&
      swRegs.length === 0 &&
      manifestLinks === 0 &&
      isNonRootSubpath;

    report.P11 = {
      pass,
      hipStructOk,
      maxNeutralMatDiff,
      maxActiveMatDiff,
      maxNeutralVertDiff,
      maxActiveVertDiff,
      neutralPixelEqual: neutralPixCmp.equal,
      activePixelEqual: activePixCmp.equal,
      itemsMatch,
      maxPhysDiff,
      viewportInvariant,
      swCount: swRegs.length,
      manifestLinks,
      isNonRootSubpath,
      assetChecksImageSize: assetChecks.imageSizePx,
    };
    console.log("[QA] P11 done:", pass);
  }

  // Restore default pawn-stage1 view
  await app.loadModel("./assets/pawn-stage1/model.json");
  app.resizeRenderer(512, 512, testDpr);

  const allPass = Object.values(report).every((r) => r.pass);
  window.__qaReport = { allPass, dpr: testDpr, report };
  summaryEl.textContent = allPass
    ? `ALL PHASE 3 CHECKS PASSED (DPR=${testDpr}: P9a, P9b, P9c, P10a, P10b, P11)`
    : `SOME PHASE 3 CHECKS FAILED (DPR=${testDpr}) — see details below`;
  summaryEl.className = allPass ? "pass" : "fail";
  outputEl.textContent = JSON.stringify(window.__qaReport, null, 2);

  if (query.get("postResult") === "1") {
    fetch(`/__qa_report?name=${encodeURIComponent(reportName)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(window.__qaReport, null, 2),
    }).catch(() => {});
  }
}

runSuite().catch((err) => {
  summaryEl.textContent = `Phase 3 QA Runner Error: ${err.message}`;
  summaryEl.className = "fail";
  outputEl.textContent = err.stack || String(err);
  window.__qaReport = { allPass: false, error: err.stack || String(err) };
  const q = new URLSearchParams(window.location.search);
  if (q.get("postResult") === "1") {
    const rName = q.get("reportName") || `phase3_error.json`;
    fetch(`/__qa_report?name=${encodeURIComponent(rName)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(window.__qaReport, null, 2),
    }).catch(() => {});
  }
});
