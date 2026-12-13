/**
 * @fileoverview Local grid mesh generator and 4-component deformer (Phase 2).
 * Part-agnostic: operates solely on node mesh definitions, image dimensions, pivot, and numeric coefficients.
 *
 * Geometry convention:
 * - Row-major vertices: idx(i, j) = j * (cols + 1) + i, i in [0..cols], j in [0..rows].
 * - Undistorted local image coordinate: Q = (x + w * i / cols, y + h * j / rows).
 * - Invariant UV: (Q.x / W, Q.y / H).
 * - Each cell split along TR-BL diagonal into 2 triangles: (TL, TR, BL) and (TR, BR, BL).
 * - Combined displacement D(Q) = (Fx + Gx, Fy + Gy), pivot-pinned via Q' = Q + D(Q) - D(P).
 * - Safety clamps applied once after combining bindings + physics residuals.
 */

import { clamp } from "../core/math2d.js";
import { MAX_MESH_PERSPECTIVE, MESH_SWAY_SAFETY_FACTOR } from "../core/types.js";

/**
 * @typedef {Object} NodeMeshEntry
 * @property {string} nodeId
 * @property {boolean} hasDeformMesh
 * @property {number} cols
 * @property {number} rows
 * @property {[number, number, number, number]} bounds
 * @property {number} imageWidth
 * @property {number} imageHeight
 * @property {number} pivotX
 * @property {number} pivotY
 * @property {number} hx
 * @property {number} hy
 * @property {number} cx
 * @property {number} cy
 * @property {number} anchorY
 * @property {number} swaySpanD
 * @property {number} maxSwayX
 * @property {number} maxSwayY
 * @property {number} pivotU
 * @property {number} pivotV
 * @property {number} pivotT2
 * @property {number} vertexCount
 * @property {number} triangleCount
 * @property {Float32Array} baseVertices
 * @property {Float32Array} vertU
 * @property {Float32Array} vertV
 * @property {Float32Array} vertT2
 * @property {Float32Array} uvs
 * @property {Uint32Array} indices
 * @property {Float32Array} deformedLocalVertices
 * @property {Float32Array} worldVertices
 * @property {{ perspectiveX: number, perspectiveY: number, swayX: number, swayY: number }} appliedParams
 * @property {import("../core/types.js").RenderMeshData} renderMesh
 * @property {Map<string, { worldVertices: Float32Array, renderMesh: import("../core/types.js").RenderMeshData }>} slotBuffers
 */

export class MeshDeformer {
  /**
   * @param {import("../core/types.js").NodeDef[]} nodes
   * @param {Map<string, { width: number, height: number } | null>} nodeDimensions
   * @param {Map<string, { x: number, y: number }>} nodePivotsPx
   */
  constructor(nodes, nodeDimensions, nodePivotsPx) {
    /** @type {Map<string, NodeMeshEntry>} */
    this._entries = new Map();

    for (const node of nodes) {
      if (node.render === null) continue;
      const dims = nodeDimensions.get(node.id);
      if (!dims || dims.width <= 0 || dims.height <= 0) continue;

      const pivotPx = nodePivotsPx.get(node.id) || { x: 0, y: 0 };
      const entry = this._createEntry(node, dims.width, dims.height, pivotPx.x, pivotPx.y);
      this._entries.set(node.id, entry);
    }
  }

