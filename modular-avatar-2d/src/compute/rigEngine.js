/**
 * @fileoverview Compute-layer orchestrator.
 * Owns SceneGraph, BindingEvaluator, SlotResolver, SpringPhysics, and MeshDeformer.
 * Outputs sorted RenderItem[] independent of PixiJS or viewport camera.
 *
 * Phase 4 guarantees:
 * - Slot transitions advance on an independent display clock (clockMs += 1000 * clamp(dtSec, 0, 0.05))
 *   once per compute frame while visible, decoupled from physics fixed substep count.
 * - Display-only matrix Wrender = Wparent * T(offset) * L and renderAlpha = worldAlpha * g
 *   never flow back into L, Wnode, children, or parentVelocity spring history.
 * - Edit pose mode clears active legs/exiting items and renders defaultSlot settled.
 */

import { clamp, cloneMat2D, multiplyMat2D } from "../core/math2d.js";
import { FIXED_PHYSICS_DT, MAX_FRAME_DT, MAX_PHYSICS_SUBSTEPS } from "../core/types.js";
import { SceneGraph } from "./sceneGraph.js";
import { BindingEvaluator } from "./bindingEvaluator.js";
import { SlotResolver, makeRenderItemKey } from "./slotResolver.js";
import { SpringPhysics } from "./springPhysics.js";
import { MeshDeformer } from "./meshDeformer.js";

/**
 * Deterministic ASCII lexicographical comparator (locale-independent).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function compareAscii(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Deterministic RenderItem comparator:
 * 1) Global zIndex ascending
 * 2) Node ID ASCII ascending
 * 3) Within same node: exiting items (oldest exitSeq first), then current entering/steady last
 * 4) Tie-break by serialized key ASCII ascending
 *
 * @param {import("../core/types.js").RenderItem} a
 * @param {import("../core/types.js").RenderItem} b
 * @returns {number}
 */
function compareRenderItems(a, b) {
  if (a.zIndex !== b.zIndex) return a.zIndex - b.zIndex;
  const idCmp = compareAscii(a.nodeId, b.nodeId);
  if (idCmp !== 0) return idCmp;

  const aExiting = a.transition && a.transition.state === "exiting";
  const bExiting = b.transition && b.transition.state === "exiting";
  if (aExiting !== bExiting) return aExiting ? -1 : 1;
  if (aExiting && bExiting) {
    const seqDiff = (a.transition.exitSeq || 0) - (b.transition.exitSeq || 0);
    if (seqDiff !== 0) return seqDiff;
  }
  return compareAscii(a.key || "", b.key || "");
}

export class RigEngine {
  /**
   * @param {import("../core/types.js").ModelData} model
   * @param {import("../input/parameterStore.js").ParameterStore} parameterStore
   * @param {Map<string, { width: number, height: number }>} assetDimensions
   */
  constructor(model, parameterStore, assetDimensions) {
    /** @type {import("../core/types.js").ModelData} */
    this.model = model;
    /** @type {import("../input/parameterStore.js").ParameterStore} */
    this.parameterStore = parameterStore;
    /** @type {Map<string, { width: number, height: number }>} */
    this._assetDimensions = assetDimensions;

    this.sceneGraph = new SceneGraph(model.nodes);
    this.bindingEvaluator = new BindingEvaluator(model.nodes, model.bindings);
    this.slotResolver = new SlotResolver(model.nodes);
    this.springPhysics = new SpringPhysics(model.physics);

    /** @type {Map<string, { width: number, height: number } | null>} */
    this._nodeDimensions = new Map();
    /** @type {Map<string, { x: number, y: number }>} */
    this._nodePivotsPx = new Map();

    for (const node of this.sceneGraph.orderedNodes) {
      const dims = this._resolveCanonicalDimensions(node);
      this._nodeDimensions.set(node.id, dims);
      if (node.render === null || !dims) {
        // Virtual nodes (render: null) always use pivot [0, 0]
        this._nodePivotsPx.set(node.id, { x: 0, y: 0 });
      } else {
        this._nodePivotsPx.set(node.id, {
          x: node.pivot[0] * dims.width,
          y: node.pivot[1] * dims.height,
        });
      }
    }

    this.meshDeformer = new MeshDeformer(model.nodes, this._nodeDimensions, this._nodePivotsPx);

    /** @type {Map<string, import("../core/types.js").Mat2D>} */
    this._localMatrices = new Map();
    /** @type {Map<string, import("../core/types.js").Mat2D>} */
    this._worldMatrices = new Map();
    /** @type {Map<string, number>} */
    this._worldOpacities = new Map();
    /** @type {import("../core/types.js").RenderItem[]} */
    this._renderItems = [];

    this._accumulator = 0;
    this._simTime = 0;
    this._transitionClockMs = 0;
    this._isHidden = false;
    this._editPoseMode = false;

    // Initial evaluation at neutral pose: prime physics parent history and settle initial slots with zero legs
    const initialEvaluated = this._evaluatePoseAndPhysics(false, 0, true);
    this._buildRenderItems(initialEvaluated, true, false);
  }

