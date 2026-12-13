/**
 * @fileoverview Editor gizmo overlay (PixiJS v8 Graphics on a dedicated topmost stage layer)
 * and exact camera/parent/node inverse-matrix pointer drag controller.
 *
 * Strictly part-agnostic. Loaded dynamically only when edit mode is opened.
 * Uses zero Pixi tickers; redraws only on explicit edit/viewport/frame updates.
 */

import { Graphics } from "../../vendor/pixi.min.mjs";
import {
  clamp,
  cloneMat2D,
  composeLinear2x2,
  identityMat2D,
  invertMat2D,
  isIdentityLinearTRS,
  transformPoint,
} from "../core/math2d.js";

const PIVOT_HIT_RADIUS_LOGICAL_PX = 12;

/**
 * Convert DOM client coordinates to Pixi logical screen coordinates using the canvas CSS rect
 * and logical renderer resolution (Lw, Lh). Never multiplies by DPR.
 *
 * @param {number} clientX
 * @param {number} clientY
 * @param {{ left: number, top: number, width: number, height: number }} cssRect
 * @param {number} logicalWidth
 * @param {number} logicalHeight
 * @returns {{ x: number, y: number } | null}
 */
export function clientToLogicalScreen(clientX, clientY, cssRect, logicalWidth, logicalHeight) {
  if (
    !cssRect ||
    !Number.isFinite(cssRect.width) ||
    !Number.isFinite(cssRect.height) ||
    cssRect.width <= 0 ||
    cssRect.height <= 0 ||
    !Number.isFinite(logicalWidth) ||
    !Number.isFinite(logicalHeight) ||
    logicalWidth <= 0 ||
    logicalHeight <= 0
  ) {
    return null;
  }
  return {
    x: ((clientX - cssRect.left) * logicalWidth) / cssRect.width,
    y: ((clientY - cssRect.top) * logicalHeight) / cssRect.height,
  };
}

/**
 * Inverse-project a logical screen point to model world space via C^-1.
 *
 * @param {number} screenX
 * @param {number} screenY
 * @param {import("../core/types.js").Mat2D} cameraMatrix
 * @returns {{ x: number, y: number } | null}
 */
export function logicalScreenToWorld(screenX, screenY, cameraMatrix) {
  const invC = invertMat2D(cameraMatrix);
  if (!invC) return null;
  return transformPoint(invC, screenX, screenY);
}

/**
 * Compute new local position for a position drag under parent world matrix Wpar:
 *   pos' = pos0 + (Wpar^-1 * q_world_now - Wpar^-1 * q_world_start)
 *
 * @param {[number, number]} pos0
 * @param {import("../core/types.js").Mat2D | null} parentWorldMatrix
 * @param {{ x: number, y: number }} worldStart
 * @param {{ x: number, y: number }} worldNow
 * @returns {[number, number] | null}
 */
export function computePositionDrag(pos0, parentWorldMatrix, worldStart, worldNow) {
  const wPar = parentWorldMatrix || identityMat2D();
  const invPar = invertMat2D(wPar);
  if (!invPar) return null;
  const pStart = transformPoint(invPar, worldStart.x, worldStart.y);
  const pNow = transformPoint(invPar, worldNow.x, worldNow.y);
  const nextX = pos0[0] + (pNow.x - pStart.x);
  const nextY = pos0[1] + (pNow.y - pStart.y);
  if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return null;
  return [nextX, nextY];
}

/**
 * Compute position compensation when changing pivot from oldPivotPx to newPivotPx so that
 * the node's local affine translation `pos + (I - A) * P` stays strictly invariant:
 *   pos' = pos0 + (I - A) * (P0 - P')
 * Returns null if A = R * S is exact identity (meaning position does not need modification).
 *
 * @param {{ x: number, y: number }} oldPivotPx
 * @param {{ x: number, y: number }} newPivotPx
 * @param {[number, number]} pos0
 * @param {number} baseRotationDeg
 * @param {[number, number]} baseScale
 * @returns {[number, number] | null}
 */
