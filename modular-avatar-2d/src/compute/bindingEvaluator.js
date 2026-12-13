/**
 * @fileoverview Parameter-to-node-property binding evaluator.
 * Evaluates every frame cleanly from JSON neutral values:
 *   res = (setVal ?? neutralVal) * Π(multiply) + Σ(add)
 */

import { clamp, mapClamped } from "../core/math2d.js";
import { MIN_SCALE } from "../core/types.js";

/**
 * @typedef {Object} EvaluatedNodeState
 * @property {number} posX
 * @property {number} posY
 * @property {number} rotation
 * @property {number} scaleX
 * @property {number} scaleY
 * @property {number} opacity
 * @property {number} meshPerspectiveX
 * @property {number} meshPerspectiveY
 * @property {number} meshSwayX
 * @property {number} meshSwayY
 * @property {string | null} slotName
 */

/**
 * @typedef {Object} PropertyBindingBucket
 * @property {import("../core/types.js").BindingDef | null} setBinding
 * @property {import("../core/types.js").BindingDef[]} multiplyBindings
 * @property {import("../core/types.js").BindingDef[]} addBindings
 */

export class BindingEvaluator {
  /**
   * @param {import("../core/types.js").NodeDef[]} nodes
   * @param {import("../core/types.js").BindingDef[]} bindings
   */
  constructor(nodes, bindings) {
    /** @type {import("../core/types.js").NodeDef[]} */
    this._nodes = nodes;

    /** @type {Map<string, Map<string, PropertyBindingBucket>>} */
    this._buckets = new Map();

    for (const node of nodes) {
      this._buckets.set(node.id, new Map());
    }

    for (const binding of bindings) {
      const nodeBuckets = this._buckets.get(binding.target);
      if (!nodeBuckets) continue;
      let bucket = nodeBuckets.get(binding.property);
      if (!bucket) {
        bucket = { setBinding: null, multiplyBindings: [], addBindings: [] };
        nodeBuckets.set(binding.property, bucket);
      }
      if (binding.mode === "set") {
        bucket.setBinding = binding;
      } else if (binding.mode === "multiply") {
        bucket.multiplyBindings.push(binding);
      } else if (binding.mode === "add") {
        bucket.addBindings.push(binding);
      }
    }
  }

  /**
   * Evaluate a single numeric binding's mapped value.
   * @param {import("../core/types.js").BindingDef} binding
   * @param {import("../input/parameterStore.js").ParameterStore} parameterStore
   * @returns {number}
   */
  _evalNumericBinding(binding, parameterStore) {
    const raw = parameterStore.get(binding.param);
    const numVal = typeof raw === "number" ? raw : 0;
    const m = binding.map;
    return mapClamped(numVal, m.inMin, m.inMax, m.outMin, m.outMax);
  }

  /**
   * Evaluate a single slot binding's resulting slot key.
   * @param {import("../core/types.js").BindingDef} binding
   * @param {import("../input/parameterStore.js").ParameterStore} parameterStore
   * @returns {string | null}
   */
  _evalSlotBinding(binding, parameterStore) {
    const raw = parameterStore.get(binding.param);
    if (binding.directMap) {
      return typeof raw === "string" ? raw : null;
    }
    if (binding.cases && typeof raw === "number") {
      for (const c of binding.cases) {
        if (raw <= c.max) {
          return c.value;
        }
      }
      return binding.cases[binding.cases.length - 1].value;
    }
    return null;
  }

  /**
   * Evaluate a numeric property using: (setVal ?? baseVal) * Π(multiply) + Σ(add).
   * @param {number} baseVal
   * @param {PropertyBindingBucket | undefined} bucket
   * @param {import("../input/parameterStore.js").ParameterStore} parameterStore
   * @returns {number}
   */
  _composeNumeric(baseVal, bucket, parameterStore) {
    if (!bucket) return baseVal;
    const start = bucket.setBinding
      ? this._evalNumericBinding(bucket.setBinding, parameterStore)
      : baseVal;

    let prod = 1;
    for (const b of bucket.multiplyBindings) {
      prod *= this._evalNumericBinding(b, parameterStore);
    }

    let sum = 0;
    for (const b of bucket.addBindings) {
      sum += this._evalNumericBinding(b, parameterStore);
    }

    return start * prod + sum;
  }

  /**
   * Evaluate base (pre-physics) TRS, opacity, and slot for every node.
   * Always starts fresh from JSON neutral values.
   *
   * @param {import("../input/parameterStore.js").ParameterStore} parameterStore
   * @returns {Map<string, EvaluatedNodeState>}
   */
  evaluateAll(parameterStore) {
    /** @type {Map<string, EvaluatedNodeState>} */
    const result = new Map();

    for (const node of this._nodes) {
      const nodeBuckets = this._buckets.get(node.id);
      const t = node.transform;

      const posX = this._composeNumeric(t.position[0], nodeBuckets.get("position.x"), parameterStore);
      const posY = this._composeNumeric(t.position[1], nodeBuckets.get("position.y"), parameterStore);
      const rotation = this._composeNumeric(t.rotation, nodeBuckets.get("rotation"), parameterStore);
      const scaleX = Math.max(
        this._composeNumeric(t.scale[0], nodeBuckets.get("scale.x"), parameterStore),
        MIN_SCALE
      );
      const scaleY = Math.max(
        this._composeNumeric(t.scale[1], nodeBuckets.get("scale.y"), parameterStore),
        MIN_SCALE
      );
      const opacity = clamp(
        this._composeNumeric(t.opacity, nodeBuckets.get("opacity"), parameterStore),
        0,
        1
      );

      // Mesh deformation components all have neutral value 0.
      // Safety limits are applied once in MeshDeformer after adding physics residuals.
      const meshPerspectiveX = this._composeNumeric(
        0,
        nodeBuckets.get("mesh.perspectiveX"),
        parameterStore
      );
      const meshPerspectiveY = this._composeNumeric(
        0,
        nodeBuckets.get("mesh.perspectiveY"),
        parameterStore
      );
      const meshSwayX = this._composeNumeric(0, nodeBuckets.get("mesh.swayX"), parameterStore);
      const meshSwayY = this._composeNumeric(0, nodeBuckets.get("mesh.swayY"), parameterStore);

      let slotName = null;
      if (node.render && node.render.mode === "slot") {
        const slotBucket = nodeBuckets.get("slot");
        slotName =
          slotBucket && slotBucket.setBinding
            ? this._evalSlotBinding(slotBucket.setBinding, parameterStore)
            : node.render.defaultSlot;
      }

      result.set(node.id, {
        posX,
        posY,
        rotation,
        scaleX,
        scaleY,
        opacity,
        meshPerspectiveX,
        meshPerspectiveY,
        meshSwayX,
        meshSwayY,
        slotName,
      });
    }

    return result;
  }
}