  /**
   * Determine canonical image dimensions for a node from its single asset or first non-null slot asset.
   * @param {import("../core/types.js").NodeDef} node
   * @returns {{ width: number, height: number } | null}
   */
  _resolveCanonicalDimensions(node) {
    if (node.render === null) return null;
    if (node.render.mode === "single") {
      return this._assetDimensions.get(node.render.asset) || null;
    }
    if (node.render.mode === "slot") {
      for (const assetId of Object.values(node.render.slots)) {
        if (assetId !== null) {
          const dims = this._assetDimensions.get(assetId);
          if (dims) return dims;
        }
      }
    }
    return null;
  }

  /**
   * Notify engine of document visibility changes.
   * Hidden time is never integrated for physics or slot transitions.
   * On resume, parent velocity history is reinitialized, residual q is kept, spring velocity v = 0,
   * and slot transitions resume from their exact frozen clock and displayed values.
   *
   * @param {boolean} hidden
   */
  setVisibilityHidden(hidden) {
    const nextHidden = Boolean(hidden);
    if (this._isHidden && !nextHidden) {
      this._accumulator = 0;
      this.springPhysics.onVisibilityResume();
    }
    this._isHidden = nextHidden;
  }

  /**
   * Reset physics state, accumulator, simulation clock, and re-prime from current parameters.
   */
  resetPhysics() {
    this._accumulator = 0;
    this._simTime = 0;
    this.springPhysics.reset();
    if (this._editPoseMode) {
      this._evaluateAdjustPose();
    } else {
      const evaluated = this._evaluatePoseAndPhysics(false, 0, true);
      this._buildRenderItems(evaluated, false, this._isHidden);
    }
  }

  /**
   * Reset all slot transition legs and settle immediately to current parameter-evaluated slots.
   */
  resetSlotTransitions() {
    this.slotResolver.reset();
    if (this._editPoseMode) {
      this._evaluateAdjustPose();
    } else {
      const evaluated = this._evaluatePoseAndPhysics(false, 0, false);
      this._buildRenderItems(evaluated, true, false);
    }
  }

  /**
   * Switch between Edit Adjust Pose mode (base TRS, default slots, undeformed mesh, no physics/bindings,
   * all slot transition legs cleared) and normal Playback mode.
   * Leaving adjust mode settles slots without resuming pre-edit legs and re-primes parent world history
   * with residual q=0 and velocity v=0 so zero edit-induced spring impulse occurs.
   *
   * @param {boolean} enabled
   * @returns {import("../core/types.js").RenderItem[]}
   */
  setEditPoseMode(enabled) {
    const next = Boolean(enabled);
    if (this._editPoseMode === next) {
      return this._renderItems;
    }
    this._editPoseMode = next;
    if (next) {
      this._accumulator = 0;
      this.springPhysics.reset();
      this.slotResolver.reset();
      this._evaluateAdjustPose();
    } else {
      this._accumulator = 0;
      this.springPhysics.reset();
      this.slotResolver.reset();
      const evaluated = this._evaluatePoseAndPhysics(false, 0, true);
      this._buildRenderItems(evaluated, true, false);
    }
    return this._renderItems;
  }