export function computePivotPositionCompensation(oldPivotPx, newPivotPx, pos0, baseRotationDeg, baseScale) {
  if (isIdentityLinearTRS(baseRotationDeg, baseScale)) {
    return null;
  }
  const lin = composeLinear2x2(baseRotationDeg, baseScale[0], baseScale[1]);
  const dx = oldPivotPx.x - newPivotPx.x;
  const dy = oldPivotPx.y - newPivotPx.y;
  // (I - A) * (P0 - P')
  const compX = (1 - lin.a) * dx - lin.c * dy;
  const compY = -lin.b * dx + (1 - lin.d) * dy;
  const nextX = pos0[0] + compX;
  const nextY = pos0[1] + compY;
  if (!Number.isFinite(nextX) || !Number.isFinite(nextY)) return null;
  return [nextX, nextY];
}

/**
 * Compute new normalized pivot (and optional compensated position for non-identity base TRS)
 * for a pivot drag using fixed start node world matrix Wnode0:
 *   P' = clampToImage(P0 + (Wnode0^-1 * q_world_now - Wnode0^-1 * q_world_start))
 *   pivot' = [P'.x / W, P'.y / H]
 *
 * @param {{ x: number, y: number }} pivotPx0
 * @param {[number, number]} pos0
 * @param {number} baseRotationDeg
 * @param {[number, number]} baseScale
 * @param {import("../core/types.js").Mat2D} nodeWorldMatrix0
 * @param {{ width: number, height: number }} imageDims
 * @param {{ x: number, y: number }} worldStart
 * @param {{ x: number, y: number }} worldNow
 * @returns {{ pivot: [number, number], pivotPx: { x: number, y: number }, position: [number, number] | null } | null}
 */
export function computePivotDrag(
  pivotPx0,
  pos0,
  baseRotationDeg,
  baseScale,
  nodeWorldMatrix0,
  imageDims,
  worldStart,
  worldNow
) {
  if (!imageDims || imageDims.width <= 0 || imageDims.height <= 0) return null;
  const invNode0 = invertMat2D(nodeWorldMatrix0);
  if (!invNode0) return null;

  const lStart = transformPoint(invNode0, worldStart.x, worldStart.y);
  const lNow = transformPoint(invNode0, worldNow.x, worldNow.y);

  const newPx = clamp(pivotPx0.x + (lNow.x - lStart.x), 0, imageDims.width);
  const newPy = clamp(pivotPx0.y + (lNow.y - lStart.y), 0, imageDims.height);
  const pivotU = newPx / imageDims.width;
  const pivotV = newPy / imageDims.height;

  if (!Number.isFinite(pivotU) || !Number.isFinite(pivotV)) return null;

  const position = computePivotPositionCompensation(
    pivotPx0,
    { x: newPx, y: newPy },
    pos0,
    baseRotationDeg,
    baseScale
  );

  return {
    pivot: [pivotU, pivotV],
    pivotPx: { x: newPx, y: newPy },
    position,
  };
}

/**
 * Check if two camera matrices match within tiny floating-point tolerance.
 * @param {import("../core/types.js").Mat2D} a
 * @param {import("../core/types.js").Mat2D} b
 * @returns {boolean}
 */
function mat2DEquals(a, b) {
  return (
    Math.abs(a.a - b.a) <= 1e-9 &&
    Math.abs(a.b - b.b) <= 1e-9 &&
    Math.abs(a.c - b.c) <= 1e-9 &&
    Math.abs(a.d - b.d) <= 1e-9 &&
    Math.abs(a.tx - b.tx) <= 1e-9 &&
    Math.abs(a.ty - b.ty) <= 1e-9
  );
}

