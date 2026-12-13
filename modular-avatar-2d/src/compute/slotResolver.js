/**
 * @fileoverview Generic part-agnostic slot resolver and simultaneous cross-fade transition engine (Phase 4).
 *
 * Supports:
 * - render.mode === "single" -> 1 settled item with stable key [nodeId, "single"]
 * - render.mode === "slot" with omitted or { type: "instant" } transition -> instant 0/1 item
 * - render.mode === "slot" with { type: "easing", enter?, exit? } (or v1.4 shorthand { enter?, exit? }):
 *   - Simultaneous cross-transitions with rapid-interruption continuity from displayed (offset, g)
 *   - 5 easing functions (linear, easeInCubic, easeOutCubic, easeInOutCubic, easeOutBack)
 *   - Fixed offset safety clamp [-8192, 8192] and alpha factor clamp [0, 1]
 *   - Bounded active entries <= N (number of non-null slot IDs on the node)
 */

import { clamp } from "../core/math2d.js";
import { TRANSITION_OFFSET_SAFETY_LIMIT_PX } from "../core/types.js";

const EASE_OUT_BACK_C1 = 1.70158;
const EASE_OUT_BACK_C3 = EASE_OUT_BACK_C1 + 1;
const COMPLETION_EPS_MS = 1e-9;

/**
 * Build a collision-free stable RenderItem key tuple and serialized key string.
 * @param {string} nodeId
 * @param {string | null} slotId
 * @returns {{ key: string, keyTuple: [string, "single"] | [string, "slot", string] }}
 */
export function makeRenderItemKey(nodeId, slotId) {
  /** @type {[string, "single"] | [string, "slot", string]} */
  const keyTuple = slotId !== null && slotId !== undefined ? [nodeId, "slot", slotId] : [nodeId, "single"];
  return {
    key: JSON.stringify(keyTuple),
    keyTuple,
  };
}

/**
 * Evaluate a Phase 4 easing curve E(t) for t in [0, 1].
 * Strictly returns 0 at t <= 0 and 1 at t >= 1.
 * Note: easeOutBack may overshoot (> 1) for interior t; callers clamp alpha separately.
 *
 * @param {import("../core/types.js").EasingName} name
 * @param {number} t
 * @returns {number}
 */
export function evaluateEasing(name, t) {
  if (!Number.isFinite(t) || t <= 0) return 0;
  if (t >= 1) return 1;

  switch (name) {
    case "linear":
      return t;
    case "easeInCubic":
      return t * t * t;
    case "easeOutCubic": {
      const u = 1 - t;
      return 1 - u * u * u;
    }
    case "easeInOutCubic": {
      if (t < 0.5) {
        return 4 * t * t * t;
      }
      const u = 2 - 2 * t;
      return 1 - (u * u * u) / 2;
    }
    case "easeOutBack": {
      const u = t - 1;
      return 1 + EASE_OUT_BACK_C3 * u * u * u + EASE_OUT_BACK_C1 * u * u;
    }
    default:
      return t;
  }
}

/**
 * Normalize a node's render.transition definition into an internal config.
 * @param {import("../core/types.js").SlotTransitionDef | undefined} tr
 * @returns {{
 *   mode: "instant"
 * } | {
 *   mode: "easing",
 *   enter: { durationMs: number, easing: import("../core/types.js").EasingName, fromOffset: [number, number], toOffset: [number, number], fromOpacity: number, toOpacity: number },
 *   exit: { durationMs: number, easing: import("../core/types.js").EasingName, fromOffset: [number, number], toOffset: [number, number], fromOpacity: number, toOpacity: number }
 * }}
 */
export function normalizeTransitionConfig(tr) {
  if (!tr || tr.type === "instant") {
    return { mode: "instant" };
  }

  const enterDef = tr.enter || {};
  const exitDef = tr.exit || {};

  return {
    mode: "easing",
    enter: {
      durationMs: enterDef.durationMs ?? 0,
      easing: enterDef.easing ?? "linear",
      fromOffset: enterDef.fromOffset ? [enterDef.fromOffset[0], enterDef.fromOffset[1]] : [0, 0],
      toOffset: [0, 0],
      fromOpacity: enterDef.fromOpacity ?? 0,
      toOpacity: 1,
    },
    exit: {
      durationMs: exitDef.durationMs ?? 0,
      easing: exitDef.easing ?? "linear",
      fromOffset: [0, 0],
      toOffset: exitDef.toOffset ? [exitDef.toOffset[0], exitDef.toOffset[1]] : [0, 0],
      fromOpacity: 1,
      toOpacity: 0,
    },
  };
}

