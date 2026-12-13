/**
 * @fileoverview Modular lightweight adjustment UI (Phase 3).
 * Dynamically imported ONLY when edit mode is active (?editor=1 or user button click).
 *
 * Strictly part-agnostic: zero references to any specific node/part/model IDs.
 * Enforces non-destructive 4-path patching on top of the validated original author JSON.
 */

import {
  deepCloneJson,
  parseStrictNumberInput,
  validateLoadedMeshBounds,
  validateLoadedSlotDimensions,
  validateModelSchema,
  validateNodePivotComponent,
  validateNodePositionComponent,
  validateNodeZIndex,
  validateSpringParam,
} from "../core/schemaValidator.js";
import {
  GizmoOverlay,
  computePivotPositionCompensation,
} from "./gizmoOverlay.js";

const ALLOWED_SPRING_KEYS = /** @type {const} */ ([
  "stiffness",
  "damping",
  "mass",
  "inputScale",
  "maxOutput",
]);

/**
 * @typedef {Object} NodeDraftPatch
 * @property {number} [positionX]
 * @property {number} [positionY]
 * @property {number} [pivotX]
 * @property {number} [pivotY]
 * @property {number} [zIndex]
 */

/**
 * @typedef {Object} PhysicsDraftPatch
 * @property {number} [stiffness]
 * @property {number} [damping]
 * @property {number} [mass]
 * @property {number} [inputScale]
 * @property {number} [maxOutput]
 */

/**
 * @typedef {Object} EditorDraftPatch
 * @property {Record<string, NodeDraftPatch>} nodes
 * @property {Record<string, PhysicsDraftPatch>} physics
 */

/**
 * Apply ONLY the 4 allowed editor patch paths onto a deep copy of the validated original author JSON,
 * preserving all other keys, array order, numbers, and unrecognized extensions verbatim.
 * Re-runs the full schemaValidator before returning.
 *
 * @param {import("../core/types.js").ModelData} originalModel
 * @param {EditorDraftPatch} patch
 * @param {{ modelUrl?: string, loadedAssets?: Map<string, import("../core/types.js").LoadedAsset> | null }} [options]
 * @returns {import("../core/types.js").ModelData}
 */
export function buildPatchedModel(originalModel, patch, options = {}) {
  if (!originalModel || typeof originalModel !== "object") {
    throw new Error("Original validated model JSON is unavailable");
  }

  const cloned = deepCloneJson(originalModel);

  /** @type {Map<string, import("../core/types.js").NodeDef>} */
  const nodeById = new Map();
  for (const node of cloned.nodes) {
    nodeById.set(node.id, node);
  }

  for (const [nodeId, nodePatch] of Object.entries(patch.nodes || {})) {
    const targetNode = nodeById.get(nodeId);
    if (!targetNode) {
      throw new Error(`Patch target node '${nodeId}' does not exist in original model`);
    }
    if (nodePatch.positionX !== undefined) {
      targetNode.transform.position[0] = nodePatch.positionX;
    }
    if (nodePatch.positionY !== undefined) {
      targetNode.transform.position[1] = nodePatch.positionY;
    }
    if (nodePatch.pivotX !== undefined) {
      if (targetNode.render === null) {
        throw new Error(`Cannot patch pivot on virtual node '${nodeId}'`);
      }
      targetNode.pivot[0] = nodePatch.pivotX;
    }
    if (nodePatch.pivotY !== undefined) {
      if (targetNode.render === null) {
        throw new Error(`Cannot patch pivot on virtual node '${nodeId}'`);
      }
      targetNode.pivot[1] = nodePatch.pivotY;
    }
    if (nodePatch.zIndex !== undefined) {
      if (targetNode.render === null) {
        throw new Error(`Cannot patch zIndex on virtual node '${nodeId}'`);
      }
      targetNode.zIndex = nodePatch.zIndex;
    }
  }

  /** @type {Map<string, import("../core/types.js").PhysicsDef>} */
  const physById = new Map();
  for (const phys of cloned.physics) {
    physById.set(phys.id, phys);
  }

  for (const [physId, physPatch] of Object.entries(patch.physics || {})) {
    const targetPhys = physById.get(physId);
    if (!targetPhys) {
      throw new Error(`Patch target physics '${physId}' does not exist in original model`);
    }
    for (const key of ALLOWED_SPRING_KEYS) {
      if (physPatch[key] !== undefined) {
        targetPhys.params[key] = physPatch[key];
      }
    }
  }

  // Re-run full loader validator contract before output
  validateModelSchema(cloned, options.modelUrl);
  if (options.loadedAssets) {
    validateLoadedSlotDimensions(cloned, options.loadedAssets);
    validateLoadedMeshBounds(cloned, options.loadedAssets);
  }

  return cloned;
}

/**
 * Format numeric value for text input without artificial rounding.
 * @param {number} n
 * @returns {string}
 */
function formatExactNumber(n) {
  if (!Number.isFinite(n)) return "";
  return String(Object.is(n, -0) ? 0 : n);
}

/**
 * Compute node nesting depth for indented tree display (purely from parent links).
 * @param {import("../core/types.js").NodeDef[]} nodes
 * @returns {Map<string, number>}
 */
function computeNodeDepths(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  /** @type {Map<string, number>} */
  const depths = new Map();
  for (const n of nodes) {
    let d = 0;
    let cur = n.parent;
    const seen = new Set([n.id]);
    while (cur !== null && byId.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      d++;
      cur = byId.get(cur).parent;
    }
    depths.set(n.id, d);
  }
  return depths;
}

