/**
 * @fileoverview Parameter storage with range clamping and invalid-input preservation.
 * Part-agnostic: operates solely on validated parameter definitions from model.json.
 */

import { clamp } from "../core/math2d.js";

export class ParameterStore {
  /**
   * @param {import("../core/types.js").ParameterDef[]} parameterDefs
   */
  constructor(parameterDefs) {
    /** @type {Map<string, import("../core/types.js").ParameterDef>} */
    this._defs = new Map();
    /** @type {Map<string, number | string>} */
    this._values = new Map();

    for (const def of parameterDefs) {
      this._defs.set(def.id, def);
      this._values.set(def.id, def.default);
    }
  }

  /**
   * Set a parameter value. Clamps valid float inputs to [min, max].
   * Invalid inputs (NaN, Infinity, non-number for float, unknown enum value, unknown id)
   * are rejected while keeping the previous valid value intact.
   *
   * @param {string} id
   * @param {unknown} value
   * @returns {boolean} true if accepted, false if rejected
   */
  set(id, value) {
    const def = this._defs.get(id);
    if (!def) return false;

    if (def.type === "float") {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return false;
      }
      this._values.set(id, clamp(value, def.min, def.max));
      return true;
    }

    if (def.type === "enum") {
      if (typeof value !== "string" || !def.values.includes(value)) {
        return false;
      }
      this._values.set(id, value);
      return true;
    }

    return false;
  }

  /**
   * @param {string} id
   * @returns {number | string | undefined}
   */
  get(id) {
    return this._values.get(id);
  }

  /**
   * @param {string} id
   * @returns {import("../core/types.js").ParameterDef | undefined}
   */
  getDefinition(id) {
    return this._defs.get(id);
  }

  /**
   * @returns {import("../core/types.js").ParameterDef[]}
   */
  getDefinitions() {
    return Array.from(this._defs.values());
  }

  /**
   * @returns {Record<string, number | string>}
   */
  getSnapshot() {
    /** @type {Record<string, number | string>} */
    const out = {};
    for (const [id, val] of this._values.entries()) {
      out[id] = val;
    }
    return out;
  }

  /**
   * Reset all parameters to their schema default values.
   */
  reset() {
    for (const [id, def] of this._defs.entries()) {
      this._values.set(id, def.default);
    }
  }
}