export class GizmoOverlay {
  /**
   * @param {{
   *   renderer: import("../render/pixiRenderer.js").PixiRenderer,
   *   getRigEngine: () => import("../compute/rigEngine.js").RigEngine | null,
   *   getSelectedNodeId: () => string | null,
   *   getDragTool: () => "position" | "pivot",
   *   isInteractive: () => boolean,
   *   capturePreDragState: (nodeId: string) => unknown,
   *   onDragUpdate: (nodeId: string, update: { position?: [number, number] | null, pivot?: [number, number] | null }) => void,
   *   onDragCommit: (nodeId: string) => void,
   *   onDragCancel: (nodeId: string, preDragState: unknown, reason: string) => void,
   * }} callbacks
   */
  constructor(callbacks) {
    this._cb = callbacks;
    this._renderer = callbacks.renderer;
    this._canvas = this._renderer.getCanvas();
    this._visible = true;
    this._destroyed = false;

    /** @type {Graphics | null} */
    this._graphics = new Graphics();
    this._graphics.label = "editor-gizmo-overlay";
    this._renderer.attachOverlayObject(this._graphics);

    /** @type {null | {
     *   nodeId: string,
     *   mode: "position" | "pivot",
     *   pointerId: number,
     *   cameraMatrix: import("../core/types.js").Mat2D,
     *   logicalWidth: number,
     *   logicalHeight: number,
     *   resolution: number,
     *   cssWidth: number,
     *   cssHeight: number,
     *   worldStart: { x: number, y: number },
     *   pos0: [number, number],
     *   pivotPx0: { x: number, y: number },
     *   baseRotationDeg: number,
     *   baseScale: [number, number],
     *   parentWorldMatrix0: import("../core/types.js").Mat2D,
     *   nodeWorldMatrix0: import("../core/types.js").Mat2D,
     *   imageDims: { width: number, height: number } | null,
     *   preDragState: unknown,
     * }} */
    this._drag = null;

    /** @type {null | {
     *   nodeId: string,
     *   isVirtual: boolean,
     *   crosshairScreen: { x: number, y: number },
     *   pivotWorld: { x: number, y: number },
     *   boundsCornersScreen: Array<{ x: number, y: number }>,
     * }} */
    this._lastGeometry = null;

    /** @type {Array<{ target: EventTarget, type: string, handler: EventListener }>} */
    this._listeners = [];
    /** @type {ResizeObserver | null} */
    this._resizeObserver = null;
    /** @type {MediaQueryList | null} */
    this._dprMediaQuery = null;
    this._dprHandler = null;

    this._bindEvents();
  }

  /**
   * @param {EventTarget} target
   * @param {string} type
   * @param {EventListener} handler
   */
  _addListener(target, type, handler) {
    target.addEventListener(type, handler);
    this._listeners.push({ target, type, handler });
  }

  _bindEvents() {
    if (this._canvas) {
      this._addListener(this._canvas, "pointerdown", (e) => this._onPointerDown(/** @type {PointerEvent} */ (e)));
      this._addListener(this._canvas, "pointermove", (e) => this._onPointerMove(/** @type {PointerEvent} */ (e)));
      this._addListener(this._canvas, "pointerup", (e) => this._onPointerUp(/** @type {PointerEvent} */ (e)));
      this._addListener(this._canvas, "pointercancel", () => this.cancelActiveDrag("pointercancel"));
      this._addListener(this._canvas, "lostpointercapture", () => {
        // If capture is unexpectedly lost while still dragging, cancel cleanly
        if (this._drag) {
          this.cancelActiveDrag("lostpointercapture");
        }
      });

      if (typeof ResizeObserver !== "undefined") {
        let initialObserved = false;
        this._resizeObserver = new ResizeObserver(() => {
          if (!initialObserved) {
            initialObserved = true;
            return;
          }
          if (this._drag) {
            this.cancelActiveDrag("canvas-resize");
          }
          this.redraw();
        });
        this._resizeObserver.observe(this._canvas);
      }
    }

    this._addListener(window, "keydown", (e) => {
      const ke = /** @type {KeyboardEvent} */ (e);
      if (ke.key === "Escape" && this._drag) {
        ke.preventDefault();
        this.cancelActiveDrag("escape");
      }
    });

    this._addListener(window, "resize", () => {
      if (this._drag) {
        this.cancelActiveDrag("window-resize");
      }
      this.redraw();
    });

    this._addListener(document, "visibilitychange", () => {
      if (document.hidden && this._drag) {
        this.cancelActiveDrag("visibilitychange");
      }
    });

    this._watchDprChange();
  }

  _watchDprChange() {
    this._unwatchDprChange();
    if (typeof window.matchMedia !== "function") return;
    const dpr = window.devicePixelRatio || 1;
    const mq = window.matchMedia(`(resolution: ${dpr}dppx)`);
    const handler = () => {
      if (this._destroyed) return;
      if (this._drag) {
        this.cancelActiveDrag("dpr-change");
      }
      this._watchDprChange();
      this.redraw();
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", handler);
      this._dprMediaQuery = mq;
      this._dprHandler = handler;
    }
  }

  _unwatchDprChange() {
    if (this._dprMediaQuery && this._dprHandler && typeof this._dprMediaQuery.removeEventListener === "function") {
      this._dprMediaQuery.removeEventListener("change", this._dprHandler);
    }
    this._dprMediaQuery = null;
    this._dprHandler = null;
  }