/**
 * Clamp a single display offset coordinate to the fixed runtime safety domain [-8192, 8192].
 * @param {number} v
 * @returns {number}
 */
function clampSafeOffset(v) {
  if (!Number.isFinite(v)) return 0;
  return clamp(v, -TRANSITION_OFFSET_SAFETY_LIMIT_PX, TRANSITION_OFFSET_SAFETY_LIMIT_PX);
}

/**
 * Clamp a single display opacity factor g to [0, 1].
 * @param {number} v
 * @returns {number}
 */
function clampSafeAlpha(v) {
  if (!Number.isFinite(v)) return 0;
  return clamp(v, 0, 1);
}

/**
 * @typedef {Object} ActiveSlotEntry
 * @property {string} slotId
 * @property {string} assetId
 * @property {"steady" | "entering" | "exiting"} state
 * @property {number} startMs
 * @property {number} durationMs
 * @property {import("../core/types.js").EasingName} easing
 * @property {number} fromOffsetX
 * @property {number} fromOffsetY
 * @property {number} toOffsetX
 * @property {number} toOffsetY
 * @property {number} fromG
 * @property {number} toG
 * @property {number} curOffsetX
 * @property {number} curOffsetY
 * @property {number} curG
 * @property {number} exitSeq
 */

/**
 * @typedef {Object} ResolvedSlotDrawEntry
 * @property {string | null} slotName
 * @property {string} assetId
 * @property {"steady" | "entering" | "exiting"} state
 * @property {number} offsetX
 * @property {number} offsetY
 * @property {number} g
 * @property {number} exitSeq
 */

/**
 * @typedef {Object} NodeSlotState
 * @property {string | null} currentTarget Normalized logical target (null for any null-mapped slot)
 * @property {Map<string, ActiveSlotEntry>} entries Keyed by non-null slotId
 * @property {number} nextExitSeq Monotonic counter for exit start order within this node
 * @property {boolean} initialized
 */

export class SlotResolver {
  /**
   * @param {import("../core/types.js").NodeDef[]} [nodes]
   */
  constructor(nodes = []) {
    /** @type {Map<string, ReturnType<typeof normalizeTransitionConfig>>} */
    this._configs = new Map();
    /** @type {Map<string, NodeSlotState>} */
    this._states = new Map();

    for (const node of nodes) {
      if (node.render && node.render.mode === "slot") {
        this._configs.set(node.id, normalizeTransitionConfig(node.render.transition));
      }
    }
  }

  /**
   * Clear all runtime transition state (e.g., entering/leaving editPoseMode or model reset).
   */
  reset() {
    this._states.clear();
  }

  /**
   * Legacy stateless single-item resolution (kept for compatibility & adjust pose mode).
   *
   * @param {import("../core/types.js").NodeDef} node
   * @param {string | null} slotName
   * @returns {{ visible: boolean, assetId: string | null, slotName: string | null }}
   */
  resolve(node, slotName) {
    if (node.render === null) {
      return { visible: false, assetId: null, slotName: null };
    }

    if (node.render.mode === "single") {
      return { visible: true, assetId: node.render.asset, slotName: null };
    }

    if (node.render.mode === "slot") {
      const effectiveSlot = slotName !== null && slotName !== undefined ? slotName : node.render.defaultSlot;
      const assetId = node.render.slots[effectiveSlot];
      if (assetId === null || assetId === undefined) {
        return { visible: false, assetId: null, slotName: effectiveSlot };
      }
      return { visible: true, assetId, slotName: effectiveSlot };
    }

    return { visible: false, assetId: null, slotName: null };
  }

  /**
   * Stateless settled draw resolution (used in Edit Adjust Mode).
   * Always returns 0 or 1 item at ([0, 0], g = 1) with no transition legs.
   *
   * @param {import("../core/types.js").NodeDef} node
   * @param {string | null} slotName
   * @returns {ResolvedSlotDrawEntry[]}
   */
  resolveStatic(node, slotName) {
    const r = this.resolve(node, slotName);
    if (!r.visible || r.assetId === null) {
      return [];
    }
    return [
      {
        slotName: r.slotName,
        assetId: r.assetId,
        state: "steady",
        offsetX: 0,
        offsetY: 0,
        g: 1,
        exitSeq: 0,
      },
    ];
  }