  /**
   * @returns {boolean}
   */
  isEditPoseMode() {
    return this._editPoseMode;
  }

  /**
   * Update a node's base position in-place (allowed editor patch) and re-evaluate pose.
   * @param {string} nodeId
   * @param {number} x
   * @param {number} y
   * @returns {import("../core/types.js").RenderItem[] | null}
   */
  setNodeBasePosition(nodeId, x, y) {
    const node = this.sceneGraph.getNode(nodeId);
    if (!node) return null;
    node.transform.position[0] = x;
    node.transform.position[1] = y;
    if (this._editPoseMode) {
      this._evaluateAdjustPose();
    } else {
      const evaluated = this._evaluatePoseAndPhysics(false, 0, false);
      this._buildRenderItems(evaluated, false, this._isHidden);
    }
    return this._renderItems;
  }

  /**
   * Update a node's normalized pivot in-place (allowed editor patch) without reloading textures/UVs/indices.
   * Virtual nodes (render: null) always keep pixel pivot [0, 0].
   * @param {string} nodeId
   * @param {number} u
   * @param {number} v
   * @returns {import("../core/types.js").RenderItem[] | null}
   */
  setNodeBasePivot(nodeId, u, v) {
    const node = this.sceneGraph.getNode(nodeId);
    if (!node || node.render === null) return null;
    node.pivot[0] = u;
    node.pivot[1] = v;
    const dims = this._nodeDimensions.get(nodeId);
    if (dims) {
      const px = u * dims.width;
      const py = v * dims.height;
      this._nodePivotsPx.set(nodeId, { x: px, y: py });
      this.meshDeformer.updateNodePivot(nodeId, px, py);
    }
    if (this._editPoseMode) {
      this._evaluateAdjustPose();
    } else {
      const evaluated = this._evaluatePoseAndPhysics(false, 0, false);
      this._buildRenderItems(evaluated, false, this._isHidden);
    }
    return this._renderItems;
  }

  /**
   * Update a node's global zIndex in-place and re-sort ONLY the global RenderItem[] list.
   * Never modifies parent-child hierarchy, node array order, textures, UVs, or indices.
   * @param {string} nodeId
   * @param {number} zIndex
   * @returns {import("../core/types.js").RenderItem[] | null}
   */
  setNodeZIndex(nodeId, zIndex) {
    const node = this.sceneGraph.getNode(nodeId);
    if (!node || node.render === null) return null;
    node.zIndex = zIndex;
    for (const item of this._renderItems) {
      if (item.nodeId === nodeId) {
        item.zIndex = zIndex;
      }
    }
    this._renderItems.sort(compareRenderItems);
    return this._renderItems;
  }

  /**
   * Update spring parameters of an existing physics rule in-place.
   * Takes effect on next playback simulation without adding/removing rules.
   * @param {string} physicsId
   * @param {Partial<import("../core/types.js").SpringParams>} params
   * @returns {boolean}
   */
  setPhysicsRuleParams(physicsId, params) {
    const physDef = this.model.physics.find((p) => p.id === physicsId);
    if (!physDef) return false;
    if (params.stiffness !== undefined) physDef.params.stiffness = params.stiffness;
    if (params.damping !== undefined) physDef.params.damping = params.damping;
    if (params.mass !== undefined) physDef.params.mass = params.mass;
    if (params.inputScale !== undefined) physDef.params.inputScale = params.inputScale;
    if (params.maxOutput !== undefined) physDef.params.maxOutput = params.maxOutput;
    return this.springPhysics.updateRuleParams(physicsId, params);
  }

  /**
   * @param {string} nodeId
   * @returns {{ width: number, height: number } | null}
   */
  getNodeDimensions(nodeId) {
    const dims = this._nodeDimensions.get(nodeId);
    return dims ? { width: dims.width, height: dims.height } : null;
  }

