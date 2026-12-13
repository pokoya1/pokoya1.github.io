/**
 * @fileoverview Generic second-order damped spring physics (fixed-timestep integration).
 * Equation: m * q'' + d * q' + k * (q - target) = 0
 * target = clamp(-inputScale * velocity, -maxOutput, +maxOutput)
 */

import {
  clamp,
  extractWorldAngleDeg,
  inverseLinearTransformVector,
  shortestAngleDiffDeg,
  transformPoint,
} from "../core/math2d.js";

/**
 * @typedef {Object} SpringRuleState
 * @property {string} id
 * @property {string} target
 * @property {"rotation" | "position.x" | "position.y" | "mesh.swayX" | "mesh.swayY"} property
 * @property {"parentVelocity"} source
 * @property {import("../core/types.js").SpringParams} params
 * @property {number} q Residual displacement
 * @property {number} v Residual velocity
 * @property {boolean} hasHistory
 * @property {number} prevPivotX
 * @property {number} prevPivotY
 * @property {number} prevAngleDeg
 */

export class SpringPhysics {
  /**
   * @param {import("../core/types.js").PhysicsDef[]} physicsDefs
   */
  constructor(physicsDefs) {
    /** @type {SpringRuleState[]} */
    this._rules = physicsDefs.map((def) => ({
      id: def.id,
      target: def.target,
      property: def.property,
      source: def.source,
      params: { ...def.params },
      q: 0,
      v: 0,
      hasHistory: false,
      prevPivotX: 0,
      prevPivotY: 0,
      prevAngleDeg: 0,
    }));

    /** @type {Map<string, SpringRuleState[]>} */
    this._rulesByTarget = new Map();
    for (const rule of this._rules) {
      let list = this._rulesByTarget.get(rule.target);
      if (!list) {
        list = [];
        this._rulesByTarget.set(rule.target, list);
      }
      list.push(rule);
    }
  }

  /**
   * Prime parent pose history without integrating (used at startup / reset).
   * @param {string} targetNodeId
   * @param {import("../core/types.js").Mat2D | null} parentWorldMatrix
   * @param {{ x: number, y: number }} parentPivotPx
   */
  primeTargetHistory(targetNodeId, parentWorldMatrix, parentPivotPx) {
    const rules = this._rulesByTarget.get(targetNodeId);
    if (!rules || !parentWorldMatrix) return;

    const pivotWorld = transformPoint(parentWorldMatrix, parentPivotPx.x, parentPivotPx.y);
    const angleDeg = extractWorldAngleDeg(parentWorldMatrix);

    for (const rule of rules) {
      rule.prevPivotX = pivotWorld.x;
      rule.prevPivotY = pivotWorld.y;
      rule.prevAngleDeg = angleDeg;
      rule.hasHistory = true;
    }
  }

  /**
   * Advance all physics rules targeting `targetNodeId` by one fixed step `dt`.
   * Parent world matrix must already be committed for the current substep.
   *
   * @param {string} targetNodeId
   * @param {number} dt Fixed step in seconds (1/120)
   * @param {import("../core/types.js").Mat2D | null} parentWorldMatrix
   * @param {{ x: number, y: number }} parentPivotPx
   */
  stepTarget(targetNodeId, dt, parentWorldMatrix, parentPivotPx) {
    const rules = this._rulesByTarget.get(targetNodeId);
    if (!rules || rules.length === 0) return;

    const hasParent = parentWorldMatrix !== null;
    const pivotWorld = hasParent
      ? transformPoint(parentWorldMatrix, parentPivotPx.x, parentPivotPx.y)
      : { x: 0, y: 0 };
    const angleDeg = hasParent ? extractWorldAngleDeg(parentWorldMatrix) : 0;

    for (const rule of rules) {
      let velocity = 0;

      if (hasParent) {
        if (!rule.hasHistory) {
          rule.prevPivotX = pivotWorld.x;
          rule.prevPivotY = pivotWorld.y;
          rule.prevAngleDeg = angleDeg;
          rule.hasHistory = true;
          velocity = 0;
        } else {
          if (rule.property === "rotation") {
            const deltaDeg = shortestAngleDiffDeg(rule.prevAngleDeg, angleDeg);
            velocity = deltaDeg / dt;
          } else {
            const worldVx = (pivotWorld.x - rule.prevPivotX) / dt;
            const worldVy = (pivotWorld.y - rule.prevPivotY) / dt;
            const localVel = inverseLinearTransformVector(parentWorldMatrix, worldVx, worldVy);
            velocity =
              rule.property === "position.x" || rule.property === "mesh.swayX"
                ? localVel.x
                : localVel.y;
          }
          rule.prevPivotX = pivotWorld.x;
          rule.prevPivotY = pivotWorld.y;
          rule.prevAngleDeg = angleDeg;
        }
      }

      const { stiffness: k, damping: d, mass: m, inputScale, maxOutput } = rule.params;
      const target = clamp(-inputScale * velocity, -maxOutput, maxOutput);

      // Symplectic (semi-implicit) Euler integration of m*q'' + d*q' + k*(q - target) = 0
      const acc = (-k * (rule.q - target) - d * rule.v) / m;
      rule.v += acc * dt;
      rule.q += rule.v * dt;

      // Clamp output and halt velocity pushing further beyond output bounds
      if (rule.q > maxOutput) {
        rule.q = maxOutput;
        if (rule.v > 0) rule.v = 0;
      } else if (rule.q < -maxOutput) {
        rule.q = -maxOutput;
        if (rule.v < 0) rule.v = 0;
      }

      // Guard against non-finite drift
      if (!Number.isFinite(rule.q) || !Number.isFinite(rule.v)) {
        rule.q = 0;
        rule.v = 0;
      }
    }
  }

