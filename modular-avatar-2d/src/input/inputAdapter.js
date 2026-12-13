/**
 * @fileoverview External input gateway connecting UI controls or test harnesses to ParameterStore.
 */

export class InputAdapter {
  /**
   * @param {import("./parameterStore.js").ParameterStore} parameterStore
   * @param {import("./autoControllers.js").AutoControllers | null} [autoControllers]
   */
  constructor(parameterStore, autoControllers = null) {
    /** @type {import("./parameterStore.js").ParameterStore} */
    this._store = parameterStore;
    /** @type {import("./autoControllers.js").AutoControllers | null} */
    this._autoControllers = autoControllers;
    /** @type {Set<(snapshot: Record<string, number | string>) => void>} */
    this._listeners = new Set();
  }

  /**
   * Replace underlying ParameterStore and AutoControllers (e.g., on model switch).
   * @param {import("./parameterStore.js").ParameterStore} parameterStore
   * @param {import("./autoControllers.js").AutoControllers | null} [autoControllers]
   */
  attachStore(parameterStore, autoControllers = null) {
    this._store = parameterStore;
    this._autoControllers = autoControllers;
    this._notify();
  }

  /**
   * Write a manual parameter value.
   * Ignored (without queueing or addition) while an AutoController is ON for `id`.
   * @param {string} id
   * @param {unknown} value
   * @returns {boolean}
   */
  setParameter(id, value) {
    if (this._autoControllers && this._autoControllers.isEnabled(id)) {
      return false;
    }
    const ok = this._store.set(id, value);
    if (ok) this._notify();
    return ok;
  }

  /**
   * Toggle Auto ON/OFF for a controlled parameter, optionally with an atomic manual value
   * when switching OFF (atomic OFF + manual value wins immediately).
   * @param {string} id
   * @param {boolean} enabled
   * @param {unknown} [manualValue]
   * @returns {boolean}
   */
  setParameterAuto(id, enabled, manualValue) {
    if (!this._autoControllers || !this._autoControllers.hasController(id)) {
      return false;
    }
    const opts = manualValue !== undefined ? { manualValue } : undefined;
    const ok = this._autoControllers.setEnabled(id, enabled, opts);
    if (ok) this._notify();
    return ok;
  }

  /**
   * Apply a batch of manual parameter values (ignores parameters with Auto ON).
   * @param {Record<string, unknown>} values
   */
  setParameters(values) {
    let changed = false;
    for (const [id, val] of Object.entries(values)) {
      if (this._autoControllers && this._autoControllers.isEnabled(id)) {
        continue;
      }
      if (this._store.set(id, val)) {
        changed = true;
      }
    }
    if (changed) this._notify();
  }

  /**
   * Reset all non-auto (or Auto OFF) parameters to schema defaults.
   * Parameters with Auto ON remain owned by their AutoController.
   */
  resetAll() {
    for (const def of this._store.getDefinitions()) {
      if (this._autoControllers && this._autoControllers.isEnabled(def.id)) {
        continue;
      }
      this._store.set(def.id, def.default);
    }
    this._notify();
  }

  /**
   * @param {string} id
   * @returns {number | string | undefined}
   */
  getParameter(id) {
    return this._store.get(id);
  }

  /**
   * @returns {Record<string, number | string>}
   */
  getSnapshot() {
    return this._store.getSnapshot();
  }

  /**
   * @param {(snapshot: Record<string, number | string>) => void} listener
   * @returns {() => void} Unsubscribe callback
   */
  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _notify() {
    const snapshot = this._store.getSnapshot();
    for (const listener of this._listeners) {
      listener(snapshot);
    }
  }
}