  /**
   * Advance simulation by `dtSec`:
   * - Physics integrates via fixed 1/120s substeps (clamped to MAX_FRAME_DT = 0.05s, max 6 substeps).
   * - Slot transitions advance ONCE per compute frame on an independent logical clock
   *   `clockMs += 1000 * clamp(dtSec, 0, 0.05)` while visible, and freeze while hidden.
   *
   * @param {number} dtSec
   * @param {{ onSubstep?: (simTimeSec: number) => void }} [options]
   * @returns {import("../core/types.js").RenderItem[]}
   */
  update(dtSec, options) {
    if (this._editPoseMode) {
      this._evaluateAdjustPose();
      return this._renderItems;
    }

    const onSubstep = options && typeof options.onSubstep === "function" ? options.onSubstep : null;

    if (!this._isHidden) {
      const safeDt = typeof dtSec === "number" && Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
      const clampedDt = Math.min(safeDt, MAX_FRAME_DT);
      this._accumulator += clampedDt;

      let steps = 0;
      let lastEvaluated = null;
      while (this._accumulator + 1e-9 >= FIXED_PHYSICS_DT && steps < MAX_PHYSICS_SUBSTEPS) {
        this._accumulator = Math.max(0, this._accumulator - FIXED_PHYSICS_DT);
        this._simTime += FIXED_PHYSICS_DT;
        if (onSubstep) {
          onSubstep(this._simTime);
        }
        lastEvaluated = this._evaluatePoseAndPhysics(true, FIXED_PHYSICS_DT, false);
        steps++;
      }

      // Discard excess accumulated time if max substeps reached (no catching up past time)
      if (steps >= MAX_PHYSICS_SUBSTEPS && this._accumulator >= FIXED_PHYSICS_DT) {
        this._accumulator = 0;
      }

      // Always reflect latest parameters even when dt < FIXED_PHYSICS_DT (e.g., dt = 0)
      if (steps === 0) {
        lastEvaluated = this._evaluatePoseAndPhysics(false, 0, false);
      }

      // Advance transition clock strictly ONCE per visible compute frame, independent of physics substep count
      this._transitionClockMs += clampedDt * 1000;
      this._buildRenderItems(lastEvaluated, false, false);
    } else {
      // While hidden: do not integrate physics, do not advance transition clock, and freeze slot transitions
      const evaluated = this._evaluatePoseAndPhysics(false, 0, false);
      this._buildRenderItems(evaluated, false, true);
    }

    return this._renderItems;
  }

  /**
   * Evaluate bindings, topological scene graph, and optional fixed-step physics.
   * Computes L, Wnode, and worldAlpha without any display-only transition offset or g factor.
   *
   * @param {boolean} stepPhysics
   * @param {number} fixedDt
   * @param {boolean} primeHistory
   * @returns {Map<string, import("./bindingEvaluator.js").EvaluatedNodeState>}
   */
  _evaluatePoseAndPhysics(stepPhysics, fixedDt, primeHistory) {
    const evaluated = this.bindingEvaluator.evaluateAll(this.parameterStore);

    for (const node of this.sceneGraph.orderedNodes) {
      const localState = evaluated.get(node.id);
      const parentWorldMatrix = node.parent !== null ? this._worldMatrices.get(node.parent) || null : null;
      const parentWorldOpacity = node.parent !== null ? this._worldOpacities.get(node.parent) ?? 1 : 1;
      const parentPivotPx =
        node.parent !== null ? this._nodePivotsPx.get(node.parent) || { x: 0, y: 0 } : { x: 0, y: 0 };

      if (primeHistory) {
        this.springPhysics.primeTargetHistory(node.id, parentWorldMatrix, parentPivotPx);
      } else if (stepPhysics) {
        this.springPhysics.stepTarget(node.id, fixedDt, parentWorldMatrix, parentPivotPx);
      }

      this.springPhysics.applyResiduals(node.id, localState);

      const nodePivotPx = this._nodePivotsPx.get(node.id) || { x: 0, y: 0 };
      const { localMatrix, worldMatrix, worldOpacity } = this.sceneGraph.computeNodeWorld(
        localState,
        nodePivotPx,
        parentWorldMatrix,
        parentWorldOpacity
      );

      this._localMatrices.set(node.id, localMatrix);
      this._worldMatrices.set(node.id, worldMatrix);
      this._worldOpacities.set(node.id, worldOpacity);
    }

    return evaluated;
  }

