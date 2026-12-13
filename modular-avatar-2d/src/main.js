/**
 * @fileoverview Application bootstrap, RAF loop, visibility handling, and data-driven debug UI.
 * Contains zero part-specific or node-ID-specific logic.
 */

import { ModelValidationError } from "./core/schemaValidator.js";
import { ParameterStore } from "./input/parameterStore.js";
import { AutoControllers } from "./input/autoControllers.js";
import { InputAdapter } from "./input/inputAdapter.js";
import { RigEngine } from "./compute/rigEngine.js";
import { loadModelFromData, loadModelFromUrl } from "./loader/modelLoader.js";
import { PixiRenderer } from "./render/pixiRenderer.js";

export class ModularAvatarApp {
  constructor() {
    this.renderer = new PixiRenderer();
    /** @type {ParameterStore | null} */
    this.parameterStore = null;
    /** @type {AutoControllers | null} */
    this.autoControllers = null;
    /** @type {InputAdapter | null} */
    this.inputAdapter = null;
    /** @type {RigEngine | null} */
    this.rigEngine = null;
    /** @type {import("./core/types.js").ModelData | null} */
    this.model = null;
    /** @type {import("./core/types.js").ModelData | null} */
    this.originalModel = null;
    /** @type {string | null} */
    this.modelUrl = null;
    /** @type {Map<string, import("./core/types.js").LoadedAsset> | null} */
    this.loadedAssets = null;
    /** @type {string | null} */
    this.currentViewportName = null;
    /** @type {Error | null} */
    this.lastError = null;

    /** @type {any | null} */
    this._editor = null;
    /** @type {Promise<any> | null} */
    this._editorLoadingPromise = null;
    this._editorModuleLoaded = false;

    this._rafId = 0;
    this._lastTimestamp = null;
    this._loopPaused = false;
    this._destroyed = false;
    /** @type {Array<{ timestampMs: number, hidden: boolean, source: string, controllers?: Record<string, Object> }>} */
    this._visibilityLog = [];

    this._dom = {
      layout: document.querySelector(".layout"),
      stageFrame: document.querySelector(".stage-frame"),
      mount: document.getElementById("canvas-mount"),
      statusBar: document.getElementById("status-bar"),
      errorPanel: document.getElementById("error-panel"),
      modelSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById("model-select")),
      viewportSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById("viewport-select")),
      paramsContainer: document.getElementById("params-container"),
      resetParamsBtn: document.getElementById("reset-params-btn"),
      editorToggleBtn: /** @type {HTMLButtonElement | null} */ (document.getElementById("editor-toggle-btn")),
    };

    /** @type {Map<string, { input: HTMLInputElement | HTMLSelectElement, valueEl: HTMLElement | null, autoCheckbox: HTMLInputElement | null }>} */
    this._paramControls = new Map();

    this._onVisibilityChange = this._handleVisibilityChange.bind(this);
    this._onAnimationFrame = this._handleAnimationFrame.bind(this);
  }

  /**
   * @param {{ width?: number, height?: number, resolution?: number, initialModelUrl?: string }} [options]
   */
  async init(options = {}) {
    const query = new URLSearchParams(window.location.search);
    const dprParam = query.get("dpr");
    const parsedDpr = dprParam !== null ? Number(dprParam) : NaN;
    const resolution =
      options.resolution ??
      (Number.isFinite(parsedDpr) && parsedDpr > 0 ? parsedDpr : window.devicePixelRatio || 1);

    await this.renderer.init(this._dom.mount, {
      width: options.width ?? 512,
      height: options.height ?? 512,
      resolution,
    });

    this._bindUIEvents();
    document.addEventListener("visibilitychange", this._onVisibilityChange);

    const initialModelUrl =
      options.initialModelUrl ??
      query.get("model") ??
      (this._dom.modelSelect ? this._dom.modelSelect.value : "./assets/stage0-dummy/model.json");

    if (this._dom.modelSelect) {
      const hasOption = Array.from(this._dom.modelSelect.options).some(
        (opt) => opt.value === initialModelUrl
      );
      if (hasOption) {
        this._dom.modelSelect.value = initialModelUrl;
      }
    }

    await this.loadModel(initialModelUrl).catch(() => {
      // Error already displayed in error panel; canvas stays clean
    });

    // Normal mode incurs zero editor JS/CSS fetches, DOM, Graphics, listeners, or tickers.
    // Only ?editor=1 triggers dynamic loading at startup.
    if (query.get("editor") === "1") {
      await this.openEditor();
    }

    this._startLoop();
  }

  _bindUIEvents() {
    if (this._dom.modelSelect) {
      this._dom.modelSelect.addEventListener("change", () => {
        const nextUrl = this._dom.modelSelect.value;
        this.loadModel(nextUrl).catch(() => {});
      });
    }

    if (this._dom.viewportSelect) {
      this._dom.viewportSelect.addEventListener("change", () => {
        this.setViewport(this._dom.viewportSelect.value);
      });
    }

    if (this._dom.resetParamsBtn) {
      this._dom.resetParamsBtn.addEventListener("click", () => {
        this.resetParameters();
      });
    }

    if (this._dom.editorToggleBtn) {
      this._dom.editorToggleBtn.addEventListener("click", () => {
        if (this.isEditorOpen()) {
          this.closeEditor();
        } else {
          this.openEditor().catch(() => {});
        }
      });
    }
  }

  /**
   * Dynamically load styles/editor.css and src/editor/editorPanel.js and open the adjustment UI.
   * Never executed on normal URL cold load unless ?editor=1 or user clicks the open button.
   */
  async openEditor() {
    if (this._destroyed) return null;
    if (this._editor) return this._editor;
    if (this._editorLoadingPromise) return this._editorLoadingPromise;

    this._editorLoadingPromise = (async () => {
      await this._ensureEditorStylesheet();
      const mod = await import("./editor/editorPanel.js");
      this._editorModuleLoaded = true;
      if (this._destroyed) return null;

      const mountHost = /** @type {HTMLElement} */ (this._dom.layout || document.body);
      this._editor = mod.createEditor({
        app: this,
        mountHost,
        stageFrame: /** @type {HTMLElement | null} */ (this._dom.stageFrame),
        onCloseRequest: () => this.closeEditor(),
      });
      this._updateEditorToggleButton();
      this._updateStatusBar();
      return this._editor;
    })();

    try {
      return await this._editorLoadingPromise;
    } finally {
      this._editorLoadingPromise = null;
    }
  }

  /**
   * Close and completely destroy the adjustment UI, removing all editor DOM,
   * Pixi Graphics overlay, event listeners, and editor stylesheet link.
   */
  closeEditor() {
    if (this._editor) {
      const ed = this._editor;
      this._editor = null;
      ed.destroy();
    }
    const link = document.getElementById("editor-stylesheet");
    if (link && link.parentNode) {
      link.parentNode.removeChild(link);
    }
    this._lastTimestamp = null;
    this._updateEditorToggleButton();
    this._updateStatusBar();
  }

  /**
   * @returns {boolean}
   */
  isEditorOpen() {
    return this._editor !== null;
  }

  /**
   * @returns {any | null}
   */
  getEditor() {
    return this._editor;
  }

  /**
   * Diagnostic snapshot for verifying zero normal-mode overhead and clean open/close lifecycle (P9c).
   */
  getEditorDiagnostics() {
    const scene = this.renderer.getSceneStructure();
    return {
      isOpen: this._editor !== null,
      editorModuleLoaded: this._editorModuleLoaded,
      hasEditorDom: Boolean(document.getElementById("editor-panel")),
      hasEditorStylesheet: Boolean(document.getElementById("editor-stylesheet")),
      overlayChildCount: scene ? scene.overlayChildCount : 0,
      activeListenerCount: this._editor ? this._editor.getActiveListenerCount() : 0,
      pixiTickerStarted: Boolean(this.renderer._app && this.renderer._app.ticker.started),
      pixiTickerCount: this.renderer._app ? this.renderer._app.ticker.count : 0,
    };
  }

  /**
   * Reset manual parameters to schema defaults before entering read-only playback preview
   * so preview starts settled from defaults and never resumes pre-edit transition legs.
   */
  resetManualParametersForPreview() {
    if (!this.inputAdapter || !this.parameterStore) return;
    this.inputAdapter.resetAll();
    for (const def of this.parameterStore.getDefinitions()) {
      this._syncParamControl(def.id);
    }
  }

  /**
   * Callback invoked by EditorController when switching between "adjust" and "preview".
   * @param {"adjust" | "preview"} _mode
   */
  onEditorModeChanged(_mode) {
    this._lastTimestamp = null;
    if (this.parameterStore) {
      for (const def of this.parameterStore.getDefinitions()) {
        this._syncParamControl(def.id);
      }
    }
    this._updateStatusBar();
  }

  /**
   * Resize logical renderer dimensions / DPR and notify active editor overlay (cancelling drags).
   * @param {number} width
   * @param {number} height
   * @param {number} [resolution]
   */
  resizeRenderer(width, height, resolution) {
    this.renderer.resize(width, height, resolution);
    if (this.rigEngine) {
      this.renderer.render(this.rigEngine.getRenderItems());
    }
    if (this._editor) {
      this._editor.onRendererResized();
    }
    this._updateStatusBar();
  }

  _ensureEditorStylesheet() {
    if (document.getElementById("editor-stylesheet")) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const link = document.createElement("link");
      link.id = "editor-stylesheet";
      link.rel = "stylesheet";
      link.href = "./styles/editor.css";
      link.onload = () => resolve();
      link.onerror = () => resolve();
      document.head.appendChild(link);
    });
  }

  _updateEditorToggleButton() {
    if (!this._dom.editorToggleBtn) return;
    this._dom.editorToggleBtn.textContent = this._editor ? "調整UIを閉じる" : "調整UIを開く";
  }

  /**
   * Load and activate a model from a relative URL.
   * On failure, clears any active render and shows exact JSON path & reason.
   * @param {string} relativeModelUrl
   */
  async loadModel(relativeModelUrl) {
    this._clearError();
    try {
      const loaded = await loadModelFromUrl(relativeModelUrl);
      this._activateLoadedModel(loaded);
      return loaded.model;
    } catch (err) {
      this._handleLoadFailure(err);
      throw err;
    }
  }

  /**
   * Load and activate a model from an in-memory JSON object (resolved against baseUrl).
   * @param {unknown} rawData
   * @param {string} [baseUrl]
   */
  async loadModelFromData(rawData, baseUrl = new URL("./assets/stage0-dummy/model.json", window.location.href).href) {
    this._clearError();
    try {
      const loaded = await loadModelFromData(rawData, baseUrl);
      this._activateLoadedModel(loaded);
      return loaded.model;
    } catch (err) {
      this._handleLoadFailure(err);
      throw err;
    }
  }

  /**
   * @param {{
   *   model: import("./core/types.js").ModelData,
   *   originalModel: import("./core/types.js").ModelData,
   *   modelUrl: string,
   *   assets: Map<string, import("./core/types.js").LoadedAsset>,
   *   assetDimensions: Map<string, { width: number, height: number }>
   * }} loaded
   */
  _activateLoadedModel(loaded) {
    this.model = loaded.model;
    this.originalModel = loaded.originalModel;
    this.modelUrl = loaded.modelUrl;
    this.loadedAssets = loaded.assets;
    this.parameterStore = new ParameterStore(loaded.model.parameters);
    this.autoControllers = new AutoControllers(loaded.model.controllers, this.parameterStore);
    this.autoControllers.setVisibilityHidden(document.hidden);

    if (!this.inputAdapter) {
      this.inputAdapter = new InputAdapter(this.parameterStore, this.autoControllers);
    } else {
      this.inputAdapter.attachStore(this.parameterStore, this.autoControllers);
    }

    this.rigEngine = new RigEngine(loaded.model, this.parameterStore, loaded.assetDimensions);
    this.rigEngine.setVisibilityHidden(document.hidden);

    this.renderer.loadAssets(loaded.assets);

    this._rebuildViewportControls(loaded.model);
    this._rebuildParameterControls(loaded.model);

    this.setViewport(loaded.model.viewports.default);

    if (this._editor) {
      this._editor.onModelLoaded();
    } else {
      // Render initial neutral/t=0 frame immediately
      const items = this.rigEngine.update(0);
      this.renderer.render(items);
    }
    this._lastTimestamp = null;
    this._updateStatusBar();
  }

  /**
   * @param {unknown} err
   */
  _handleLoadFailure(err) {
    const error = err instanceof Error ? err : new Error(String(err));
    this.lastError = error;
    this.model = null;
    this.originalModel = null;
    this.modelUrl = null;
    this.loadedAssets = null;
    this.rigEngine = null;
    this.autoControllers = null;
    this.parameterStore = null;
    this.currentViewportName = null;

    // Never leave a partially loaded or stale model rendered on screen
    this.renderer.clearModel();
    this._clearControls();
    if (this._editor) {
      this._editor.onModelLoaded();
    }
    this._showError(error);
    this._updateStatusBar();
  }

  /**
   * @param {string} presetName
   */
  setViewport(presetName) {
    if (!this.model) return false;
    const preset = this.model.viewports.presets[presetName];
    if (!preset) return false;

    this.currentViewportName = presetName;
    this.renderer.setViewport(preset);
    if (this._dom.viewportSelect && this._dom.viewportSelect.value !== presetName) {
      this._dom.viewportSelect.value = presetName;
    }

    // Re-render immediately without mutating compute layer state
    if (this.rigEngine) {
      this.renderer.render(this.rigEngine.getRenderItems());
    }
    if (this._editor) {
      this._editor.onViewportChanged();
    }
    this._updateStatusBar();
    return true;
  }

  /**
   * @returns {string | null}
   */
  getViewportName() {
    return this.currentViewportName;
  }

  /**
   * @param {string} id
   * @param {unknown} value
   */
  setParameter(id, value) {
    if (!this.inputAdapter) return false;
    const ok = this.inputAdapter.setParameter(id, value);
    if (ok) this._syncParamControl(id);
    return ok;
  }

  /**
   * @param {Record<string, unknown>} values
   */
  setParameters(values) {
    if (!this.inputAdapter) return;
    this.inputAdapter.setParameters(values);
    for (const id of Object.keys(values)) {
      this._syncParamControl(id);
    }
  }

  /**
   * Toggle Auto ON/OFF for a controlled parameter.
   * When switching OFF, an optional `manualValue` can be applied atomically in the same action.
   * Re-evaluates and renders at dt = 0 immediately so the change appears in the same frame.
   *
   * @param {string} id
   * @param {boolean} enabled
   * @param {unknown} [manualValue]
   * @returns {boolean}
   */
  setParameterAuto(id, enabled, manualValue) {
    if (!this.inputAdapter) return false;
    const ok = this.inputAdapter.setParameterAuto(id, enabled, manualValue);
    if (ok) {
      this._syncParamControl(id);
      if (this.rigEngine) {
        const items = this.rigEngine.update(0);
        this.renderer.render(items);
      }
    }
    return ok;
  }

  /**
   * @param {string} id
   * @returns {boolean}
   */
  isParameterAuto(id) {
    return this.autoControllers ? this.autoControllers.isEnabled(id) : false;
  }

  /**
   * @returns {Record<string, Object>}
   */
  getControllersSnapshot() {
    return this.autoControllers ? this.autoControllers.getSnapshot() : {};
  }

  resetParameters() {
    if (!this.inputAdapter || !this.parameterStore) return;
    this.inputAdapter.resetAll();
    for (const def of this.parameterStore.getDefinitions()) {
      this._syncParamControl(def.id);
    }
    if (this.rigEngine) {
      const items = this.rigEngine.update(0);
      this.renderer.render(items);
    }
  }

  /**
   * Pause or resume automatic RAF stepping (used by deterministic QA harnesses).
   * @param {boolean} paused
   */
  setLoopPaused(paused) {
    this._loopPaused = Boolean(paused);
    if (!this._loopPaused) {
      this._lastTimestamp = null;
    }
  }

  /**
   * Step one explicit frame (auto controllers -> compute -> render).
   * @param {number} dtSec
   * @param {{ onSubstep?: (simTimeSec: number) => void }} [options]
   */
  stepFrame(dtSec, options) {
    if (!this.rigEngine) return [];
    // In edit adjust mode, stop autonomous clocks, bindings playback, and spring integration
    if (this.rigEngine.isEditPoseMode()) {
      const items = this.rigEngine.update(0);
      this.renderer.render(items);
      if (this._editor) {
        this._editor.onFrameRendered();
      }
      return items;
    }
    if (this.autoControllers) {
      const updated = this.autoControllers.update(dtSec);
      for (const id of updated) {
        this._syncParamControl(id);
      }
    }
    const items = this.rigEngine.update(dtSec, options);
    this.renderer.render(items);
    return items;
  }

  /**
   * Handle visibility transition (used by both real document visibilitychange events and QA harnesses).
   * @param {boolean} hidden
   * @param {string} [source]
   */
  setVisibilityHidden(hidden, source = "api") {
    const nextHidden = Boolean(hidden);
    this._lastTimestamp = null;

    if (nextHidden) {
      if (this.autoControllers) {
        this.autoControllers.setVisibilityHidden(true);
      }
      if (this.rigEngine) {
        this.rigEngine.setVisibilityHidden(true);
      }
    } else {
      const updated = this.autoControllers ? this.autoControllers.setVisibilityHidden(false) : [];
      if (this.rigEngine) {
        this.rigEngine.setVisibilityHidden(false);
      }
      for (const id of updated) {
        this._syncParamControl(id);
      }
      if (this.rigEngine) {
        const items = this.rigEngine.update(0);
        this.renderer.render(items);
      }
    }

    this._visibilityLog.push({
      timestampMs: performance.now(),
      hidden: nextHidden,
      source,
      transitionClockMs: this.rigEngine ? this.rigEngine.getTransitionClockMs() : 0,
      controllers: this.autoControllers ? this.autoControllers.getSnapshot() : {},
      renderItems: this.rigEngine
        ? this.rigEngine.getRenderItems().map((it) => ({
            key: it.key,
            opacity: it.opacity,
            offset: it.transition ? [...it.transition.offset] : [0, 0],
            g: it.transition ? it.transition.g : 1,
            state: it.transition ? it.transition.state : "steady",
          }))
        : [],
    });
    if (this._visibilityLog.length > 64) {
      this._visibilityLog.shift();
    }
  }

  /**
   * Return recorded visibility transition events (for real-tab resume verification).
   */
  getVisibilityLog() {
    return this._visibilityLog.slice();
  }

  _startLoop() {
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._lastTimestamp = null;
    this._rafId = requestAnimationFrame(this._onAnimationFrame);
  }

  /**
   * @param {number} timestamp
   */
  _handleAnimationFrame(timestamp) {
    if (this._destroyed) return;
    this._rafId = requestAnimationFrame(this._onAnimationFrame);

    if (this._loopPaused || !this.rigEngine) {
      this._lastTimestamp = null;
      return;
    }

    if (document.hidden) {
      this._lastTimestamp = null;
      return;
    }

    let dtSec = 0;
    if (this._lastTimestamp !== null) {
      dtSec = Math.max(0, (timestamp - this._lastTimestamp) / 1000);
    }
    this._lastTimestamp = timestamp;

    this.stepFrame(dtSec);
  }

  _handleVisibilityChange() {
    this.setVisibilityHidden(document.hidden, "visibilitychange");
  }

  /**
   * @param {import("./core/types.js").ModelData} model
   */
  _rebuildViewportControls(model) {
    const sel = this._dom.viewportSelect;
    if (!sel) return;
    sel.innerHTML = "";
    for (const presetName of Object.keys(model.viewports.presets)) {
      const opt = document.createElement("option");
      opt.value = presetName;
      opt.textContent = presetName;
      sel.appendChild(opt);
    }
    sel.value = model.viewports.default;
  }

  /**
   * Build data-driven controls directly from model.parameters (zero hardcoded param names).
   * @param {import("./core/types.js").ModelData} model
   */
  _rebuildParameterControls(model) {
    const container = this._dom.paramsContainer;
    this._paramControls.clear();
    if (!container) return;
    container.innerHTML = "";

    for (const def of model.parameters) {
      const row = document.createElement("div");
      row.className = "param-row";

      const head = document.createElement("div");
      head.className = "param-row-head";

      const label = document.createElement("label");
      label.textContent = def.id;
      const inputId = `param-input-${def.id}`;
      label.htmlFor = inputId;

      const headRight = document.createElement("div");
      headRight.className = "param-row-right";

      const hasAuto = this.autoControllers ? this.autoControllers.hasController(def.id) : false;
      const isAutoOn = hasAuto && this.autoControllers.isEnabled(def.id);
      /** @type {HTMLInputElement | null} */
      let autoCheckbox = null;

      if (hasAuto) {
        const autoLabel = document.createElement("label");
        autoLabel.className = "auto-toggle";
        autoCheckbox = document.createElement("input");
        autoCheckbox.type = "checkbox";
        autoCheckbox.id = `param-auto-${def.id}`;
        autoCheckbox.checked = isAutoOn;
        autoCheckbox.addEventListener("change", () => {
          this.setParameterAuto(def.id, autoCheckbox.checked);
        });
        autoLabel.appendChild(autoCheckbox);
        autoLabel.appendChild(document.createTextNode("Auto"));
        headRight.appendChild(autoLabel);
      }

      const valueEl = document.createElement("span");
      valueEl.className = "param-value";
      headRight.appendChild(valueEl);

      head.appendChild(label);
      head.appendChild(headRight);
      row.appendChild(head);

      const currentVal = this.parameterStore ? this.parameterStore.get(def.id) : def.default;

      if (def.type === "float") {
        const slider = document.createElement("input");
        slider.type = "range";
        slider.id = inputId;
        slider.min = String(def.min);
        slider.max = String(def.max);
        slider.step = "0.001";
        slider.value = String(typeof currentVal === "number" ? currentVal : def.default);
        slider.disabled = isAutoOn;
        valueEl.textContent = Number(slider.value).toFixed(3);

        slider.addEventListener("input", () => {
          const val = Number(slider.value);
          this.setParameter(def.id, val);
        });

        row.appendChild(slider);
        this._paramControls.set(def.id, { input: slider, valueEl, autoCheckbox });
      } else if (def.type === "enum") {
        const select = document.createElement("select");
        select.id = inputId;
        for (const v of def.values) {
          const opt = document.createElement("option");
          opt.value = v;
          opt.textContent = v;
          select.appendChild(opt);
        }
        select.value = typeof currentVal === "string" ? currentVal : def.default;
        valueEl.textContent = select.value;

        select.addEventListener("change", () => {
          this.setParameter(def.id, select.value);
        });

        row.appendChild(select);
        this._paramControls.set(def.id, { input: select, valueEl, autoCheckbox });
      }

      container.appendChild(row);
    }
  }

  /**
   * @param {string} id
   */
  _syncParamControl(id) {
    if (!this.parameterStore) return;
    const ctrl = this._paramControls.get(id);
    if (!ctrl) return;
    const val = this.parameterStore.get(id);
    if (typeof val === "number") {
      ctrl.input.value = String(val);
      if (ctrl.valueEl) ctrl.valueEl.textContent = val.toFixed(3);
    } else if (typeof val === "string") {
      ctrl.input.value = val;
      if (ctrl.valueEl) ctrl.valueEl.textContent = val;
    }
    if (ctrl.autoCheckbox && this.autoControllers) {
      const autoOn = this.autoControllers.isEnabled(id);
      ctrl.autoCheckbox.checked = autoOn;
      ctrl.input.disabled = autoOn;
    }
  }

  _clearControls() {
    if (this._dom.viewportSelect) this._dom.viewportSelect.innerHTML = "";
    if (this._dom.paramsContainer) this._dom.paramsContainer.innerHTML = "";
    this._paramControls.clear();
  }

  /**
   * @param {Error} err
   */
  _showError(err) {
    const panel = this._dom.errorPanel;
    if (!panel) return;
    if (err instanceof ModelValidationError) {
      const lines = err.issues.map((i) => `[${i.path}] ${i.message}`);
      panel.textContent = `Model Error:\n${lines.join("\n")}`;
    } else {
      panel.textContent = `Error: ${err.message}`;
    }
    panel.hidden = false;
  }

  _clearError() {
    this.lastError = null;
    if (this._dom.errorPanel) {
      this._dom.errorPanel.textContent = "";
      this._dom.errorPanel.hidden = true;
    }
  }

  _updateStatusBar() {
    const bar = this._dom.statusBar;
    if (!bar) return;
    const scene = this.renderer.getSceneStructure();
    const rendererInfo = scene ? `${scene.rendererName} (${scene.logicalWidth}x${scene.logicalHeight} @${scene.resolution}x)` : "uninitialized";
    if (!this.model) {
      bar.textContent = `Renderer: ${rendererInfo} | Model: none (error)`;
      return;
    }
    const name = this.model.meta?.name ?? "(unnamed)";
    const drawCount = scene ? scene.flatChildIds.length : 0;
    bar.textContent = `Renderer: ${rendererInfo} | Model: ${name} | Viewport: ${this.currentViewportName ?? "-"} | Drawables: ${drawCount}`;
  }

  destroy() {
    this._destroyed = true;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    document.removeEventListener("visibilitychange", this._onVisibilityChange);
    this.closeEditor();
    this.renderer.destroy();
  }
}

const app = new ModularAvatarApp();
// Expose instance for automated verification harnesses
window.__modularAvatarApp = app;
app.init();