  /**
   * @param {import("../core/types.js").NodeDef} node
   */
  _getConfig(node) {
    let cfg = this._configs.get(node.id);
    if (!cfg && node.render && node.render.mode === "slot") {
      cfg = normalizeTransitionConfig(node.render.transition);
      this._configs.set(node.id, cfg);
    }
    return cfg || { mode: "instant" };
  }

  /**
   * @param {string} nodeId
   * @returns {NodeSlotState}
   */
  _getOrCreateState(nodeId) {
    let st = this._states.get(nodeId);
    if (!st) {
      st = {
        currentTarget: null,
        entries: new Map(),
        nextExitSeq: 0,
        initialized: false,
      };
      this._states.set(nodeId, st);
    }
    return st;
  }

  /**
   * Initialize or reset a single node to settled state for the given slot (no legs created).
   * Used on initial load, model replacement, and leaving editPoseMode.
   *
   * @param {import("../core/types.js").NodeDef} node
   * @param {string | null} slotName
   * @param {number} clockMs
   * @returns {ResolvedSlotDrawEntry[]}
   */
  settleNode(node, slotName, clockMs) {
    if (node.render === null) return [];
    if (node.render.mode === "single") {
      return [
        {
          slotName: null,
          assetId: node.render.asset,
          state: "steady",
          offsetX: 0,
          offsetY: 0,
          g: 1,
          exitSeq: 0,
        },
      ];
    }

    if (node.render.mode !== "slot") return [];

    const effectiveSlot = slotName !== null && slotName !== undefined ? slotName : node.render.defaultSlot;
    const mappedAsset = Object.prototype.hasOwnProperty.call(node.render.slots, effectiveSlot)
      ? node.render.slots[effectiveSlot]
      : node.render.slots[node.render.defaultSlot];
    const resolvedSlotId =
      Object.prototype.hasOwnProperty.call(node.render.slots, effectiveSlot)
        ? effectiveSlot
        : node.render.defaultSlot;

    const st = this._getOrCreateState(node.id);
    st.entries.clear();
    st.nextExitSeq = 0;
    st.initialized = true;

    if (mappedAsset === null || mappedAsset === undefined) {
      st.currentTarget = null;
      return [];
    }

    st.currentTarget = resolvedSlotId;
    st.entries.set(resolvedSlotId, {
      slotId: resolvedSlotId,
      assetId: mappedAsset,
      state: "steady",
      startMs: clockMs,
      durationMs: 0,
      easing: "linear",
      fromOffsetX: 0,
      fromOffsetY: 0,
      toOffsetX: 0,
      toOffsetY: 0,
      fromG: 1,
      toG: 1,
      curOffsetX: 0,
      curOffsetY: 0,
      curG: 1,
      exitSeq: 0,
    });

    return this._emitEntries(st);
  }