export class EditorController {
  /**
   * @param {{
   *   app: import("../main.js").ModularAvatarApp,
   *   mountHost: HTMLElement,
   *   stageFrame: HTMLElement | null,
   *   onCloseRequest: () => void,
   * }} options
   */
  constructor(options) {
    this._app = options.app;
    this._mountHost = options.mountHost;
    this._stageFrame = options.stageFrame;
    this._onCloseRequest = options.onCloseRequest;

    /** @type {"adjust" | "preview"} */
    this._mode = "adjust";
    /** @type {"position" | "pivot"} */
    this._dragTool = "position";
    /** @type {string | null} */
    this._selectedNodeId = null;
    /** @type {EditorDraftPatch} */
    this._patch = { nodes: {}, physics: {} };
    /** @type {Map<string, { rawText: string, message: string }>} */
    this._invalidFields = new Map();
    /** @type {"checker" | "dark" | "light"} */
    this._bgMode = "checker";
    this._destroyed = false;

    /** @type {Array<{ target: EventTarget, type: string, handler: EventListener }>} */
    this._listeners = [];
    /** @type {Map<string, { input: HTMLInputElement, errorEl: HTMLElement }>} */
    this._fieldEls = new Map();

    // Build panel DOM
    this._rootEl = document.createElement("aside");
    this._rootEl.id = "editor-panel";
    this._rootEl.className = "editor-panel";
    this._rootEl.setAttribute("aria-label", "Adjustment Editor");
    this._mountHost.appendChild(this._rootEl);

    this._buildShellDom();

    // Attach Pixi Graphics gizmo overlay on separate topmost stage layer
    this.gizmo = new GizmoOverlay({
      renderer: this._app.renderer,
      getRigEngine: () => this._app.rigEngine,
      getSelectedNodeId: () => this._selectedNodeId,
      getDragTool: () => this._dragTool,
      isInteractive: () => !this._destroyed && this._mode === "adjust" && Boolean(this._app.rigEngine),
      capturePreDragState: (nodeId) => this._captureNodeDragSnapshot(nodeId),
      onDragUpdate: (nodeId, update) => this._applyDragUpdate(nodeId, update),
      onDragCommit: () => {
        this._syncFormValuesFromEngine();
        this._updatePatchSummary();
        this.gizmo.redraw();
      },
      onDragCancel: (nodeId, preDragState) => {
        this._restoreNodeDragSnapshot(nodeId, preDragState);
        this._syncFormValuesFromEngine();
        this._updatePatchSummary();
        this.gizmo.redraw();
      },
    });

    // Keyboard nudge support in adjust mode (when not typing in form controls)
    const onKeyDown = (e) => this._handleGlobalKeyDown(/** @type {KeyboardEvent} */ (e));
    window.addEventListener("keydown", onKeyDown);
    this._listeners.push({ target: window, type: "keydown", handler: onKeyDown });

    // Enter adjust pose immediately and sync with currently loaded model
    this.onModelLoaded();
  }