  /**
   * Apply current physics residuals to a node's evaluated TRS & mesh sway state (mutates localState).
   * @param {string} targetNodeId
   * @param {import("./bindingEvaluator.js").EvaluatedNodeState} localState
   */
  applyResiduals(targetNodeId, localState) {
    const rules = this._rulesByTarget.get(targetNodeId);
    if (!rules) return;
    for (const rule of rules) {
      if (rule.property === "rotation") {
        localState.rotation += rule.q;
      } else if (rule.property === "position.x") {
        localState.posX += rule.q;
      } else if (rule.property === "position.y") {
        localState.posY += rule.q;
      } else if (rule.property === "mesh.swayX") {
        localState.meshSwayX += rule.q;
      } else if (rule.property === "mesh.swayY") {
        localState.meshSwayY += rule.q;
      }
    }
  }

  /**
   * Called when tab returns to visible state:
   * Keep residual q, zero velocity v, and reset parent velocity history to avoid resume spikes.
   */
  onVisibilityResume() {
    for (const rule of this._rules) {
      rule.v = 0;
      rule.hasHistory = false;
    }
  }

  /**
   * Full reset to initial rest state.
   */
  reset() {
    for (const rule of this._rules) {
      rule.q = 0;
      rule.v = 0;
      rule.hasHistory = false;
      rule.prevPivotX = 0;
      rule.prevPivotY = 0;
      rule.prevAngleDeg = 0;
    }
  }

  /**
   * Update spring parameters of an existing rule in-place (allowed editor patch keys only).
   * @param {string} ruleId
   * @param {Partial<import("../core/types.js").SpringParams>} nextParams
   * @returns {boolean}
   */
  updateRuleParams(ruleId, nextParams) {
    const rule = this._rules.find((r) => r.id === ruleId);
    if (!rule) return false;
    if (nextParams.stiffness !== undefined) rule.params.stiffness = nextParams.stiffness;
    if (nextParams.damping !== undefined) rule.params.damping = nextParams.damping;
    if (nextParams.mass !== undefined) rule.params.mass = nextParams.mass;
    if (nextParams.inputScale !== undefined) rule.params.inputScale = nextParams.inputScale;
    if (nextParams.maxOutput !== undefined) rule.params.maxOutput = nextParams.maxOutput;
    return true;
  }

  /**
   * Return read-only snapshot of physics state per rule id.
   * @returns {Record<string, { id: string, target: string, property: string, q: number, v: number }>}
   */
  getSnapshot() {
    /** @type {Record<string, { id: string, target: string, property: string, q: number, v: number }>} */
    const out = {};
    for (const rule of this._rules) {
      out[rule.id] = {
        id: rule.id,
        target: rule.target,
        property: rule.property,
        q: rule.q,
        v: rule.v,
      };
    }
    return out;
  }
}