  /**
   * Build preallocated grid geometry and invariant deformation constants for a single node.
   * @param {import("../core/types.js").NodeDef} node
   * @param {number} W
   * @param {number} H
   * @param {number} pivotX
   * @param {number} pivotY
   * @returns {NodeMeshEntry}
   */
  _createEntry(node, W, H, pivotX, pivotY) {
    const hasDeformMesh = node.mesh !== undefined;
    const cols = hasDeformMesh ? node.mesh.cols : 1;
    const rows = hasDeformMesh ? node.mesh.rows : 1;
    /** @type {[number, number, number, number]} */
    const bounds =
      hasDeformMesh && node.mesh.bounds
        ? [node.mesh.bounds[0], node.mesh.bounds[1], node.mesh.bounds[2], node.mesh.bounds[3]]
        : [0, 0, W, H];

    const [bx, by, bw, bh] = bounds;
    const hx = bw * 0.5;
    const hy = bh * 0.5;
    const cx = bx + hx;
    const cy = by + hy;

    // Sway root anchor a = clamp(P.y, y, y + h); far end e (bottom on tie)
    const anchorY = clamp(pivotY, by, by + bh);
    const distTop = Math.abs(anchorY - by);
    const distBottom = Math.abs(by + bh - anchorY);
    const farEndY = distBottom >= distTop ? by + bh : by;
    const swaySpanD = farEndY - anchorY;
    const absD = Math.abs(swaySpanD);

    const maxSwayX = (MESH_SWAY_SAFETY_FACTOR * hx * absD) / (2 * hy);
    const maxSwayY = (MESH_SWAY_SAFETY_FACTOR * absD) / 2;

    const pivotU = clamp((pivotX - cx) / hx, -1, 1);
    const pivotV = clamp((pivotY - cy) / hy, -1, 1);
    const pivotT = clamp((pivotY - anchorY) / swaySpanD, 0, 1);
    const pivotT2 = pivotT * pivotT;

    const colsPlus1 = cols + 1;
    const rowsPlus1 = rows + 1;
    const vertexCount = colsPlus1 * rowsPlus1;
    const triangleCount = cols * rows * 2;

    const baseVertices = new Float32Array(vertexCount * 2);
    const vertU = new Float32Array(vertexCount);
    const vertV = new Float32Array(vertexCount);
    const vertT2 = new Float32Array(vertexCount);
    const uvs = new Float32Array(vertexCount * 2);
    const deformedLocalVertices = new Float32Array(vertexCount * 2);
    const worldVertices = new Float32Array(vertexCount * 2);

    let vIdx = 0;
    for (let j = 0; j <= rows; j++) {
      const qy = by + (bh * j) / rows;
      const vCoord = clamp((qy - cy) / hy, -1, 1);
      const tCoord = clamp((qy - anchorY) / swaySpanD, 0, 1);
      const t2 = tCoord * tCoord;
      const uvY = qy / H;

      for (let i = 0; i <= cols; i++) {
        const qx = bx + (bw * i) / cols;
        const uCoord = clamp((qx - cx) / hx, -1, 1);
        const uvX = qx / W;

        const p = vIdx * 2;
        baseVertices[p] = qx;
        baseVertices[p + 1] = qy;
        deformedLocalVertices[p] = qx;
        deformedLocalVertices[p + 1] = qy;
        uvs[p] = uvX;
        uvs[p + 1] = uvY;

        vertU[vIdx] = uCoord;
        vertV[vIdx] = vCoord;
        vertT2[vIdx] = t2;
        vIdx++;
      }
    }

    // Row-major cell indices split along TR-BL diagonal: (TL, TR, BL) and (TR, BR, BL)
    const indices = new Uint32Array(triangleCount * 3);
    let idxPos = 0;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const tl = j * colsPlus1 + i;
        const tr = tl + 1;
        const bl = tl + colsPlus1;
        const br = bl + 1;

        indices[idxPos++] = tl;
        indices[idxPos++] = tr;
        indices[idxPos++] = bl;

        indices[idxPos++] = tr;
        indices[idxPos++] = br;
        indices[idxPos++] = bl;
      }
    }

    const appliedParams = {
      perspectiveX: 0,
      perspectiveY: 0,
      swayX: 0,
      swayY: 0,
    };

    /** @type {import("../core/types.js").RenderMeshData} */
    const renderMesh = {
      cols,
      rows,
      bounds: [bx, by, bw, bh],
      hasDeformMesh,
      vertexCount,
      triangleCount,
      uvs,
      indices,
      deformedLocalVertices,
      worldVertices,
      appliedParams,
    };

    return {
      nodeId: node.id,
      hasDeformMesh,
      cols,
      rows,
      bounds,
      imageWidth: W,
      imageHeight: H,
      pivotX,
      pivotY,
      hx,
      hy,
      cx,
      cy,
      anchorY,
      swaySpanD,
      maxSwayX,
      maxSwayY,
      pivotU,
      pivotV,
      pivotT2,
      vertexCount,
      triangleCount,
      baseVertices,
      vertU,
      vertV,
      vertT2,
      uvs,
      indices,
      deformedLocalVertices,
      worldVertices,
      appliedParams,
      renderMesh,
      slotBuffers: new Map(),
    };
  }

  /**
   * Compute safety-clamped local deformation for a node once per frame.
   * Shared across all simultaneous RenderItems emitted by the same node (e.g., cross-fading slots).
   *
   * @param {string} nodeId
   * @param {{ perspectiveX: number, perspectiveY: number, swayX: number, swayY: number }} rawParams
   * @returns {NodeMeshEntry | null}
   */
  computeLocalMesh(nodeId, rawParams) {
    const entry = this._entries.get(nodeId);
    if (!entry) return null;

    const { baseVertices, deformedLocalVertices, vertexCount } = entry;

    if (!entry.hasDeformMesh) {
      entry.appliedParams.perspectiveX = 0;
      entry.appliedParams.perspectiveY = 0;
      entry.appliedParams.swayX = 0;
      entry.appliedParams.swayY = 0;
      return entry;
    }

    // Apply safety clamps once after all bindings + physics residuals have been summed
    const rawKx = Number.isFinite(rawParams.perspectiveX) ? rawParams.perspectiveX : 0;
    const rawKy = Number.isFinite(rawParams.perspectiveY) ? rawParams.perspectiveY : 0;
    const rawSx = Number.isFinite(rawParams.swayX) ? rawParams.swayX : 0;
    const rawSy = Number.isFinite(rawParams.swayY) ? rawParams.swayY : 0;

    const kx = clamp(rawKx, -MAX_MESH_PERSPECTIVE, MAX_MESH_PERSPECTIVE);
    const ky = clamp(rawKy, -MAX_MESH_PERSPECTIVE, MAX_MESH_PERSPECTIVE);
    const sx = clamp(rawSx, -entry.maxSwayX, entry.maxSwayX);
    const sy = clamp(rawSy, -entry.maxSwayY, entry.maxSwayY);

    entry.appliedParams.perspectiveX = kx;
    entry.appliedParams.perspectiveY = ky;
    entry.appliedParams.swayX = sx;
    entry.appliedParams.swayY = sy;

    const { hx, hy, vertU, vertV, vertT2 } = entry;

    // Evaluate D(P) once so Q' = Q + D(Q) - D(P) guarantees P' = P
    const dpX = hx * kx * entry.pivotV * (1 + entry.pivotU) * 0.5 + sx * entry.pivotT2;
    const dpY = hy * ky * entry.pivotU * (1 + entry.pivotV) * 0.5 + sy * entry.pivotT2;

    for (let k = 0; k < vertexCount; k++) {
      const p = k * 2;
      const qx = baseVertices[p];
      const qy = baseVertices[p + 1];
      const u = vertU[k];
      const v = vertV[k];
      const t2 = vertT2[k];

      const dx = hx * kx * v * (1 + u) * 0.5 + sx * t2;
      const dy = hy * ky * u * (1 + v) * 0.5 + sy * t2;

      deformedLocalVertices[p] = qx + dx - dpX;
      deformedLocalVertices[p + 1] = qy + dy - dpY;
    }

    return entry;
  }

  /**
   * Project the node's precomputed local vertices through `worldMatrix` into an isolated
   * per-slot worldVertices buffer (so simultaneous cross-fading slots never overwrite each other).
   *
   * @param {string} nodeId
   * @param {import("../core/types.js").Mat2D} worldMatrix
   * @param {string | null} [slotKey]
   * @returns {import("../core/types.js").RenderMeshData | null}
   */
  projectToWorld(nodeId, worldMatrix, slotKey = null) {
    const entry = this._entries.get(nodeId);
    if (!entry) return null;

    const srcVerts = entry.hasDeformMesh ? entry.deformedLocalVertices : entry.baseVertices;
    const vertexCount = entry.vertexCount;
    const m = worldMatrix;

    /** @type {Float32Array} */
    let dstWorldVertices;
    /** @type {import("../core/types.js").RenderMeshData} */
    let outRenderMesh;

    if (slotKey === null || slotKey === undefined) {
      dstWorldVertices = entry.worldVertices;
      outRenderMesh = entry.renderMesh;
    } else {
      let slotBuf = entry.slotBuffers.get(slotKey);
      if (!slotBuf) {
        const wv = new Float32Array(vertexCount * 2);
        slotBuf = {
          worldVertices: wv,
          renderMesh: {
            cols: entry.cols,
            rows: entry.rows,
            bounds: entry.renderMesh.bounds,
            hasDeformMesh: entry.hasDeformMesh,
            vertexCount: entry.vertexCount,
            triangleCount: entry.triangleCount,
            uvs: entry.uvs,
            indices: entry.indices,
            deformedLocalVertices: entry.deformedLocalVertices,
            worldVertices: wv,
            appliedParams: entry.appliedParams,
          },
        };
        entry.slotBuffers.set(slotKey, slotBuf);
      }
      dstWorldVertices = slotBuf.worldVertices;
      outRenderMesh = slotBuf.renderMesh;
    }

    for (let k = 0; k < vertexCount; k++) {
      const p = k * 2;
      const lx = srcVerts[p];
      const ly = srcVerts[p + 1];
      dstWorldVertices[p] = m.a * lx + m.c * ly + m.tx;
      dstWorldVertices[p + 1] = m.b * lx + m.d * ly + m.ty;
    }

    return outRenderMesh;
  }

  /**
   * Compute safety-clamped local deformation and apply the node's world matrix in-place.
   *
   * @param {string} nodeId
   * @param {import("../core/types.js").Mat2D} worldMatrix
   * @param {{ perspectiveX: number, perspectiveY: number, swayX: number, swayY: number }} rawParams
   * @param {string | null} [slotKey]
   * @returns {import("../core/types.js").RenderMeshData | null}
   */
  evaluateNodeMesh(nodeId, worldMatrix, rawParams, slotKey = null) {
    const entry = this.computeLocalMesh(nodeId, rawParams);
    if (!entry) return null;
    return this.projectToWorld(nodeId, worldMatrix, slotKey);
  }

  /**
   * Update a node's pivot in-place without recreating geometry, UV, or index buffers.
   * Recomputes pivot-dependent sway anchor, span, safety limits, and vertex t^2 weights.
   *
   * @param {string} nodeId
   * @param {number} pivotX
   * @param {number} pivotY
   */
  updateNodePivot(nodeId, pivotX, pivotY) {
    const entry = this._entries.get(nodeId);
    if (!entry) return;

    const [bx, by, bw, bh] = entry.bounds;
    const hx = entry.hx;
    const hy = entry.hy;
    const cx = entry.cx;
    const cy = entry.cy;

    const anchorY = clamp(pivotY, by, by + bh);
    const distTop = Math.abs(anchorY - by);
    const distBottom = Math.abs(by + bh - anchorY);
    const farEndY = distBottom >= distTop ? by + bh : by;
    const swaySpanD = farEndY - anchorY;
    const absD = Math.abs(swaySpanD);

    entry.pivotX = pivotX;
    entry.pivotY = pivotY;
    entry.anchorY = anchorY;
    entry.swaySpanD = swaySpanD;
    entry.maxSwayX = (MESH_SWAY_SAFETY_FACTOR * hx * absD) / (2 * hy);
    entry.maxSwayY = (MESH_SWAY_SAFETY_FACTOR * absD) / 2;

    entry.pivotU = clamp((pivotX - cx) / hx, -1, 1);
    entry.pivotV = clamp((pivotY - cy) / hy, -1, 1);
    const pivotT = clamp((pivotY - anchorY) / swaySpanD, 0, 1);
    entry.pivotT2 = pivotT * pivotT;

    const { cols, rows, vertT2 } = entry;
    let vIdx = 0;
    for (let j = 0; j <= rows; j++) {
      const qy = by + (bh * j) / rows;
      const tCoord = clamp((qy - anchorY) / swaySpanD, 0, 1);
      const t2 = tCoord * tCoord;
      for (let i = 0; i <= cols; i++) {
        vertT2[vIdx++] = t2;
      }
    }
  }

  /**
   * Return safety limits and geometry metadata for a node (useful for QA inspection).
   * @param {string} nodeId
   */
  getNodeMeshMeta(nodeId) {
    const entry = this._entries.get(nodeId);
    if (!entry) return null;
    return {
      nodeId: entry.nodeId,
      hasDeformMesh: entry.hasDeformMesh,
      cols: entry.cols,
      rows: entry.rows,
      bounds: [...entry.bounds],
      vertexCount: entry.vertexCount,
      triangleCount: entry.triangleCount,
      maxPerspective: MAX_MESH_PERSPECTIVE,
      maxSwayX: entry.maxSwayX,
      maxSwayY: entry.maxSwayY,
      anchorY: entry.anchorY,
      swaySpanD: entry.swaySpanD,
    };
  }
}