  _buildShellDom() {
    this._rootEl.innerHTML = `
      <div class="editor-header">
        <span class="editor-title">簡易調整UI</span>
        <button type="button" class="editor-close-btn" data-action="close">閉じる</button>
      </div>

      <div class="editor-mode-bar" role="group" aria-label="Edit Mode">
        <button type="button" class="editor-tab-btn is-active" data-mode="adjust">調整（編集可）</button>
        <button type="button" class="editor-tab-btn" data-mode="preview">再生プレビュー（ロック）</button>
      </div>

      <div class="editor-toolbar">
        <div class="editor-tool-group" role="group" aria-label="Drag Tool">
          <button type="button" class="editor-tool-btn is-active" data-tool="position">位置ドラッグ</button>
          <button type="button" class="editor-tool-btn" data-tool="pivot">ピボットドラッグ</button>
        </div>
        <div class="editor-bg-group" role="group" aria-label="Stage Background">
          <button type="button" class="editor-bg-btn is-active" data-bg="checker" title="透過チェック">格子</button>
          <button type="button" class="editor-bg-btn" data-bg="dark" title="暗背景">暗</button>
          <button type="button" class="editor-bg-btn" data-bg="light" title="明背景">明</button>
        </div>
      </div>

      <div class="editor-section">
        <div class="editor-section-title">ノード一覧</div>
        <div class="editor-node-list" data-role="node-list"></div>
      </div>

      <div class="editor-section" data-role="inspector-section">
        <div class="editor-section-title">
          <span>選択ノード設定</span>
          <span class="editor-selected-badge" data-role="selected-badge">-</span>
        </div>
        <div class="editor-form" data-role="node-form"></div>
      </div>

      <div class="editor-section" data-role="physics-section">
        <div class="editor-section-title">紐づくばね物理（既存のみ）</div>
        <div class="editor-form" data-role="physics-form"></div>
      </div>

      <div class="editor-footer">
        <div class="editor-status" data-role="patch-status">変更なし</div>
        <div class="editor-export-error" data-role="export-error" hidden></div>
        <div class="editor-actions">
          <button type="button" class="editor-btn editor-btn-primary" data-action="download">JSONダウンロード</button>
          <button type="button" class="editor-btn" data-action="copy">JSONコピー</button>
          <button type="button" class="editor-btn editor-btn-danger" data-action="reset">変更を破棄</button>
        </div>
      </div>
    `;

    this._els = {
      closeBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-action="close"]')),
      modeAdjustBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-mode="adjust"]')),
      modePreviewBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-mode="preview"]')),
      toolPosBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-tool="position"]')),
      toolPivotBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-tool="pivot"]')),
      bgBtns: Array.from(this._rootEl.querySelectorAll(".editor-bg-btn")),
      nodeList: /** @type {HTMLElement} */ (this._rootEl.querySelector('[data-role="node-list"]')),
      selectedBadge: /** @type {HTMLElement} */ (this._rootEl.querySelector('[data-role="selected-badge"]')),
      nodeForm: /** @type {HTMLElement} */ (this._rootEl.querySelector('[data-role="node-form"]')),
      physicsForm: /** @type {HTMLElement} */ (this._rootEl.querySelector('[data-role="physics-form"]')),
      patchStatus: /** @type {HTMLElement} */ (this._rootEl.querySelector('[data-role="patch-status"]')),
      exportError: /** @type {HTMLElement} */ (this._rootEl.querySelector('[data-role="export-error"]')),
      downloadBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-action="download"]')),
      copyBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-action="copy"]')),
      resetBtn: /** @type {HTMLButtonElement} */ (this._rootEl.querySelector('[data-action="reset"]')),
    };

    this._els.closeBtn.addEventListener("click", () => this._onCloseRequest());
    this._els.modeAdjustBtn.addEventListener("click", () => this.setMode("adjust"));
    this._els.modePreviewBtn.addEventListener("click", () => this.setMode("preview"));
    this._els.toolPosBtn.addEventListener("click", () => this.setDragTool("position"));
    this._els.toolPivotBtn.addEventListener("click", () => this.setDragTool("pivot"));
    for (const btn of this._els.bgBtns) {
      btn.addEventListener("click", () => {
        const bg = /** @type {"checker" | "dark" | "light"} */ (btn.getAttribute("data-bg") || "checker");
        this.setStageBackground(bg);
      });
    }
    this._els.downloadBtn.addEventListener("click", () => this._handleDownload());
    this._els.copyBtn.addEventListener("click", () => this._handleCopy());
    this._els.resetBtn.addEventListener("click", () => this.resetAllEdits());
  }

  /**
   * Called whenever a new model is loaded (or on initial editor mount).
   */
  onModelLoaded() {
    if (this._destroyed) return;
    this.gizmo.cancelActiveDrag("model-changed");
    this._patch = { nodes: {}, physics: {} };
    this._invalidFields.clear();
    this._selectedNodeId = null;

    const model = this._app.model;
    if (model && model.nodes.length > 0) {
      const firstDrawable = model.nodes.find((n) => n.render !== null);
      this._selectedNodeId = firstDrawable ? firstDrawable.id : model.nodes[0].id;
    }

    // Apply current editor mode to newly loaded rigEngine
    if (this._app.rigEngine) {
      const items = this._app.rigEngine.setEditPoseMode(this._mode === "adjust");
      this._app.renderer.render(items);
    }

    this._renderNodeList();
    this._renderInspector();
    this._updateModeButtons();
    this._updatePatchSummary();
    this.gizmo.setVisible(this._mode === "adjust");
    this.gizmo.redraw();
  }

  /**
   * Called by ModularAvatarApp whenever viewport preset changes.
   */
  onViewportChanged() {
    if (this._destroyed) return;
    this.gizmo.cancelActiveDrag("viewport-changed");
    this.gizmo.redraw();
  }

  /**
   * Called by ModularAvatarApp whenever renderer logical size / DPR changes.
   */
  onRendererResized() {
    if (this._destroyed) return;
    this.gizmo.cancelActiveDrag("renderer-resized");
    this.gizmo.redraw();
  }

  /**
   * Called by ModularAvatarApp after rendering a playback frame (keeps gizmo synced if visible).
   */
  onFrameRendered() {
    if (this._destroyed) return;
    if (this._mode === "adjust") {
      this.gizmo.redraw();
    }
  }

  /**
   * @returns {"adjust" | "preview"}
   */
  getMode() {
    return this._mode;
  }

  /**
   * Switch between "adjust" (editable base pose, physics/bindings stopped) and
   * "preview" (locked playback with zero edit-induced spring impulse).
   * @param {"adjust" | "preview"} mode
   */
  setMode(mode) {
    if (mode !== "adjust" && mode !== "preview") return;
    if (this._mode === mode) return;

    this.gizmo.cancelActiveDrag("mode-changed");
    this._mode = mode;

    if (mode === "preview" && typeof this._app.resetManualParametersForPreview === "function") {
      this._app.resetManualParametersForPreview();
    }

    if (this._app.rigEngine) {
      const items = this._app.rigEngine.setEditPoseMode(mode === "adjust");
      this._app.renderer.render(items);
    }
    this._app.onEditorModeChanged(mode);

    this.gizmo.setVisible(mode === "adjust");
    this._updateModeButtons();
    this._renderInspector();
    this.gizmo.redraw();
  }

  /**
   * @returns {"position" | "pivot"}
   */
  getDragTool() {
    return this._dragTool;
  }

  /**
   * @param {"position" | "pivot"} tool
   */
  setDragTool(tool) {
    if (tool !== "position" && tool !== "pivot") return;
    this._dragTool = tool;
    this._updateModeButtons();
  }

  /**
   * @param {"checker" | "dark" | "light"} bg
   */
  setStageBackground(bg) {
    this._bgMode = bg;
    if (this._stageFrame) {
      this._stageFrame.classList.remove("stage-bg-dark", "stage-bg-light");
      if (bg === "dark") this._stageFrame.classList.add("stage-bg-dark");
      if (bg === "light") this._stageFrame.classList.add("stage-bg-light");
    }
    for (const btn of this._els.bgBtns) {
      btn.classList.toggle("is-active", btn.getAttribute("data-bg") === bg);
    }
  }

  /**
   * @returns {string | null}
   */
  getSelectedNodeId() {
    return this._selectedNodeId;
  }

  /**
   * Select a node directly by ID without modifying any values.
   * @param {string} nodeId
   * @returns {boolean}
   */
  selectNode(nodeId) {
    const model = this._app.model;
    if (!model || !model.nodes.some((n) => n.id === nodeId)) {
      return false;
    }
    if (this._selectedNodeId === nodeId) return true;
    this.gizmo.cancelActiveDrag("node-changed");
    this._selectedNodeId = nodeId;

    const node = model.nodes.find((n) => n.id === nodeId);
    if (node && node.render === null && this._dragTool === "pivot") {
      this._dragTool = "position";
    }

    this._renderNodeList();
    this._renderInspector();
    this._updateModeButtons();
    this.gizmo.redraw();
    return true;
  }

  /**
   * @returns {EditorDraftPatch}
   */
  getPatch() {
    return deepCloneJson(this._patch);
  }

  /**
   * @returns {boolean}
   */
  hasValidationErrors() {
    return this._invalidFields.size > 0;
  }

  /**
   * @returns {Record<string, { rawText: string, message: string }>}
   */
  getValidationErrors() {
    /** @type {Record<string, { rawText: string, message: string }>} */
    const out = {};
    for (const [k, v] of this._invalidFields.entries()) {
      out[k] = { ...v };
    }
    return out;
  }

  /**
   * Programmatically or via UI set a node's position (x, y).
   * Validates via shared schemaValidator; rejects invalid values without mutating state.
   * @param {string} nodeId
   * @param {number} x
   * @param {number} y
   * @returns {boolean}
   */
  setNodePosition(nodeId, x, y) {
    if (this._mode !== "adjust" || !this._app.rigEngine || !this._app.originalModel) return false;
    if (validateNodePositionComponent(x) !== null || validateNodePositionComponent(y) !== null) {
      return false;
    }
    const origNode = this._getOriginalNode(nodeId);
    if (!origNode) return false;

    const cleanX = Object.is(x, -0) ? 0 : x;
    const cleanY = Object.is(y, -0) ? 0 : y;

    this._setNodePatchField(nodeId, "positionX", cleanX, origNode.transform.position[0]);
    this._setNodePatchField(nodeId, "positionY", cleanY, origNode.transform.position[1]);
    this._invalidFields.delete(`node:${nodeId}:posX`);
    this._invalidFields.delete(`node:${nodeId}:posY`);

    const items = this._app.rigEngine.setNodeBasePosition(nodeId, cleanX, cleanY);
    if (items) this._app.renderer.render(items);
    this._syncFormValuesFromEngine();
    this._updatePatchSummary();
    this.gizmo.redraw();
    return true;
  }

  /**
   * Set a drawable node's normalized pivot [u, v] in [0, 1].
   * For non-identity base TRS, applies exact position compensation (pos' = pos0 + (I - A)*(P0 - P'))
   * so image and children stay motionless while only the crosshair moves.
   *
   * @param {string} nodeId
   * @param {number} u
   * @param {number} v
   * @param {{ compensatePosition?: boolean, updateAxes?: { x?: boolean, y?: boolean } }} [options]
   * @returns {boolean}
   */
  setNodePivot(nodeId, u, v, options = {}) {
    if (this._mode !== "adjust" || !this._app.rigEngine || !this._app.originalModel) return false;
    const rig = this._app.rigEngine;
    const node = rig.sceneGraph.getNode(nodeId);
    const origNode = this._getOriginalNode(nodeId);
    if (!node || !origNode || node.render === null) return false;

    if (validateNodePivotComponent(u) !== null || validateNodePivotComponent(v) !== null) {
      return false;
    }

    const dims = rig.getNodeDimensions(nodeId);
    if (!dims || dims.width <= 0 || dims.height <= 0) return false;

    const updateX = options.updateAxes ? Boolean(options.updateAxes.x) : true;
    const updateY = options.updateAxes ? Boolean(options.updateAxes.y) : true;
    const nextU = updateX ? (Object.is(u, -0) ? 0 : u) : node.pivot[0];
    const nextV = updateY ? (Object.is(v, -0) ? 0 : v) : node.pivot[1];

    const oldPivotPx = rig.getNodePivotPx(nodeId);
    const newPivotPx = { x: nextU * dims.width, y: nextV * dims.height };
    const compensate = options.compensatePosition !== false;
    const compensatedPos = compensate
      ? computePivotPositionCompensation(
          oldPivotPx,
          newPivotPx,
          [node.transform.position[0], node.transform.position[1]],
          node.transform.rotation,
          node.transform.scale
        )
      : null;

    if (updateX) {
      this._setNodePatchField(nodeId, "pivotX", nextU, origNode.pivot[0]);
      this._invalidFields.delete(`node:${nodeId}:pivotX`);
      this._invalidFields.delete(`node:${nodeId}:pivotPxX`);
    }
    if (updateY) {
      this._setNodePatchField(nodeId, "pivotY", nextV, origNode.pivot[1]);
      this._invalidFields.delete(`node:${nodeId}:pivotY`);
      this._invalidFields.delete(`node:${nodeId}:pivotPxY`);
    }

    if (compensatedPos) {
      const cx = Object.is(compensatedPos[0], -0) ? 0 : compensatedPos[0];
      const cy = Object.is(compensatedPos[1], -0) ? 0 : compensatedPos[1];
      this._setNodePatchField(nodeId, "positionX", cx, origNode.transform.position[0]);
      this._setNodePatchField(nodeId, "positionY", cy, origNode.transform.position[1]);
      this._invalidFields.delete(`node:${nodeId}:posX`);
      this._invalidFields.delete(`node:${nodeId}:posY`);
      rig.setNodeBasePosition(nodeId, cx, cy);
    }

    const items = rig.setNodeBasePivot(nodeId, nextU, nextV);
    if (items) this._app.renderer.render(items);
    this._syncFormValuesFromEngine();
    this._updatePatchSummary();
    this.gizmo.redraw();
    return true;
  }

  /**
   * Set a drawable node's pivot in image pixels [px, py] (normalizes by full image W, H).
   * @param {string} nodeId
   * @param {number} px
   * @param {number} py
   * @param {{ compensatePosition?: boolean }} [options]
   * @returns {boolean}
   */
  setNodePivotPx(nodeId, px, py, options = {}) {
    if (!this._app.rigEngine) return false;
    const dims = this._app.rigEngine.getNodeDimensions(nodeId);
    if (!dims || dims.width <= 0 || dims.height <= 0) return false;
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    const u = px / dims.width;
    const v = py / dims.height;
    return this.setNodePivot(nodeId, u, v, options);
  }

  /**
   * Set a drawable node's global zIndex (integer only).
   * Re-sorts ONLY the global RenderItem[] list without modifying hierarchy or reloading assets.
   * @param {string} nodeId
   * @param {number} zIndex
   * @returns {boolean}
   */
  setNodeZIndex(nodeId, zIndex) {
    if (this._mode !== "adjust" || !this._app.rigEngine || !this._app.originalModel) return false;
    const node = this._app.rigEngine.sceneGraph.getNode(nodeId);
    const origNode = this._getOriginalNode(nodeId);
    if (!node || !origNode || node.render === null) return false;
    if (validateNodeZIndex(zIndex) !== null) return false;

    const cleanZ = Object.is(zIndex, -0) ? 0 : zIndex;
    this._setNodePatchField(nodeId, "zIndex", cleanZ, origNode.zIndex);
    this._invalidFields.delete(`node:${nodeId}:zIndex`);

    const items = this._app.rigEngine.setNodeZIndex(nodeId, cleanZ);
    if (items) this._app.renderer.render(items);
    this._renderNodeList();
    this._syncFormValuesFromEngine();
    this._updatePatchSummary();
    this.gizmo.redraw();
    return true;
  }

  /**
   * Set an existing spring physics rule parameter (allowed keys only).
   * @param {string} physicsId
   * @param {"stiffness" | "damping" | "mass" | "inputScale" | "maxOutput"} key
   * @param {number} value
   * @returns {boolean}
   */
  setPhysicsParam(physicsId, key, value) {
    if (this._mode !== "adjust" || !this._app.rigEngine || !this._app.originalModel) return false;
    if (!ALLOWED_SPRING_KEYS.includes(key)) return false;
    if (validateSpringParam(key, value) !== null) return false;

    const origPhys = this._getOriginalPhysics(physicsId);
    if (!origPhys) return false;

    const cleanVal = Object.is(value, -0) ? 0 : value;
    this._setPhysicsPatchField(physicsId, key, cleanVal, origPhys.params[key]);
    this._invalidFields.delete(`phys:${physicsId}:${key}`);

    this._app.rigEngine.setPhysicsRuleParams(physicsId, { [key]: cleanVal });
    this._syncFormValuesFromEngine();
    this._updatePatchSummary();
    return true;
  }

  /**
   * Validate and build the patched author JSON object.
   * Throws if any input field has an uncommitted/invalid value or if schema validation fails.
   * @returns {import("../core/types.js").ModelData}
   */
  exportModelObject() {
    if (this._invalidFields.size > 0) {
      const details = Array.from(this._invalidFields.entries())
        .map(([k, v]) => `${k}: ${v.message}`)
        .join("; ");
      throw new Error(`Invalid editor input blocks export: ${details}`);
    }
    if (!this._app.originalModel) {
      throw new Error("No validated original model loaded");
    }
    return buildPatchedModel(this._app.originalModel, this._patch, {
      modelUrl: this._app.modelUrl || undefined,
      loadedAssets: this._app.loadedAssets || null,
    });
  }

  /**
   * Validate and serialize patched model.json string.
   * @returns {string}
   */
  exportModelJson() {
    const obj = this.exportModelObject();
    return `${JSON.stringify(obj, null, 2)}\n`;
  }

  /**
   * Discard all draft edits and restore the validated original values to the live engine.
   */
  resetAllEdits() {
    if (!this._app.originalModel || !this._app.rigEngine) return;
    this.gizmo.cancelActiveDrag("reset");
    this._patch = { nodes: {}, physics: {} };
    this._invalidFields.clear();

    const rig = this._app.rigEngine;
    for (const origNode of this._app.originalModel.nodes) {
      rig.setNodeBasePosition(origNode.id, origNode.transform.position[0], origNode.transform.position[1]);
      if (origNode.render !== null) {
        rig.setNodeBasePivot(origNode.id, origNode.pivot[0], origNode.pivot[1]);
        rig.setNodeZIndex(origNode.id, origNode.zIndex);
      }
    }
    for (const origPhys of this._app.originalModel.physics) {
      rig.setPhysicsRuleParams(origPhys.id, { ...origPhys.params });
    }

    this._app.renderer.render(rig.getRenderItems());
    this._renderNodeList();
    this._renderInspector();
    this._updatePatchSummary();
    this.gizmo.redraw();
  }

  /**
   * @returns {number}
   */
  getActiveListenerCount() {
    return this._listeners.length + this.gizmo.getActiveListenerCount();
  }

  /**
   * @param {string} nodeId
   */
  _getOriginalNode(nodeId) {
    if (!this._app.originalModel) return null;
    return this._app.originalModel.nodes.find((n) => n.id === nodeId) || null;
  }

  /**
   * @param {string} physId
   */
  _getOriginalPhysics(physId) {
    if (!this._app.originalModel) return null;
    return this._app.originalModel.physics.find((p) => p.id === physId) || null;
  }

  /**
   * @param {string} nodeId
   * @param {keyof NodeDraftPatch} field
   * @param {number} value
   * @param {number} originalValue
   */
  _setNodePatchField(nodeId, field, value, originalValue) {
    if (value === originalValue) {
      if (this._patch.nodes[nodeId]) {
        delete this._patch.nodes[nodeId][field];
        if (Object.keys(this._patch.nodes[nodeId]).length === 0) {
          delete this._patch.nodes[nodeId];
        }
      }
      return;
    }
    if (!this._patch.nodes[nodeId]) {
      this._patch.nodes[nodeId] = {};
    }
    this._patch.nodes[nodeId][field] = value;
  }

  /**
   * @param {string} physId
   * @param {keyof PhysicsDraftPatch} field
   * @param {number} value
   * @param {number} originalValue
   */
  _setPhysicsPatchField(physId, field, value, originalValue) {
    if (value === originalValue) {
      if (this._patch.physics[physId]) {
        delete this._patch.physics[physId][field];
        if (Object.keys(this._patch.physics[physId]).length === 0) {
          delete this._patch.physics[physId];
        }
      }
      return;
    }
    if (!this._patch.physics[physId]) {
      this._patch.physics[physId] = {};
    }
    this._patch.physics[physId][field] = value;
  }

  /**
   * @param {string} nodeId
   */
  _captureNodeDragSnapshot(nodeId) {
    const rig = this._app.rigEngine;
    const node = rig ? rig.sceneGraph.getNode(nodeId) : null;
    return {
      position: node ? [node.transform.position[0], node.transform.position[1]] : [0, 0],
      pivot: node ? [node.pivot[0], node.pivot[1]] : [0, 0],
      nodePatch: this._patch.nodes[nodeId] ? deepCloneJson(this._patch.nodes[nodeId]) : null,
    };
  }

  /**
   * @param {string} nodeId
   * @param {{ position?: [number, number] | null, pivot?: [number, number] | null }} update
   */
  _applyDragUpdate(nodeId, update) {
    const rig = this._app.rigEngine;
    const origNode = this._getOriginalNode(nodeId);
    if (!rig || !origNode) return;

    if (update.position) {
      const [px, py] = update.position;
      if (validateNodePositionComponent(px) === null && validateNodePositionComponent(py) === null) {
        const cx = Object.is(px, -0) ? 0 : px;
        const cy = Object.is(py, -0) ? 0 : py;
        this._setNodePatchField(nodeId, "positionX", cx, origNode.transform.position[0]);
        this._setNodePatchField(nodeId, "positionY", cy, origNode.transform.position[1]);
        this._invalidFields.delete(`node:${nodeId}:posX`);
        this._invalidFields.delete(`node:${nodeId}:posY`);
        rig.setNodeBasePosition(nodeId, cx, cy);
      }
    }

    if (update.pivot) {
      const [u, v] = update.pivot;
      if (validateNodePivotComponent(u) === null && validateNodePivotComponent(v) === null) {
        const cu = Object.is(u, -0) ? 0 : u;
        const cv = Object.is(v, -0) ? 0 : v;
        this._setNodePatchField(nodeId, "pivotX", cu, origNode.pivot[0]);
        this._setNodePatchField(nodeId, "pivotY", cv, origNode.pivot[1]);
        this._invalidFields.delete(`node:${nodeId}:pivotX`);
        this._invalidFields.delete(`node:${nodeId}:pivotY`);
        this._invalidFields.delete(`node:${nodeId}:pivotPxX`);
        this._invalidFields.delete(`node:${nodeId}:pivotPxY`);
        rig.setNodeBasePivot(nodeId, cu, cv);
      }
    }

    this._app.renderer.render(rig.getRenderItems());
    this._syncFormValuesFromEngine();
    this._updatePatchSummary();
    this.gizmo.redraw();
  }

  /**
   * @param {string} nodeId
   * @param {any} snap
   */
  _restoreNodeDragSnapshot(nodeId, snap) {
    const rig = this._app.rigEngine;
    if (!rig || !snap) return;

    if (snap.nodePatch) {
      this._patch.nodes[nodeId] = deepCloneJson(snap.nodePatch);
    } else {
      delete this._patch.nodes[nodeId];
    }

    const node = rig.sceneGraph.getNode(nodeId);
    if (node) {
      rig.setNodeBasePosition(nodeId, snap.position[0], snap.position[1]);
      if (node.render !== null) {
        rig.setNodeBasePivot(nodeId, snap.pivot[0], snap.pivot[1]);
      }
      this._app.renderer.render(rig.getRenderItems());
    }
  }

  /**
   * @param {KeyboardEvent} e
   */
  _handleGlobalKeyDown(e) {
    if (this._destroyed || this._mode !== "adjust" || !this._selectedNodeId || !this._app.rigEngine) {
      return;
    }
    const target = /** @type {HTMLElement | null} */ (e.target);
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    const step = e.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -step;
    else if (e.key === "ArrowRight") dx = step;
    else if (e.key === "ArrowUp") dy = -step;
    else if (e.key === "ArrowDown") dy = step;
    else return;

    e.preventDefault();
    const node = this._app.rigEngine.sceneGraph.getNode(this._selectedNodeId);
    if (!node) return;

    if (this._dragTool === "pivot" && node.render !== null) {
      const dims = this._app.rigEngine.getNodeDimensions(node.id);
      if (!dims) return;
      const piv = this._app.rigEngine.getNodePivotPx(node.id);
      const nextPx = Math.min(Math.max(piv.x + dx, 0), dims.width);
      const nextPy = Math.min(Math.max(piv.y + dy, 0), dims.height);
      this.setNodePivotPx(node.id, nextPx, nextPy);
    } else {
      this.setNodePosition(node.id, node.transform.position[0] + dx, node.transform.position[1] + dy);
    }
  }

  _updateModeButtons() {
    const isAdjust = this._mode === "adjust";
    this._els.modeAdjustBtn.classList.toggle("is-active", isAdjust);
    this._els.modePreviewBtn.classList.toggle("is-active", !isAdjust);

    const node =
      this._app.rigEngine && this._selectedNodeId
        ? this._app.rigEngine.sceneGraph.getNode(this._selectedNodeId)
        : null;
    const isVirtual = !node || node.render === null;

    this._els.toolPosBtn.disabled = !isAdjust || !node;
    this._els.toolPivotBtn.disabled = !isAdjust || isVirtual;
    this._els.toolPosBtn.classList.toggle("is-active", this._dragTool === "position");
    this._els.toolPivotBtn.classList.toggle("is-active", this._dragTool === "pivot" && !isVirtual);
  }

  _renderNodeList() {
    const listEl = this._els.nodeList;
    listEl.innerHTML = "";
    const model = this._app.model;
    if (!model) return;

    const depths = computeNodeDepths(model.nodes);
    for (const node of model.nodes) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "editor-node-item";
      btn.dataset.nodeId = node.id;
      if (node.id === this._selectedNodeId) {
        btn.classList.add("is-selected");
      }
      const depth = depths.get(node.id) || 0;
      btn.style.paddingLeft = `${8 + depth * 12}px`;

      const nameSpan = document.createElement("span");
      nameSpan.className = "editor-node-name";
      nameSpan.textContent = node.id;

      const metaSpan = document.createElement("span");
      metaSpan.className = "editor-node-meta";
      metaSpan.textContent = node.render === null ? "virtual" : `z:${node.zIndex}`;

      btn.appendChild(nameSpan);
      btn.appendChild(metaSpan);
      btn.addEventListener("click", () => this.selectNode(node.id));
      listEl.appendChild(btn);
    }
  }

  _renderInspector() {
    this._fieldEls.clear();
    const nodeForm = this._els.nodeForm;
    const physForm = this._els.physicsForm;
    nodeForm.innerHTML = "";
    physForm.innerHTML = "";

    const rig = this._app.rigEngine;
    const model = this._app.model;
    if (!rig || !model || !this._selectedNodeId) {
      this._els.selectedBadge.textContent = "-";
      nodeForm.innerHTML = '<div class="editor-empty">ノードが選択されていません</div>';
      physForm.innerHTML = '<div class="editor-empty">-</div>';
      return;
    }

    const node = rig.sceneGraph.getNode(this._selectedNodeId);
    if (!node) return;

    const isVirtual = node.render === null;
    const isLocked = this._mode !== "adjust";
    const dims = rig.getNodeDimensions(node.id);
    this._els.selectedBadge.textContent = isVirtual ? `${node.id} (virtual)` : node.id;

    // 1. Position [x, y]
    const posRow = this._createPairRow("position (px)", [
      {
        fieldKey: `node:${node.id}:posX`,
        label: "X",
        value: formatExactNumber(node.transform.position[0]),
        disabled: isLocked,
        onInput: (raw) => this._handleNodePosInput(node.id, "x", raw),
      },
      {
        fieldKey: `node:${node.id}:posY`,
        label: "Y",
        value: formatExactNumber(node.transform.position[1]),
        disabled: isLocked,
        onInput: (raw) => this._handleNodePosInput(node.id, "y", raw),
      },
    ]);
    nodeForm.appendChild(posRow);

    // 2. Pivot [u, v] (normalized [0, 1]) + Pivot [px, py]
    const pivotRow = this._createPairRow("pivot [0..1]", [
      {
        fieldKey: `node:${node.id}:pivotX`,
        label: "U",
        value: isVirtual ? "-" : formatExactNumber(node.pivot[0]),
        disabled: isLocked || isVirtual,
        onInput: (raw) => this._handleNodePivotNormInput(node.id, "x", raw),
      },
      {
        fieldKey: `node:${node.id}:pivotY`,
        label: "V",
        value: isVirtual ? "-" : formatExactNumber(node.pivot[1]),
        disabled: isLocked || isVirtual,
        onInput: (raw) => this._handleNodePivotNormInput(node.id, "y", raw),
      },
    ]);
    nodeForm.appendChild(pivotRow);

    if (!isVirtual && dims) {
      const pivPx = rig.getNodePivotPx(node.id);
      const pivotPxRow = this._createPairRow(`pivot (px / ${dims.width}×${dims.height})`, [
        {
          fieldKey: `node:${node.id}:pivotPxX`,
          label: "Px",
          value: formatExactNumber(pivPx.x),
          disabled: isLocked,
          onInput: (raw) => this._handleNodePivotPxInput(node.id, "x", raw),
        },
        {
          fieldKey: `node:${node.id}:pivotPxY`,
          label: "Py",
          value: formatExactNumber(pivPx.y),
          disabled: isLocked,
          onInput: (raw) => this._handleNodePivotPxInput(node.id, "y", raw),
        },
      ]);
      nodeForm.appendChild(pivotPxRow);
    }

    // 3. zIndex (integer)
    const zRow = this._createSingleRow({
      title: "zIndex (整数)",
      fieldKey: `node:${node.id}:zIndex`,
      value: isVirtual ? "-" : formatExactNumber(node.zIndex),
      disabled: isLocked || isVirtual,
      onInput: (raw) => this._handleNodeZInput(node.id, raw),
    });
    nodeForm.appendChild(zRow);

    // 4. Existing Physics targeting this node
    const rules = model.physics.filter((p) => p.target === node.id);
    if (rules.length === 0) {
      const empty = document.createElement("div");
      empty.className = "editor-empty";
      empty.textContent = "このノードを対象とする既存ばね物理はありません（編集無効）";
      physForm.appendChild(empty);
    } else {
      for (const rule of rules) {
        const card = document.createElement("div");
        card.className = "editor-phys-card";
        const head = document.createElement("div");
        head.className = "editor-phys-head";
        head.textContent = `${rule.id} (${rule.property})`;
        card.appendChild(head);

        for (const key of ALLOWED_SPRING_KEYS) {
          const row = this._createSingleRow({
            title: key,
            fieldKey: `phys:${rule.id}:${key}`,
            value: formatExactNumber(rule.params[key]),
            disabled: isLocked,
            onInput: (raw) => this._handlePhysicsInput(rule.id, key, raw),
          });
          card.appendChild(row);
        }
        physForm.appendChild(card);
      }
    }
  }

  /**
   * @param {string} title
   * @param {Array<{ fieldKey: string, label: string, value: string, disabled: boolean, onInput: (raw: string) => void }>} items
   */
  _createPairRow(title, items) {
    const group = document.createElement("div");
    group.className = "editor-field-group";

    const titleEl = document.createElement("div");
    titleEl.className = "editor-field-label";
    titleEl.textContent = title;
    group.appendChild(titleEl);

    const grid = document.createElement("div");
    grid.className = "editor-pair-grid";

    for (const item of items) {
      const cell = document.createElement("div");
      cell.className = "editor-cell";

      const subLabel = document.createElement("label");
      subLabel.className = "editor-sub-label";
      const inputId = `ed-${item.fieldKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
      subLabel.htmlFor = inputId;
      subLabel.textContent = item.label;

      const input = document.createElement("input");
      input.type = "text";
      input.inputMode = "decimal";
      input.id = inputId;
      input.className = "editor-input";
      input.dataset.fieldKey = item.fieldKey;
      input.disabled = item.disabled;

      const invalid = this._invalidFields.get(item.fieldKey);
      input.value = invalid ? invalid.rawText : item.value;

      const errEl = document.createElement("div");
      errEl.className = "editor-field-error";
      if (invalid) {
        input.classList.add("is-invalid");
        errEl.textContent = invalid.message;
      } else {
        errEl.hidden = true;
      }

      input.addEventListener("input", () => item.onInput(input.value));

      this._fieldEls.set(item.fieldKey, { input, errorEl: errEl });
      cell.appendChild(subLabel);
      cell.appendChild(input);
      cell.appendChild(errEl);
      grid.appendChild(cell);
    }

    group.appendChild(grid);
    return group;
  }

  /**
   * @param {{ title: string, fieldKey: string, value: string, disabled: boolean, onInput: (raw: string) => void }} item
   */
  _createSingleRow(item) {
    const group = document.createElement("div");
    group.className = "editor-field-group editor-single-row";

    const rowTop = document.createElement("div");
    rowTop.className = "editor-single-top";

    const label = document.createElement("label");
    label.className = "editor-field-label";
    const inputId = `ed-${item.fieldKey.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
    label.htmlFor = inputId;
    label.textContent = item.title;

    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.id = inputId;
    input.className = "editor-input";
    input.dataset.fieldKey = item.fieldKey;
    input.disabled = item.disabled;

    const invalid = this._invalidFields.get(item.fieldKey);
    input.value = invalid ? invalid.rawText : item.value;

    const errEl = document.createElement("div");
    errEl.className = "editor-field-error";
    if (invalid) {
      input.classList.add("is-invalid");
      errEl.textContent = invalid.message;
    } else {
      errEl.hidden = true;
    }

    input.addEventListener("input", () => item.onInput(input.value));

    this._fieldEls.set(item.fieldKey, { input, errorEl: errEl });
    rowTop.appendChild(label);
    rowTop.appendChild(input);
    group.appendChild(rowTop);
    group.appendChild(errEl);
    return group;
  }

  /**
   * @param {string} fieldKey
   * @param {string} rawText
   * @param {string} message
   */
  _markFieldInvalid(fieldKey, rawText, message) {
    this._invalidFields.set(fieldKey, { rawText, message });
    const entry = this._fieldEls.get(fieldKey);
    if (entry) {
      entry.input.classList.add("is-invalid");
      entry.errorEl.textContent = message;
      entry.errorEl.hidden = false;
    }
    this._updatePatchSummary();
  }

  /**
   * @param {string} fieldKey
   */
  _clearFieldInvalid(fieldKey) {
    this._invalidFields.delete(fieldKey);
    const entry = this._fieldEls.get(fieldKey);
    if (entry) {
      entry.input.classList.remove("is-invalid");
      entry.errorEl.textContent = "";
      entry.errorEl.hidden = true;
    }
  }

  /**
   * @param {string} nodeId
   * @param {"x" | "y"} axis
   * @param {string} raw
   */
  _handleNodePosInput(nodeId, axis, raw) {
    const fieldKey = axis === "x" ? `node:${nodeId}:posX` : `node:${nodeId}:posY`;
    const parsed = parseStrictNumberInput(raw);
    if (!parsed.ok) {
      this._markFieldInvalid(fieldKey, raw, parsed.message);
      return;
    }
    const err = validateNodePositionComponent(parsed.value);
    if (err) {
      this._markFieldInvalid(fieldKey, raw, err);
      return;
    }
    const rig = this._app.rigEngine;
    const origNode = this._getOriginalNode(nodeId);
    const node = rig ? rig.sceneGraph.getNode(nodeId) : null;
    if (!rig || !node || !origNode) return;

    this._clearFieldInvalid(fieldKey);
    const nextX = axis === "x" ? parsed.value : node.transform.position[0];
    const nextY = axis === "y" ? parsed.value : node.transform.position[1];
    this._setNodePatchField(
      nodeId,
      axis === "x" ? "positionX" : "positionY",
      parsed.value,
      origNode.transform.position[axis === "x" ? 0 : 1]
    );

    const items = rig.setNodeBasePosition(nodeId, nextX, nextY);
    if (items) this._app.renderer.render(items);
    this._updatePatchSummary();
    this.gizmo.redraw();
  }

  /**
   * @param {string} nodeId
   * @param {"x" | "y"} axis
   * @param {string} raw
   */
  _handleNodePivotNormInput(nodeId, axis, raw) {
    const fieldKey = axis === "x" ? `node:${nodeId}:pivotX` : `node:${nodeId}:pivotY`;
    const parsed = parseStrictNumberInput(raw);
    if (!parsed.ok) {
      this._markFieldInvalid(fieldKey, raw, parsed.message);
      return;
    }
    const err = validateNodePivotComponent(parsed.value);
    if (err) {
      this._markFieldInvalid(fieldKey, raw, err);
      return;
    }

    const rig = this._app.rigEngine;
    const node = rig ? rig.sceneGraph.getNode(nodeId) : null;
    if (!rig || !node || node.render === null) return;

    this._clearFieldInvalid(fieldKey);
    this.setNodePivot(
      nodeId,
      axis === "x" ? parsed.value : node.pivot[0],
      axis === "y" ? parsed.value : node.pivot[1],
      { updateAxes: { x: axis === "x", y: axis === "y" } }
    );
  }

  /**
   * @param {string} nodeId
   * @param {"x" | "y"} axis
   * @param {string} raw
   */
  _handleNodePivotPxInput(nodeId, axis, raw) {
    const fieldKey = axis === "x" ? `node:${nodeId}:pivotPxX` : `node:${nodeId}:pivotPxY`;
    const parsed = parseStrictNumberInput(raw);
    if (!parsed.ok) {
      this._markFieldInvalid(fieldKey, raw, parsed.message);
      return;
    }
    const rig = this._app.rigEngine;
    const node = rig ? rig.sceneGraph.getNode(nodeId) : null;
    const dims = rig ? rig.getNodeDimensions(nodeId) : null;
    if (!rig || !node || node.render === null || !dims) return;

    const maxDim = axis === "x" ? dims.width : dims.height;
    if (parsed.value < 0 || parsed.value > maxDim) {
      this._markFieldInvalid(fieldKey, raw, `must be within [0, ${maxDim}] px`);
      return;
    }
    const norm = parsed.value / maxDim;
    const err = validateNodePivotComponent(norm);
    if (err) {
      this._markFieldInvalid(fieldKey, raw, err);
      return;
    }

    this._clearFieldInvalid(fieldKey);
    this.setNodePivot(
      nodeId,
      axis === "x" ? norm : node.pivot[0],
      axis === "y" ? norm : node.pivot[1],
      { updateAxes: { x: axis === "x", y: axis === "y" } }
    );
  }

  /**
   * @param {string} nodeId
   * @param {string} raw
   */
  _handleNodeZInput(nodeId, raw) {
    const fieldKey = `node:${nodeId}:zIndex`;
    const parsed = parseStrictNumberInput(raw);
    if (!parsed.ok) {
      this._markFieldInvalid(fieldKey, raw, parsed.message);
      return;
    }
    const err = validateNodeZIndex(parsed.value);
    if (err) {
      this._markFieldInvalid(fieldKey, raw, err);
      return;
    }
    this._clearFieldInvalid(fieldKey);
    this.setNodeZIndex(nodeId, parsed.value);
  }

  /**
   * @param {string} physId
   * @param {"stiffness" | "damping" | "mass" | "inputScale" | "maxOutput"} key
   * @param {string} raw
   */
  _handlePhysicsInput(physId, key, raw) {
    const fieldKey = `phys:${physId}:${key}`;
    const parsed = parseStrictNumberInput(raw);
    if (!parsed.ok) {
      this._markFieldInvalid(fieldKey, raw, parsed.message);
      return;
    }
    const err = validateSpringParam(key, parsed.value);
    if (err) {
      this._markFieldInvalid(fieldKey, raw, err);
      return;
    }
    this._clearFieldInvalid(fieldKey);
    this.setPhysicsParam(physId, key, parsed.value);
  }

  /**
   * Sync input elements from live engine values without overwriting active focused or invalid inputs.
   */
  _syncFormValuesFromEngine() {
    const rig = this._app.rigEngine;
    const model = this._app.model;
    if (!rig || !model || !this._selectedNodeId) return;

    const node = rig.sceneGraph.getNode(this._selectedNodeId);
    if (!node) return;
    const isVirtual = node.render === null;
    const dims = rig.getNodeDimensions(node.id);
    const pivPx = rig.getNodePivotPx(node.id);

    const setIfClean = (fieldKey, valueStr) => {
      if (this._invalidFields.has(fieldKey)) return;
      const entry = this._fieldEls.get(fieldKey);
      if (!entry) return;
      if (document.activeElement === entry.input) return;
      entry.input.value = valueStr;
      entry.input.classList.remove("is-invalid");
      entry.errorEl.hidden = true;
    };

    setIfClean(`node:${node.id}:posX`, formatExactNumber(node.transform.position[0]));
    setIfClean(`node:${node.id}:posY`, formatExactNumber(node.transform.position[1]));
    if (!isVirtual) {
      setIfClean(`node:${node.id}:pivotX`, formatExactNumber(node.pivot[0]));
      setIfClean(`node:${node.id}:pivotY`, formatExactNumber(node.pivot[1]));
      if (dims) {
        setIfClean(`node:${node.id}:pivotPxX`, formatExactNumber(pivPx.x));
        setIfClean(`node:${node.id}:pivotPxY`, formatExactNumber(pivPx.y));
      }
      setIfClean(`node:${node.id}:zIndex`, formatExactNumber(node.zIndex));
    }

    for (const rule of model.physics) {
      if (rule.target !== node.id) continue;
      for (const key of ALLOWED_SPRING_KEYS) {
        setIfClean(`phys:${rule.id}:${key}`, formatExactNumber(rule.params[key]));
      }
    }
  }

  _updatePatchSummary() {
    let count = 0;
    for (const np of Object.values(this._patch.nodes)) {
      count += Object.keys(np).length;
    }
    for (const pp of Object.values(this._patch.physics)) {
      count += Object.keys(pp).length;
    }

    const errCount = this._invalidFields.size;
    if (errCount > 0) {
      this._els.patchStatus.textContent = `入力エラー ${errCount}件（書き出し不可）`;
      this._els.patchStatus.classList.add("is-error");
      this._els.downloadBtn.disabled = true;
      this._els.copyBtn.disabled = true;
      const messages = Array.from(this._invalidFields.entries()).map(([k, v]) => `${k}: ${v.message}`);
      this._els.exportError.textContent = messages.join("\n");
      this._els.exportError.hidden = false;
    } else {
      this._els.patchStatus.textContent = count > 0 ? `編集パッチ: ${count}項目` : "変更なし（原本と一致）";
      this._els.patchStatus.classList.remove("is-error");
      this._els.downloadBtn.disabled = !this._app.originalModel;
      this._els.copyBtn.disabled = !this._app.originalModel;
      this._els.exportError.textContent = "";
      this._els.exportError.hidden = true;
    }
  }

  _handleDownload() {
    try {
      const jsonText = this.exportModelJson();
      const blob = new Blob([jsonText], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "model.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      this._els.exportError.hidden = true;
    } catch (err) {
      this._els.exportError.textContent = err instanceof Error ? err.message : String(err);
      this._els.exportError.hidden = false;
    }
  }

  async _handleCopy() {
    try {
      const jsonText = this.exportModelJson();
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(jsonText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = jsonText;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      this._els.patchStatus.textContent = "JSON をクリップボードにコピーしました";
      this._els.exportError.hidden = true;
    } catch (err) {
      this._els.exportError.textContent = err instanceof Error ? err.message : String(err);
      this._els.exportError.hidden = false;
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    this.gizmo.destroy();

    for (const entry of this._listeners) {
      entry.target.removeEventListener(entry.type, entry.handler);
    }
    this._listeners = [];
    this._fieldEls.clear();

    if (this._stageFrame) {
      this._stageFrame.classList.remove("stage-bg-dark", "stage-bg-light");
    }

    if (this._rootEl.parentNode) {
      this._rootEl.parentNode.removeChild(this._rootEl);
    }

    // Return rigEngine cleanly to playback pose with zero edit-induced spring impulse
    if (this._app.rigEngine) {
      const items = this._app.rigEngine.setEditPoseMode(false);
      this._app.renderer.render(items);
    }
  }
}

/**
 * Factory entry point imported dynamically by main.js.
 * @param {{
 *   app: import("../main.js").ModularAvatarApp,
 *   mountHost: HTMLElement,
 *   stageFrame: HTMLElement | null,
 *   onCloseRequest: () => void,
 * }} options
 * @returns {EditorController}
 */
export function createEditor(options) {
  return new EditorController(options);
}