  /**
   * @param {boolean} visible
   */
  setVisible(visible) {
    this._visible = Boolean(visible);
    if (!this._visible && this._drag) {
      this.cancelActiveDrag("gizmo-hidden");
    }
    this.redraw();
  }

  /**
   * @returns {boolean}
   */
  isDragging() {
    return this._drag !== null;
  }

  /**
   * @returns {number}
   */
  getActiveListenerCount() {
    const dprCount = this._dprMediaQuery ? 1 : 0;
    const roCount = this._resizeObserver ? 1 : 0;
    return this._listeners.length + dprCount + roCount;
  }

  getLastGizmoGeometry() {
    if (!this._lastGeometry) return null;
    return {
      nodeId: this._lastGeometry.nodeId,
      isVirtual: this._lastGeometry.isVirtual,
      crosshairScreen: { ...this._lastGeometry.crosshairScreen },
      pivotWorld: { ...this._lastGeometry.pivotWorld },
      boundsCornersScreen: this._lastGeometry.boundsCornersScreen.map((p) => ({ ...p })),
    };
  }

  /**
   * @param {PointerEvent} e
   */
  _onPointerDown(e) {
    if (this._destroyed || !this._canvas || !this._cb.isInteractive()) return;
    if (e.button !== 0) return;

    const rig = this._cb.getRigEngine();
    const nodeId = this._cb.getSelectedNodeId();
    if (!rig || !nodeId) return;

    const node = rig.sceneGraph.getNode(nodeId);
    if (!node) return;

    const cssRect = this._canvas.getBoundingClientRect();
    const logical = this._renderer.getLogicalSize();
    const cameraMatrix = this._renderer.getCameraMatrix();
    const screenPt = clientToLogicalScreen(e.clientX, e.clientY, cssRect, logical.width, logical.height);
    if (!screenPt) return;

    const worldStart = logicalScreenToWorld(screenPt.x, screenPt.y, cameraMatrix);
    if (!worldStart) return;

    const isVirtual = node.render === null;
    let dragMode = this._cb.getDragTool();
    if (isVirtual) {
      dragMode = "position";
    } else if (dragMode === "position" && this._lastGeometry && this._lastGeometry.nodeId === nodeId) {
      // Allow grabbing the pivot handle directly when clicking right on the crosshair
      const dist = Math.hypot(
        screenPt.x - this._lastGeometry.crosshairScreen.x,
        screenPt.y - this._lastGeometry.crosshairScreen.y
      );
      if (dist <= PIVOT_HIT_RADIUS_LOGICAL_PX) {
        dragMode = "pivot";
      }
    }

    const parentWorldMatrix0 =
      node.parent !== null ? rig.getWorldMatrix(node.parent) || identityMat2D() : identityMat2D();
    const nodeWorldMatrix0 = rig.getWorldMatrix(nodeId);
    if (!nodeWorldMatrix0) return;

    // Abort immediately if the required inverse matrix is singular
    if (dragMode === "position") {
      if (!invertMat2D(parentWorldMatrix0)) return;
    } else {
      if (!invertMat2D(nodeWorldMatrix0)) return;
    }

    const imageDims = rig.getNodeDimensions(nodeId);
    if (dragMode === "pivot" && (!imageDims || imageDims.width <= 0 || imageDims.height <= 0)) {
      return;
    }

    const preDragState = this._cb.capturePreDragState(nodeId);
    const pivotPx0 = rig.getNodePivotPx(nodeId);

    this._drag = {
      nodeId,
      mode: dragMode,
      pointerId: e.pointerId,
      cameraMatrix: cloneMat2D(cameraMatrix),
      logicalWidth: logical.width,
      logicalHeight: logical.height,
      resolution: logical.resolution,
      cssWidth: cssRect.width,
      cssHeight: cssRect.height,
      worldStart,
      pos0: [node.transform.position[0], node.transform.position[1]],
      pivotPx0: { x: pivotPx0.x, y: pivotPx0.y },
      baseRotationDeg: node.transform.rotation,
      baseScale: [node.transform.scale[0], node.transform.scale[1]],
      parentWorldMatrix0: cloneMat2D(parentWorldMatrix0),
      nodeWorldMatrix0: cloneMat2D(nodeWorldMatrix0),
      imageDims,
      preDragState,
    };

    try {
      this._canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events in automated harnesses may not have an active browser pointer ID
    }
    e.preventDefault();
  }