  /**
   * Build sorted RenderItem[] from already-committed L, Wnode, and worldAlpha.
   * Applies display-only Wrender = Wparent * T(offset) * L and renderAlpha = worldAlpha * g
   * strictly for rendering without mutating compute-layer matrices, children, or physics.
   *
   * @param {Map<string, import("./bindingEvaluator.js").EvaluatedNodeState>} evaluated
   * @param {boolean} settleSlots
   * @param {boolean} frozen
   */
  _buildRenderItems(evaluated, settleSlots, frozen) {
    /** @type {import("../core/types.js").RenderItem[]} */
    const renderItems = [];

    for (const node of this.sceneGraph.orderedNodes) {
      if (node.render === null) continue;

      const localState = evaluated.get(node.id);
      const localMatrix = this._localMatrices.get(node.id);
      const worldMatrix = this._worldMatrices.get(node.id);
      if (!localState || !localMatrix || !worldMatrix) continue;

      const parentWorldMatrix = node.parent !== null ? this._worldMatrices.get(node.parent) || null : null;
      const worldOpacity = this._worldOpacities.get(node.id) ?? 1;

      const entries = settleSlots
        ? this.slotResolver.settleNode(node, localState.slotName, this._transitionClockMs)
        : this.slotResolver.stepNode(node, localState.slotName, this._transitionClockMs, frozen);

      if (entries.length === 0) continue;

      // Evaluate local mesh deformation once per node; project separately per slot RenderItem
      this.meshDeformer.computeLocalMesh(node.id, {
        perspectiveX: localState.meshPerspectiveX,
        perspectiveY: localState.meshPerspectiveY,
        swayX: localState.meshSwayX,
        swayY: localState.meshSwayY,
      });

      for (const entry of entries) {
        const dims = this._assetDimensions.get(entry.assetId);
        if (!dims) continue;

        let renderMatrix = worldMatrix;
        if (entry.offsetX !== 0 || entry.offsetY !== 0) {
          // Display-only Wrender = Wparent * T(offset) * L (offset in parent-space px)
          const shiftedLocal = {
            a: localMatrix.a,
            b: localMatrix.b,
            c: localMatrix.c,
            d: localMatrix.d,
            tx: localMatrix.tx + entry.offsetX,
            ty: localMatrix.ty + entry.offsetY,
          };
          renderMatrix = parentWorldMatrix
            ? multiplyMat2D(parentWorldMatrix, shiftedLocal)
            : shiftedLocal;
        }

        const renderAlpha = clamp(worldOpacity * entry.g, 0, 1);
        const meshData = this.meshDeformer.projectToWorld(node.id, renderMatrix, entry.slotName);
        if (!meshData) continue;

        const { key, keyTuple } = makeRenderItemKey(node.id, entry.slotName);
        renderItems.push({
          key,
          keyTuple,
          nodeId: node.id,
          zIndex: node.zIndex,
          assetId: entry.assetId,
          slotName: entry.slotName,
          width: dims.width,
          height: dims.height,
          worldMatrix: cloneMat2D(renderMatrix),
          opacity: renderAlpha,
          mesh: meshData,
          transition: {
            state: entry.state,
            offset: [entry.offsetX, entry.offsetY],
            g: entry.g,
            exitSeq: entry.exitSeq,
          },
        });
      }
    }

    renderItems.sort(compareRenderItems);
    this._renderItems = renderItems;
  }

