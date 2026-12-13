/**
 * @fileoverview Generic autonomous parameter controllers (Phase 2).
 * Part-agnostic: drives float parameters defined in model.controllers via:
 * - sineWave: phase-continuous periodic wave
 * - randomPulse: deterministic (seedable 32-bit LCG) smoothstep pulse with post-pulse wait
 *
 * Ownership & conflict rules:
 * - Each controller starts enabled (Auto ON) on model load.
 * - While ON, only the controller drives the target parameter; manual writes are ignored.
 * - Switching ON -> OFF preserves the last valid auto output (unless an atomic manual value overrides it).
 * - Switching OFF -> ON resumes sineWave from saved phase and restarts randomPulse from base + fresh wait.
 * - Redundant ON->ON or OFF->OFF calls do not reinitialize state.
 * - Hidden tab time is never integrated; on visibility resume, sineWave keeps phase while randomPulse
 *   discards any active pulse, returns immediately to base, and draws one fresh wait preserving RNG state.
 */

import { clamp } from "../core/math2d.js";
import { MAX_FRAME_DT } from "../core/types.js";

const LCG_MULTIPLIER = 1664525;
const LCG_INCREMENT = 1013904223;
const UINT32_MOD = 4294967296;
const MAX_RECORDED_PULSE_STARTS = 1024;

/**
 * Smoothstep s(z) = clamp(z, 0, 1)^2 * (3 - 2 * clamp(z, 0, 1)).
 * @param {number} z
 * @returns {number}
 */