  /**
   * @param {PointerEvent} e
   */
  _onPointerMove(e) {
    if (!this._drag || e.pointerId !== this._drag.pointerId) return;
    if (!this._canvas || !this._cb.isInteractive()) {
      this.cancelActiveDrag("inactive");
      return;
    }

    const cssRect = this._canvas.getBoundingClientRect();
    const logical = this._renderer.getLogicalSize();
    const cameraMatrix = this._renderer.getCameraMatrix();

    // Cancel drag if viewport camera, logical size, DPR, or canvas CSS rect changed mid-drag
    if (
      Math.abs(cssRect.width - this._drag.cssWidth) > 1e-6 ||
      Math.abs(cssRect.height - this._drag.cssHeight) > 1e-6 ||
      logical.width !== this._drag.logicalWidth ||
      logical.height !== this._drag.logicalHeight ||
      logical.resolution !== this._drag.resolution ||
      !mat2DEquals(cameraMatrix, this._drag.cameraMatrix)
    ) {
      this.cancelActiveDrag("transform-changed");
      return;
    }

    const screenNow = clientToLogicalScreen(e.clientX, e.clientY, cssRect, logical.width, logical.height);
    if (!screenNow) {
      this.cancelActiveDrag("invalid-rect");
      return;
    }

    const worldNow = logicalScreenToWorld(screenNow.x, screenNow.y, cameraMatrix);
    if (!worldNow) {
      this.cancelActiveDrag("singular-camera");
      return;
    }

    if (this._drag.mode === "position") {
      const nextPos = computePositionDrag(
        this._drag.pos0,
        this._drag.parentWorldMatrix0,
        this._drag.worldStart,
        worldNow
      );
      if (!nextPos) {
        this.cancelActiveDrag("singular-parent");
        return;
      }
      this._cb.onDragUpdate(this._drag.nodeId, { position: nextPos });
    } else {
      const res = computePivotDrag(
        this._drag.pivotPx0,
        this._drag.pos0,
        this._drag.baseRotationDeg,
        this._drag.baseScale,
        this._drag.nodeWorldMatrix0,
        this._drag.imageDims,
        this._drag.worldStart,
        worldNow
      );
      if (!res) {
        this.cancelActiveDrag("singular-node");
        return;
      }
      this._cb.onDragUpdate(this._drag.nodeId, {
        pivot: res.pivot,
        position: res.position,
      });
    }
  }

  /**
   * @param {PointerEvent} e
   */
  _onPointerUp(e) {
    if (!this._drag || e.pointerId !== this._drag.pointerId) return;
    const nodeId = this._drag.nodeId;
    const pointerId = this._drag.pointerId;
    this._drag = null;
    this._safeReleasePointerCapture(pointerId);
    this._cb.onDragCommit(nodeId);
  }

  /**
   * Cancel any active drag and restore exact pre-drag values.
   * @param {string} [reason]
   * @returns {boolean} true if a drag was active and cancelled
   */
  cancelActiveDrag(reason = "cancel") {
    if (!this._drag) return false;
    const { nodeId, pointerId, preDragState } = this._drag;
    this._drag = null;
    this._safeReleasePointerCapture(pointerId);
    this._cb.onDragCancel(nodeId, preDragState, reason);
    return true;
  }