  /**
   * Advance a single node's slot transition state to `clockMs` for the requested slot.
   * When `frozen` is true (document hidden), existing legs and target stay frozen without advancing.
   *
   * @param {import("../core/types.js").NodeDef} node
   * @param {string | null} requestedSlotName
   * @param {number} clockMs
   * @param {boolean} frozen
   * @returns {ResolvedSlotDrawEntry[]}
   */
  stepNode(node, requestedSlotName, clockMs, frozen) {
    if (node.render === null) return [];

    if (node.render.mode === "single") {
      return [
        {
          slotName: null,
          assetId: node.render.asset,
          state: "steady",
          offsetX: 0,
          offsetY: 0,
          g: 1,
          exitSeq: 0,
        },
      ];
    }

    if (node.render.mode !== "slot") return [];

    const config = this._getConfig(node);
    const st = this._getOrCreateState(node.id);

    if (!st.initialized) {
      return this.settleNode(node, requestedSlotName, clockMs);
    }

    if (frozen) {
      return this._emitEntries(st);
    }

    // Instant path: zero legs, max 1 item, existing behavior preserved
    if (config.mode === "instant") {
      const effectiveSlot =
        requestedSlotName !== null && requestedSlotName !== undefined
          ? requestedSlotName
          : node.render.defaultSlot;
      if (!Object.prototype.hasOwnProperty.call(node.render.slots, effectiveSlot)) {
        // Unknown runtime slot: preserve previous valid state
        return this._emitEntries(st);
      }
      const mappedAsset = node.render.slots[effectiveSlot];
      const nextTarget = mappedAsset === null ? null : effectiveSlot;
      if (nextTarget !== st.currentTarget) {
        st.entries.clear();
        st.currentTarget = nextTarget;
        if (nextTarget !== null && mappedAsset !== null) {
          st.entries.set(nextTarget, {
            slotId: nextTarget,
            assetId: mappedAsset,
            state: "steady",
            startMs: clockMs,
            durationMs: 0,
            easing: "linear",
            fromOffsetX: 0,
            fromOffsetY: 0,
            toOffsetX: 0,
            toOffsetY: 0,
            fromG: 1,
            toG: 1,
            curOffsetX: 0,
            curOffsetY: 0,
            curG: 1,
            exitSeq: 0,
          });
        }
      }
      return this._emitEntries(st);
    }

    // Easing path:
    // 1) Sample all existing legs at current logical clockMs and purge expired exits FIRST
    /** @type {string[]} */
    const expiredExitKeys = [];
    for (const [slotId, entry] of st.entries.entries()) {
      if (entry.state === "steady") {
        entry.curOffsetX = 0;
        entry.curOffsetY = 0;
        entry.curG = 1;
        continue;
      }

      const elapsed = clockMs - entry.startMs;
      if (entry.durationMs <= 0 || elapsed >= entry.durationMs - COMPLETION_EPS_MS) {
        if (entry.state === "exiting") {
          expiredExitKeys.push(slotId);
        } else {
          // Entering completed -> settled steady
          entry.state = "steady";
          entry.durationMs = 0;
          entry.curOffsetX = 0;
          entry.curOffsetY = 0;
          entry.curG = 1;
          entry.exitSeq = 0;
        }
      } else {
        const t = clamp(elapsed / entry.durationMs, 0, 1);
        const e = evaluateEasing(entry.easing, t);
        const rawOx = entry.fromOffsetX + (entry.toOffsetX - entry.fromOffsetX) * e;
        const rawOy = entry.fromOffsetY + (entry.toOffsetY - entry.fromOffsetY) * e;
        entry.curOffsetX = clampSafeOffset(rawOx);
        entry.curOffsetY = clampSafeOffset(rawOy);

        const eAlpha = clamp(e, 0, 1);
        const rawG = entry.fromG + (entry.toG - entry.fromG) * eAlpha;
        entry.curG = clampSafeAlpha(rawG);
      }
    }

    for (const key of expiredExitKeys) {
      st.entries.delete(key);
    }

    // 2) Resolve normalized logical target (unknown slot preserves previous target & timers)
    const effectiveSlot =
      requestedSlotName !== null && requestedSlotName !== undefined
        ? requestedSlotName
        : node.render.defaultSlot;

    if (!Object.prototype.hasOwnProperty.call(node.render.slots, effectiveSlot)) {
      return this._emitEntries(st);
    }

    const mappedAsset = node.render.slots[effectiveSlot];
    const nextTarget = mappedAsset === null ? null : effectiveSlot;

    // 3) Apply target change (A -> A and null -> null are strict no-ops)
    if (nextTarget !== st.currentTarget) {
      const prevTarget = st.currentTarget;

      // Move previous logical target to exiting (from its current clamped displayed values)
      if (prevTarget !== null) {
        const prevEntry = st.entries.get(prevTarget);
        if (prevEntry) {
          if (config.exit.durationMs === 0) {
            // 0ms exit is removed from the render list immediately on the same tick
            st.entries.delete(prevTarget);
          } else {
            prevEntry.state = "exiting";
            prevEntry.startMs = clockMs;
            prevEntry.durationMs = config.exit.durationMs;
            prevEntry.easing = config.exit.easing;
            prevEntry.fromOffsetX = prevEntry.curOffsetX;
            prevEntry.fromOffsetY = prevEntry.curOffsetY;
            prevEntry.toOffsetX = config.exit.toOffset[0];
            prevEntry.toOffsetY = config.exit.toOffset[1];
            prevEntry.fromG = prevEntry.curG;
            prevEntry.toG = 0;
            prevEntry.exitSeq = ++st.nextExitSeq;
          }
        }
      }

      // Activate new target (reuse exiting entry if still alive; otherwise create fresh from enter config)
      if (nextTarget !== null && mappedAsset !== null) {
        const existing = st.entries.get(nextTarget);
        if (existing) {
          if (config.enter.durationMs === 0) {
            existing.state = "steady";
            existing.startMs = clockMs;
            existing.durationMs = 0;
            existing.easing = config.enter.easing;
            existing.fromOffsetX = 0;
            existing.fromOffsetY = 0;
            existing.toOffsetX = 0;
            existing.toOffsetY = 0;
            existing.fromG = 1;
            existing.toG = 1;
            existing.curOffsetX = 0;
            existing.curOffsetY = 0;
            existing.curG = 1;
            existing.exitSeq = 0;
          } else {
            existing.state = "entering";
            existing.startMs = clockMs;
            existing.durationMs = config.enter.durationMs;
            existing.easing = config.enter.easing;
            existing.fromOffsetX = existing.curOffsetX;
            existing.fromOffsetY = existing.curOffsetY;
            existing.toOffsetX = 0;
            existing.toOffsetY = 0;
            existing.fromG = existing.curG;
            existing.toG = 1;
            existing.exitSeq = 0;
          }
        } else if (config.enter.durationMs === 0) {
          st.entries.set(nextTarget, {
            slotId: nextTarget,
            assetId: mappedAsset,
            state: "steady",
            startMs: clockMs,
            durationMs: 0,
            easing: config.enter.easing,
            fromOffsetX: 0,
            fromOffsetY: 0,
            toOffsetX: 0,
            toOffsetY: 0,
            fromG: 1,
            toG: 1,
            curOffsetX: 0,
            curOffsetY: 0,
            curG: 1,
            exitSeq: 0,
          });
        } else {
          const startOx = clampSafeOffset(config.enter.fromOffset[0]);
          const startOy = clampSafeOffset(config.enter.fromOffset[1]);
          const startG = clampSafeAlpha(config.enter.fromOpacity);
          st.entries.set(nextTarget, {
            slotId: nextTarget,
            assetId: mappedAsset,
            state: "entering",
            startMs: clockMs,
            durationMs: config.enter.durationMs,
            easing: config.enter.easing,
            fromOffsetX: startOx,
            fromOffsetY: startOy,
            toOffsetX: 0,
            toOffsetY: 0,
            fromG: startG,
            toG: 1,
            curOffsetX: startOx,
            curOffsetY: startOy,
            curG: startG,
            exitSeq: 0,
          });
        }
      }

      st.currentTarget = nextTarget;
    }

    return this._emitEntries(st);
  }