function smoothstep(z) {
  const c = clamp(z, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * @typedef {Object} SineWaveState
 * @property {"sineWave"} type
 * @property {string} param
 * @property {import("../core/types.js").SineWaveControllerDef} def
 * @property {number} phaseDeg
 * @property {boolean} enabled
 * @property {number} phaseTime
 * @property {number} lastValue
 */

/**
 * @typedef {Object} RandomPulseState
 * @property {"randomPulse"} type
 * @property {string} param
 * @property {import("../core/types.js").RandomPulseControllerDef} def
 * @property {number} base
 * @property {number} peak
 * @property {boolean} enabled
 * @property {number} localTime
 * @property {"waiting" | "pulsing"} phase
 * @property {number} rngState
 * @property {number} rngDrawCount
 * @property {number} nextPulseStart
 * @property {number | null} currentPulseStart
 * @property {number | null} currentPulseEnd
 * @property {number} pulseCount
 * @property {number[]} pulseStarts
 * @property {number} lastValue
 */

/**
 * @typedef {SineWaveState | RandomPulseState} ControllerState
 */

export class AutoControllers {
  /**
   * @param {import("../core/types.js").ControllerDef[]} controllerDefs
   * @param {import("./parameterStore.js").ParameterStore} parameterStore
   */
  constructor(controllerDefs, parameterStore) {
    /** @type {import("./parameterStore.js").ParameterStore} */
    this._store = parameterStore;
    /** @type {Map<string, ControllerState>} */
    this._byParam = new Map();
    /** @type {ControllerState[]} */
    this._list = [];
    this._isHidden = false;

    for (const def of controllerDefs) {
      const paramDef = parameterStore.getDefinition(def.param);
      if (!paramDef || paramDef.type !== "float") continue;

      if (def.type === "sineWave") {
        const phaseDeg = def.phaseDeg !== undefined ? def.phaseDeg : -90;
        /** @type {SineWaveState} */
        const state = {
          type: "sineWave",
          param: def.param,
          def,
          phaseDeg,
          enabled: true,
          phaseTime: 0,
          lastValue: 0,
        };
        state.lastValue = this._evaluateSine(state);
        this._store.set(state.param, state.lastValue);
        this._byParam.set(state.param, state);
        this._list.push(state);
      } else if (def.type === "randomPulse") {
        const base = def.base !== undefined ? def.base : paramDef.default;
        const peak = def.peak !== undefined ? def.peak : paramDef.max;
        const initialRng =
          def.seed !== undefined
            ? def.seed >>> 0
            : Math.floor(Math.random() * UINT32_MOD) >>> 0;

        /** @type {RandomPulseState} */
        const state = {
          type: "randomPulse",
          param: def.param,
          def,
          base,
          peak,
          enabled: true,
          localTime: 0,
          phase: "waiting",
          rngState: initialRng,
          rngDrawCount: 0,
          nextPulseStart: 0,
          currentPulseStart: null,
          currentPulseEnd: null,
          pulseCount: 0,
          pulseStarts: [],
          lastValue: base,
        };
        // Initial wait before first pulse
        state.nextPulseStart = this._drawWait(state);
        this._store.set(state.param, state.lastValue);
        this._byParam.set(state.param, state);
        this._list.push(state);
      }
    }
  }

  /**
   * @param {RandomPulseState} state
   * @returns {number}
   */
  _drawWait(state) {
    state.rngState = (Math.imul(LCG_MULTIPLIER, state.rngState) + LCG_INCREMENT) >>> 0;
    state.rngDrawCount++;
    const r = state.rngState / UINT32_MOD;
    return state.def.minIntervalSec + (state.def.maxIntervalSec - state.def.minIntervalSec) * r;
  }

  /**
   * @param {SineWaveState} state
   * @returns {number}
   */
  _evaluateSine(state) {
    const period = state.def.periodSec;
    const wrappedT = ((state.phaseTime % period) + period) % period;
    const angle = (2 * Math.PI * wrappedT) / period + (state.phaseDeg * Math.PI) / 180;
    const raw = state.def.min + (state.def.max - state.def.min) * (1 + Math.sin(angle)) * 0.5;
    return clamp(raw, state.def.min, state.def.max);
  }

  /**
   * @param {RandomPulseState} state
   * @returns {number}
   */
  _evaluatePulse(state) {
    if (state.phase !== "pulsing" || state.currentPulseStart === null) {
      return state.base;
    }
    const duration = state.def.durationSec;
    const elapsed = state.localTime - state.currentPulseStart;
    if (elapsed < 0 || elapsed >= duration) {
      return state.base;
    }

    const attack = duration * 0.25;
    const hold = duration * 0.125;
    const release = duration * 0.625;
    const span = state.peak - state.base;

    if (elapsed < attack) {
      return state.base + span * smoothstep(elapsed / attack);
    }
    if (elapsed < attack + hold) {
      return state.peak;
    }
    return state.base + span * (1 - smoothstep((elapsed - attack - hold) / release));
  }

  /**
   * Advance a single randomPulse state to `state.localTime`, processing all deadline crossings
   * without quantizing deadlines to render frames.
   * @param {RandomPulseState} state
   */
  _advancePulseDeadlines(state) {
    while (true) {
      if (state.phase === "waiting") {
        if (state.localTime >= state.nextPulseStart) {
          state.phase = "pulsing";
          state.currentPulseStart = state.nextPulseStart;
          state.currentPulseEnd = state.currentPulseStart + state.def.durationSec;
          state.pulseCount++;
          state.pulseStarts.push(state.currentPulseStart);
          if (state.pulseStarts.length > MAX_RECORDED_PULSE_STARTS) {
            state.pulseStarts.shift();
          }
        } else {
          break;
        }
      } else {
        if (state.currentPulseEnd !== null && state.localTime >= state.currentPulseEnd) {
          const prevEnd = state.currentPulseEnd;
          const wait = this._drawWait(state);
          state.phase = "waiting";
          state.currentPulseStart = null;
          state.currentPulseEnd = null;
          state.nextPulseStart = prevEnd + wait;
        } else {
          break;
        }
      }
    }
  }

  /**
   * @param {string} paramId
   * @returns {boolean}
   */
  hasController(paramId) {
    return this._byParam.has(paramId);
  }

  /**
   * @param {string} paramId
   * @returns {boolean}
   */
  isEnabled(paramId) {
    const state = this._byParam.get(paramId);
    return state ? state.enabled : false;
  }

  /**
   * Toggle Auto ON/OFF for a controlled parameter.
   * Optionally accepts `manualValue` when switching OFF (atomic OFF + manual write).
   * Redundant ON->ON or OFF->OFF calls preserve internal state without reinitialization.
   *
   * @param {string} paramId
   * @param {boolean} enabled
   * @param {{ manualValue?: unknown }} [options]
   * @returns {boolean}
   */
  setEnabled(paramId, enabled, options) {
    const state = this._byParam.get(paramId);
    if (!state) return false;

    const nextEnabled = Boolean(enabled);
    const hasManualOverride = options !== undefined && options.manualValue !== undefined;

    if (state.enabled === nextEnabled) {
      // Idempotent toggle: do not reinitialize state.
      // If already OFF and an explicit manualValue was supplied, apply it.
      if (!nextEnabled && hasManualOverride) {
        this._store.set(paramId, options.manualValue);
      }
      return true;
    }

    if (!nextEnabled) {
      // ON -> OFF: inherit last valid auto output unless atomic manualValue overrides it
      state.enabled = false;
      if (hasManualOverride) {
        this._store.set(paramId, options.manualValue);
      } else {
        this._store.set(paramId, state.lastValue);
      }
      return true;
    }

    // OFF -> ON
    state.enabled = true;
    if (state.type === "sineWave") {
      // Resume sineWave from preserved phase
      state.lastValue = this._evaluateSine(state);
      this._store.set(paramId, state.lastValue);
    } else if (state.type === "randomPulse") {
      // Restart randomPulse from base + fresh wait (preserving RNG state)
      state.phase = "waiting";
      state.currentPulseStart = null;
      state.currentPulseEnd = null;
      state.nextPulseStart = state.localTime + this._drawWait(state);
      state.lastValue = state.base;
      this._store.set(paramId, state.lastValue);
    }
    return true;
  }

  /**
   * Advance all enabled controllers by `clamp(dtSec, 0, 0.05)` on visible frames only.
   * Writes current auto values directly to ParameterStore.
   *
   * @param {number} dtSec
   * @returns {string[]} List of parameter IDs updated by active controllers
   */
  update(dtSec) {
    /** @type {string[]} */
    const updatedParams = [];
    if (this._isHidden) {
      return updatedParams;
    }

    const safeDt = typeof dtSec === "number" && Number.isFinite(dtSec) && dtSec > 0 ? dtSec : 0;
    const advance = clamp(safeDt, 0, MAX_FRAME_DT);

    for (const state of this._list) {
      if (!state.enabled) continue;

      if (state.type === "sineWave") {
        state.phaseTime += advance;
        state.lastValue = this._evaluateSine(state);
        this._store.set(state.param, state.lastValue);
        updatedParams.push(state.param);
      } else if (state.type === "randomPulse") {
        state.localTime += advance;
        this._advancePulseDeadlines(state);
        state.lastValue = this._evaluatePulse(state);
        this._store.set(state.param, state.lastValue);
        updatedParams.push(state.param);
      }
    }

    return updatedParams;
  }

  /**
   * Handle document visibility changes.
   * Hidden time is never added; on resume:
   * - sineWave preserves phase
   * - enabled randomPulse discards any active pulse, returns immediately to base,
   *   and draws one fresh wait while preserving RNG state
   *
   * @param {boolean} hidden
   * @returns {string[]} Parameter IDs whose values changed immediately on resume
   */
  setVisibilityHidden(hidden) {
    const nextHidden = Boolean(hidden);
    /** @type {string[]} */
    const updatedParams = [];

    if (this._isHidden && !nextHidden) {
      for (const state of this._list) {
        if (!state.enabled) continue;
        if (state.type === "randomPulse") {
          state.phase = "waiting";
          state.currentPulseStart = null;
          state.currentPulseEnd = null;
          state.nextPulseStart = state.localTime + this._drawWait(state);
          state.lastValue = state.base;
          this._store.set(state.param, state.lastValue);
          updatedParams.push(state.param);
        } else if (state.type === "sineWave") {
          state.lastValue = this._evaluateSine(state);
          this._store.set(state.param, state.lastValue);
          updatedParams.push(state.param);
        }
      }
    }

    this._isHidden = nextHidden;
    return updatedParams;
  }

  /**
   * Return read-only diagnostic snapshot of all controllers (for UI & QA harnesses).
   * @returns {Record<string, Object>}
   */
  getSnapshot() {
    /** @type {Record<string, Object>} */
    const out = {};
    for (const state of this._list) {
      if (state.type === "sineWave") {
        const period = state.def.periodSec;
        out[state.param] = {
          type: state.type,
          param: state.param,
          enabled: state.enabled,
          phaseTime: state.phaseTime,
          wrappedPhaseTime: ((state.phaseTime % period) + period) % period,
          lastValue: state.lastValue,
        };
      } else {
        out[state.param] = {
          type: state.type,
          param: state.param,
          enabled: state.enabled,
          localTime: state.localTime,
          phase: state.phase,
          rngState: state.rngState,
          rngDrawCount: state.rngDrawCount,
          nextPulseStart: state.nextPulseStart,
          currentPulseStart: state.currentPulseStart,
          currentPulseEnd: state.currentPulseEnd,
          pulseCount: state.pulseCount,
          pulseStarts: [...state.pulseStarts],
          lastValue: state.lastValue,
        };
      }
    }
    return out;
  }
}