  /**
   * @param {number} pointerId
   */
  _safeReleasePointerCapture(pointerId) {
    if (!this._canvas) return;
    try {
      if (this._canvas.hasPointerCapture(pointerId)) {
        this._canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore if pointer capture is already released or synthetic
    }
  }

  /**
   * Redraw selection bounds rectangle and pivot crosshair on the dedicated overlay Graphics.
   */
  redraw() {
    if (this._destroyed || !this._graphics) return;
    this._graphics.clear();
    this._lastGeometry = null;

    if (!this._visible) {
      this._renderer.requestRender();
      return;
    }

    const rig = this._cb.getRigEngine();
    const nodeId = this._cb.getSelectedNodeId();
    if (!rig || !nodeId) {
      this._renderer.requestRender();
      return;
    }

    const node = rig.sceneGraph.getNode(nodeId);
    const worldMat = rig.getWorldMatrix(nodeId);
    if (!node || !worldMat) {
      this._renderer.requestRender();
      return;
    }

    const cam = this._renderer.getCameraMatrix();
    const isVirtual = node.render === null;
    const dims = rig.getNodeDimensions(nodeId);

    /** @type {Array<{ x: number, y: number }>} */
    const boundsCornersScreen = [];

    if (!isVirtual && dims) {
      const bounds = node.mesh && node.mesh.bounds ? node.mesh.bounds : [0, 0, dims.width, dims.height];
      const [bx, by, bw, bh] = bounds;
      const localCorners = [
        { x: bx, y: by },
        { x: bx + bw, y: by },
        { x: bx + bw, y: by + bh },
        { x: bx, y: by + bh },
      ];
      for (const lc of localCorners) {
        const w = transformPoint(worldMat, lc.x, lc.y);
        boundsCornersScreen.push(transformPoint(cam, w.x, w.y));
      }

      // Draw selection rectangle (dark halo + cyan line for visibility on both dark/light backgrounds)
      this._drawClosedPoly(boundsCornersScreen, 0x0b1018, 3, 0.7);
      this._drawClosedPoly(boundsCornersScreen, 0x38bdf8, 1.5, 0.95);
    }

    const pivotPx = isVirtual ? { x: 0, y: 0 } : rig.getNodePivotPx(nodeId);
    const pivotWorld = transformPoint(worldMat, pivotPx.x, pivotPx.y);
    const crosshairScreen = transformPoint(cam, pivotWorld.x, pivotWorld.y);

    if (isVirtual) {
      const r = 7;
      const diamond = [
        { x: crosshairScreen.x, y: crosshairScreen.y - r },
        { x: crosshairScreen.x + r, y: crosshairScreen.y },
        { x: crosshairScreen.x, y: crosshairScreen.y + r },
        { x: crosshairScreen.x - r, y: crosshairScreen.y },
      ];
      this._drawClosedPoly(diamond, 0x0b1018, 3.5, 0.8);
      this._drawClosedPoly(diamond, 0xc084fc, 1.75, 1.0);
    } else {
      const arm = 11;
      const radius = 5.5;
      // Dark outline halo
      this._graphics
        .moveTo(crosshairScreen.x - arm, crosshairScreen.y)
        .lineTo(crosshairScreen.x + arm, crosshairScreen.y)
        .moveTo(crosshairScreen.x, crosshairScreen.y - arm)
        .lineTo(crosshairScreen.x, crosshairScreen.y + arm)
        .stroke({ color: 0x0b1018, width: 3.5, alpha: 0.85 });
      this._graphics
        .circle(crosshairScreen.x, crosshairScreen.y, radius)
        .stroke({ color: 0x0b1018, width: 3.5, alpha: 0.85 });

      // Bright amber foreground
      this._graphics
        .moveTo(crosshairScreen.x - arm, crosshairScreen.y)
        .lineTo(crosshairScreen.x + arm, crosshairScreen.y)
        .moveTo(crosshairScreen.x, crosshairScreen.y - arm)
        .lineTo(crosshairScreen.x, crosshairScreen.y + arm)
        .stroke({ color: 0xff9f1c, width: 1.75, alpha: 1.0 });
      this._graphics
        .circle(crosshairScreen.x, crosshairScreen.y, radius)
        .stroke({ color: 0xff9f1c, width: 1.75, alpha: 1.0 });
    }

    this._lastGeometry = {
      nodeId,
      isVirtual,
      crosshairScreen,
      pivotWorld,
      boundsCornersScreen,
    };

    this._renderer.requestRender();
  }

  /**
   * @param {Array<{ x: number, y: number }>} pts
   * @param {number} color
   * @param {number} width
   * @param {number} alpha
   */
  _drawClosedPoly(pts, color, width, alpha) {
    if (!this._graphics || pts.length < 2) return;
    this._graphics.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      this._graphics.lineTo(pts[i].x, pts[i].y);
    }
    this._graphics.closePath().stroke({ color, width, alpha });
  }

  destroy() {
    if (this._destroyed) return;
    this.cancelActiveDrag("destroy");
    this._destroyed = true;

    for (const entry of this._listeners) {
      entry.target.removeEventListener(entry.type, entry.handler);
    }
    this._listeners = [];

    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }

    this._unwatchDprChange();

    if (this._graphics) {
      this._renderer.detachOverlayObject(this._graphics);
      this._graphics.destroy();
      this._graphics = null;
    }
    this._lastGeometry = null;
  }
}