  /**
   * Evaluate the pure author base pose for Edit Adjust Mode:
   * - Author base TRS only (no bindings)
   * - Default slots settled immediately (no active legs or exiting items)
   * - Undeformed meshes (perspectiveX/Y = 0, swayX/Y = 0)
   * - No spring physics integration or residuals
   */
  _evaluateAdjustPose() {
    /** @type {import("../core/types.js").RenderItem[]} */
    const renderItems = [];
    const zeroDeform = { perspectiveX: 0, perspectiveY: 0, swayX: 0, swayY: 0 };

    for (const node of this.sceneGraph.orderedNodes) {
      const t = node.transform;
      const localState = {
        posX: t.position[0],
        posY: t.position[1],
        rotation: t.rotation,
        scaleX: t.scale[0],
        scaleY: t.scale[1],
        opacity: t.opacity,
      };
      const parentWorldMatrix = node.parent !== null ? this._worldMatrices.get(node.parent) || null : null;
      const parentWorldOpacity = node.parent !== null ? this._worldOpacities.get(node.parent) ?? 1 : 1;
      const nodePivotPx = this._nodePivotsPx.get(node.id) || { x: 0, y: 0 };

      const { localMatrix, worldMatrix, worldOpacity } = this.sceneGraph.computeNodeWorld(
        localState,
        nodePivotPx,
        parentWorldMatrix,
        parentWorldOpacity
      );

      this._localMatrices.set(node.id, localMatrix);
      this._worldMatrices.set(node.id, worldMatrix);
      this._worldOpacities.set(node.id, worldOpacity);

      const defaultSlotName = node.render && node.render.mode === "slot" ? node.render.defaultSlot : null;
      const entries = this.slotResolver.resolveStatic(node, defaultSlotName);
      if (entries.length === 0) continue;

      this.meshDeformer.computeLocalMesh(node.id, zeroDeform);

      for (const entry of entries) {
        const dims = this._assetDimensions.get(entry.assetId);
        if (!dims) continue;
        const meshData = this.meshDeformer.projectToWorld(node.id, worldMatrix, entry.slotName);
        if (!meshData) continue;

        const { key, keyTuple } = makeRenderItemKey(node.id, entry.slotName);
        renderItems.push({
          key,
          keyTuple,
          nodeId: node.id,
          zIndex: node.zIndex,
          assetId: entry.assetId,
          slotName: entry.slotName,
          width: dims.width,
          height: dims.height,
          worldMatrix: cloneMat2D(worldMatrix),
          opacity: worldOpacity,
          mesh: meshData,
          transition: {
            state: "steady",
            offset: [0, 0],
            g: 1,
            exitSeq: 0,
          },
        });
      }
    }

    renderItems.sort(compareRenderItems);
    this._renderItems = renderItems;
  }

  /**
   * @param {string} nodeId
   * @returns {import("../core/types.js").Mat2D | null}
   */
  getWorldMatrix(nodeId) {
    const m = this._worldMatrices.get(nodeId);
    return m ? cloneMat2D(m) : null;
  }

  /**
   * @returns {Record<string, import("../core/types.js").Mat2D>}
   */
  getAllWorldMatrices() {
    /** @type {Record<string, import("../core/types.js").Mat2D>} */
    const out = {};
    for (const [id, m] of this._worldMatrices.entries()) {
      out[id] = cloneMat2D(m);
    }
    return out;
  }

  /**
   * @param {string} nodeId
   * @returns {number}
   */
  getWorldOpacity(nodeId) {
    return this._worldOpacities.get(nodeId) ?? 1;
  }

  /**
   * @param {string} nodeId
   * @returns {{ x: number, y: number }}
   */
  getNodePivotPx(nodeId) {
    const p = this._nodePivotsPx.get(nodeId);
    return p ? { x: p.x, y: p.y } : { x: 0, y: 0 };
  }

  /**
   * @returns {import("../core/types.js").RenderItem[]}
   */
  getRenderItems() {
    return this._renderItems;
  }

  /**
   * @returns {Record<string, { id: string, target: string, property: string, q: number, v: number }>}
   */
  getPhysicsSnapshot() {
    return this.springPhysics.getSnapshot();
  }

  /**
   * @param {string} nodeId
   */
  getNodeMeshMeta(nodeId) {
    return this.meshDeformer.getNodeMeshMeta(nodeId);
  }

  /**
   * @returns {number}
   */
  getSimTime() {
    return this._simTime;
  }

  /**
   * @returns {number}
   */
  getTransitionClockMs() {
    return this._transitionClockMs;
  }

  /**
   * @param {string} nodeId
   */
  getSlotTransitionSnapshot(nodeId) {
    return this.slotResolver.getNodeStateSnapshot(nodeId);
  }
}