  /**
   * Emit ordered draw entries for a node: exiting entries oldest-first, then current enter/steady last.
   * @param {NodeSlotState} st
   * @returns {ResolvedSlotDrawEntry[]}
   */
  _emitEntries(st) {
    if (st.entries.size === 0) return [];
    /** @type {ActiveSlotEntry[]} */
    const exiting = [];
    /** @type {ActiveSlotEntry | null} */
    let active = null;

    for (const entry of st.entries.values()) {
      if (entry.state === "exiting") {
        exiting.push(entry);
      } else {
        active = entry;
      }
    }

    if (exiting.length > 1) {
      exiting.sort((a, b) => a.exitSeq - b.exitSeq);
    }

    /** @type {ResolvedSlotDrawEntry[]} */
    const out = [];
    for (const e of exiting) {
      out.push({
        slotName: e.slotId,
        assetId: e.assetId,
        state: e.state,
        offsetX: e.curOffsetX,
        offsetY: e.curOffsetY,
        g: e.curG,
        exitSeq: e.exitSeq,
      });
    }
    if (active) {
      out.push({
        slotName: active.slotId,
        assetId: active.assetId,
        state: active.state,
        offsetX: active.curOffsetX,
        offsetY: active.curOffsetY,
        g: active.curG,
        exitSeq: 0,
      });
    }
    return out;
  }

  /**
   * Read-only diagnostic snapshot of a node's slot transition state (for QA inspection).
   * @param {string} nodeId
   */
  getNodeStateSnapshot(nodeId) {
    const st = this._states.get(nodeId);
    if (!st) return null;
    const entries = {};
    for (const [slotId, e] of st.entries.entries()) {
      entries[slotId] = {
        slotId: e.slotId,
        assetId: e.assetId,
        state: e.state,
        startMs: e.startMs,
        durationMs: e.durationMs,
        easing: e.easing,
        offset: [e.curOffsetX, e.curOffsetY],
        g: e.curG,
        exitSeq: e.exitSeq,
      };
    }
    return {
      currentTarget: st.currentTarget,
      entryCount: st.entries.size,
      entries,
    };
  }
}
