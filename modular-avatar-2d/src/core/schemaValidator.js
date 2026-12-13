/**
 * @fileoverview Strict startup validator for model.json (Schema v1.0.0, Phase 2).
 * Rejects malformed models with exact JSON paths and reasons so no partial model is rendered.
 */

import {
  SUPPORTED_SCHEMA_VERSION,
  ALLOWED_NUMERIC_PROPERTIES,
  ALLOWED_MESH_PROPERTIES,
  ALLOWED_BINDING_PROPERTIES,
  ALLOWED_PHYSICS_PROPERTIES,
  ALLOWED_MESH_PHYSICS_PROPERTIES,
  ALLOWED_CONTROLLER_TYPES,
  ALLOWED_EASING_NAMES,
  MAX_MESH_GRID_DIVISIONS,
  MIN_CONTROLLER_TIME_SEC,
  UINT32_MAX,
  MAX_TRANSITION_DURATION_MS,
  MAX_TRANSITION_OFFSET_PX,
} from "./types.js";

export class ModelValidationError extends Error {
  /**
   * @param {import("./types.js").ValidationIssue[]} issues
   */
  constructor(issues) {
    const summary = issues.map((i) => `${i.path}: ${i.message}`).join("\n");
    super(`Model validation failed (${issues.length} issue${issues.length === 1 ? "" : "s"}):\n${summary}`);
    this.name = "ModelValidationError";
    /** @type {import("./types.js").ValidationIssue[]} */
    this.issues = issues;
  }
}

/** @param {unknown} v */
function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** @param {unknown} v */
function isFiniteNumber(v) {
  return typeof v === "number" && Number.isFinite(v);
}

/** @param {unknown} v */
function isNonEmptyString(v) {
  return typeof v === "string" && v.length > 0;
}

/**
 * Deep-clone a JSON-compatible value preserving exact numbers, arrays, and key order.
 * @template T
 * @param {T} value
 * @returns {T}
 */
export function deepCloneJson(value) {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return /** @type {T} */ (value.map((item) => deepCloneJson(item)));
  }
  /** @type {Record<string, unknown>} */
  const copy = {};
  for (const [k, v] of Object.entries(value)) {
    copy[k] = deepCloneJson(v);
  }
  return /** @type {T} */ (copy);
}

/**
 * Strictly parse a numeric text input (rejects empty strings, "-", "+", ".", "NaN", "Infinity", etc.).
 * Shared by editor inputs so uncommitted/malformed strings never silently coerce.
 * @param {string} raw
 * @returns {{ ok: true, value: number } | { ok: false, message: string }}
 */
export function parseStrictNumberInput(raw) {
  if (typeof raw !== "string") {
    return { ok: false, message: "must be a numeric string" };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: "value is required" };
  }
  // Standard finite decimal / scientific notation only (rejects "-", ".", "NaN", "Infinity", "0x10", etc.)
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    return { ok: false, message: `invalid number '${raw}'` };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return { ok: false, message: `value must be a finite number (got '${raw}')` };
  }
  return { ok: true, value: Object.is(num, -0) ? 0 : num };
}

/**
 * Validate a single node position coordinate (shared between loader and editor).
 * @param {unknown} value
 * @returns {string | null} Error message or null if valid
 */
export function validateNodePositionComponent(value) {
  if (!isFiniteNumber(value)) {
    return "must be a finite number";
  }
  return null;
}

/**
 * Validate a single normalized node pivot coordinate in [0, 1] (shared between loader and editor).
 * @param {unknown} value
 * @returns {string | null} Error message or null if valid
 */
export function validateNodePivotComponent(value) {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    return "must be a finite number in [0, 1]";
  }
  return null;
}

/**
 * Validate a node zIndex (must be a finite integer; negative integers allowed).
 * Shared between loader and editor.
 * @param {unknown} value
 * @returns {string | null} Error message or null if valid
 */
export function validateNodeZIndex(value) {
  if (!isFiniteNumber(value) || !Number.isInteger(value)) {
    return "must be a finite integer";
  }
  return null;
}

/**
 * Validate a single spring physics parameter value (shared between loader and editor).
 * @param {"stiffness" | "damping" | "mass" | "inputScale" | "maxOutput"} key
 * @param {unknown} value
 * @returns {string | null} Error message or null if valid
 */
export function validateSpringParam(key, value) {
  if (key === "stiffness") {
    return !isFiniteNumber(value) || value < 0 ? "must be a finite number >= 0" : null;
  }
  if (key === "damping") {
    return !isFiniteNumber(value) || value < 0 ? "must be a finite number >= 0" : null;
  }
  if (key === "mass") {
    return !isFiniteNumber(value) || value <= 0 ? "must be a finite number > 0" : null;
  }
  if (key === "inputScale") {
    return !isFiniteNumber(value) ? "must be a finite number" : null;
  }
  if (key === "maxOutput") {
    return !isFiniteNumber(value) || value < 0 ? "must be a finite number >= 0" : null;
  }
  return `unknown physics parameter '${String(key)}'`;
}

const ALLOWED_TRANSITION_TOP_KEYS = new Set(["type", "enter", "exit"]);
const ALLOWED_TRANSITION_LEG_KEYS = new Set([
  "durationMs",
  "easing",
  "fromOffset",
  "toOffset",
  "fromOpacity",
  "toOpacity",
]);

/**
 * Validate an enter or exit leg of a slot transition definition.
 * @param {unknown} leg
 * @param {"enter" | "exit"} kind
 * @param {string} legBase
 * @param {(path: string, message: string) => void} addIssue
 */
function validateTransitionLeg(leg, kind, legBase, addIssue) {
  if (!isPlainObject(leg)) {
    addIssue(legBase, "must be an object");
    return;
  }

  for (const key of Object.keys(leg)) {
    if (!ALLOWED_TRANSITION_LEG_KEYS.has(key)) {
      addIssue(`${legBase}.${key}`, `unknown ${kind} transition key '${key}'`);
    }
  }

  if (Object.prototype.hasOwnProperty.call(leg, "durationMs")) {
    const d = leg.durationMs;
    if (!isFiniteNumber(d) || !Number.isInteger(d) || d < 0 || d > MAX_TRANSITION_DURATION_MS) {
      addIssue(
        `${legBase}.durationMs`,
        `must be an integer in [0, ${MAX_TRANSITION_DURATION_MS}] (got '${String(d)}')`
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(leg, "easing")) {
    const e = leg.easing;
    if (typeof e !== "string" || !ALLOWED_EASING_NAMES.includes(e)) {
      addIssue(
        `${legBase}.easing`,
        `unsupported easing '${String(e)}' (expected one of: ${ALLOWED_EASING_NAMES.join(", ")})`
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(leg, "fromOffset")) {
    const off = leg.fromOffset;
    if (
      !Array.isArray(off) ||
      off.length !== 2 ||
      !isFiniteNumber(off[0]) ||
      !isFiniteNumber(off[1]) ||
      Math.abs(off[0]) > MAX_TRANSITION_OFFSET_PX ||
      Math.abs(off[1]) > MAX_TRANSITION_OFFSET_PX
    ) {
      addIssue(
        `${legBase}.fromOffset`,
        `must be [x, y] of finite numbers with |x|, |y| <= ${MAX_TRANSITION_OFFSET_PX}`
      );
    } else if (kind === "exit" && (off[0] !== 0 || off[1] !== 0)) {
      addIssue(
        `${legBase}.fromOffset`,
        "exit.fromOffset must be omitted or [0, 0] (exit always starts from current displayed offset)"
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(leg, "toOffset")) {
    const off = leg.toOffset;
    if (
      !Array.isArray(off) ||
      off.length !== 2 ||
      !isFiniteNumber(off[0]) ||
      !isFiniteNumber(off[1]) ||
      Math.abs(off[0]) > MAX_TRANSITION_OFFSET_PX ||
      Math.abs(off[1]) > MAX_TRANSITION_OFFSET_PX
    ) {
      addIssue(
        `${legBase}.toOffset`,
        `must be [x, y] of finite numbers with |x|, |y| <= ${MAX_TRANSITION_OFFSET_PX}`
      );
    } else if (kind === "enter" && (off[0] !== 0 || off[1] !== 0)) {
      addIssue(
        `${legBase}.toOffset`,
        "enter.toOffset must be omitted or [0, 0] (settled pose must match normal TRS)"
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(leg, "fromOpacity")) {
    const op = leg.fromOpacity;
    if (!isFiniteNumber(op) || op < 0 || op > 1) {
      addIssue(`${legBase}.fromOpacity`, "must be a finite number in [0, 1]");
    } else if (kind === "exit" && op !== 1) {
      addIssue(
        `${legBase}.fromOpacity`,
        "exit.fromOpacity must be omitted or 1 (exit always starts from current displayed alpha factor)"
      );
    }
  }

  if (Object.prototype.hasOwnProperty.call(leg, "toOpacity")) {
    const op = leg.toOpacity;
    if (!isFiniteNumber(op) || op < 0 || op > 1) {
      addIssue(`${legBase}.toOpacity`, "must be a finite number in [0, 1]");
    } else if (kind === "enter" && op !== 1) {
      addIssue(
        `${legBase}.toOpacity`,
        "enter.toOpacity must be omitted or 1 (settled pose must restore normal opacity)"
      );
    } else if (kind === "exit" && op !== 0) {
      addIssue(
        `${legBase}.toOpacity`,
        "exit.toOpacity must be omitted or 0 (exiting item must reach 0 before disposal)"
      );
    }
  }
}

/**
 * Validate render.transition contract on a render.mode === 'slot' node.
 * Accepts:
 * - {"type": "instant"} (no enter/exit legs)
 * - {"type": "easing", "enter"?: ..., "exit"?: ...} (at least one leg required)
 * - {"enter"?: ..., "exit"?: ...} (v1.4 shorthand equivalent to type: "easing", at least one leg required)
 *
 * @param {unknown} tr
 * @param {string} basePath
 * @param {(path: string, message: string) => void} addIssue
 */
function validateSlotTransition(tr, basePath, addIssue) {
  if (!isPlainObject(tr)) {
    addIssue(basePath, "must be an object");
    return;
  }

  const keys = Object.keys(tr);
  if (keys.length === 0) {
    addIssue(basePath, "must not be an empty object");
    return;
  }

  for (const key of keys) {
    if (!ALLOWED_TRANSITION_TOP_KEYS.has(key)) {
      addIssue(`${basePath}.${key}`, `unknown transition key '${key}'`);
    }
  }

  const hasType = Object.prototype.hasOwnProperty.call(tr, "type");
  const hasEnter = Object.prototype.hasOwnProperty.call(tr, "enter");
  const hasExit = Object.prototype.hasOwnProperty.call(tr, "exit");

  if (hasType) {
    if (tr.type === "instant") {
      if (hasEnter) {
        addIssue(`${basePath}.enter`, "'enter' cannot be specified when transition.type is 'instant'");
      }
      if (hasExit) {
        addIssue(`${basePath}.exit`, "'exit' cannot be specified when transition.type is 'instant'");
      }
    } else if (tr.type === "easing") {
      if (!hasEnter && !hasExit) {
        addIssue(basePath, "transition.type 'easing' requires at least one of 'enter' or 'exit'");
      }
      if (hasEnter) validateTransitionLeg(tr.enter, "enter", `${basePath}.enter`, addIssue);
      if (hasExit) validateTransitionLeg(tr.exit, "exit", `${basePath}.exit`, addIssue);
    } else {
      addIssue(
        `${basePath}.type`,
        `unsupported transition.type '${String(tr.type)}' (expected 'instant' or 'easing')`
      );
    }
  } else {
    // v1.4 shorthand without explicit type -> equivalent to type: "easing"
    if (!hasEnter && !hasExit) {
      addIssue(basePath, "transition without 'type' must define at least one of 'enter' or 'exit'");
    }
    if (hasEnter) validateTransitionLeg(tr.enter, "enter", `${basePath}.enter`, addIssue);
    if (hasExit) validateTransitionLeg(tr.exit, "exit", `${basePath}.exit`, addIssue);
  }
}

/**
 * Validate relative asset path: must not start with "/", contain backslash, or contain a URI scheme.
 * @param {string} p
 * @returns {string | null} Error message or null if valid
 */
function validateRelativeAssetPath(p) {
  if (!isNonEmptyString(p)) {
    return "must be a non-empty string";
  }
  if (p.startsWith("/")) {
    return "must be a relative path (leading '/' is prohibited)";
  }
  if (p.includes("\\")) {
    return "must use forward slashes '/' (backslashes are prohibited)";
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)) {
    return "must be a relative path (URI schemes are prohibited)";
  }
  if (p.startsWith("//")) {
    return "must be a relative path (protocol-relative URLs are prohibited)";
  }
  return null;
}

/**
 * Validate model.json structure and cross-references.
 * Throws ModelValidationError with detailed JSON paths if any check fails.
 *
 * @param {unknown} data
 * @param {string} [modelUrl] Optional URL of model.json to check same-origin resolution
 * @returns {import("./types.js").ModelData}
 */
export function validateModelSchema(data, modelUrl) {
  /** @type {import("./types.js").ValidationIssue[]} */
  const issues = [];
  const addIssue = (path, message) => issues.push({ path, message });

  if (!isPlainObject(data)) {
    addIssue("$", "root JSON value must be an object");
    throw new ModelValidationError(issues);
  }

  // 1. schemaVersion
  if (data.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    addIssue(
      "$.schemaVersion",
      `unsupported schemaVersion '${String(data.schemaVersion)}' (expected '${SUPPORTED_SCHEMA_VERSION}')`
    );
  }

  // 2. meta (optional)
  if (data.meta !== undefined) {
    if (!isPlainObject(data.meta)) {
      addIssue("$.meta", "must be an object when provided");
    } else {
      if (data.meta.name !== undefined && typeof data.meta.name !== "string") {
        addIssue("$.meta.name", "must be a string");
      }
      if (data.meta.designUnit !== undefined && data.meta.designUnit !== "px") {
        addIssue("$.meta.designUnit", "must be 'px'");
      }
    }
  }

  // 3. viewports
  if (!isPlainObject(data.viewports)) {
    addIssue("$.viewports", "must be an object");
  } else {
    const vp = data.viewports;
    if (!isPlainObject(vp.presets) || Object.keys(vp.presets).length === 0) {
      addIssue("$.viewports.presets", "must be a non-empty object");
    } else {
      for (const [presetKey, presetVal] of Object.entries(vp.presets)) {
        const base = `$.viewports.presets.${presetKey}`;
        if (!isPlainObject(presetVal)) {
          addIssue(base, "must be an object");
          continue;
        }
        if (
          !Array.isArray(presetVal.center) ||
          presetVal.center.length !== 2 ||
          !isFiniteNumber(presetVal.center[0]) ||
          !isFiniteNumber(presetVal.center[1])
        ) {
          addIssue(`${base}.center`, "must be a 2-element array of finite numbers [cx, cy]");
        }
        if (!isFiniteNumber(presetVal.viewHeight) || presetVal.viewHeight <= 0) {
          addIssue(`${base}.viewHeight`, "must be a finite number > 0");
        }
      }
      if (!isNonEmptyString(vp.default) || !(vp.default in vp.presets)) {
        addIssue("$.viewports.default", `must reference a defined preset (got '${String(vp.default)}')`);
      }
    }
  }

  // 4. parameters
  /** @type {Map<string, import("./types.js").ParameterDef>} */
  const paramMap = new Map();
  if (!Array.isArray(data.parameters)) {
    addIssue("$.parameters", "must be an array");
  } else {
    data.parameters.forEach((param, idx) => {
      const base = `$.parameters[${idx}]`;
      if (!isPlainObject(param)) {
        addIssue(base, "must be an object");
        return;
      }
      if (!isNonEmptyString(param.id)) {
        addIssue(`${base}.id`, "must be a non-empty string");
        return;
      }
      if (paramMap.has(param.id)) {
        addIssue(`${base}.id`, `duplicate parameter id '${param.id}'`);
        return;
      }
      if (param.type === "float") {
        const minOk = isFiniteNumber(param.min);
        const maxOk = isFiniteNumber(param.max);
        const defOk = isFiniteNumber(param.default);
        if (!minOk) addIssue(`${base}.min`, "must be a finite number");
        if (!maxOk) addIssue(`${base}.max`, "must be a finite number");
        if (!defOk) addIssue(`${base}.default`, "must be a finite number");
        if (minOk && maxOk && param.min > param.max) {
          addIssue(`${base}.min`, `min (${param.min}) must be <= max (${param.max})`);
        }
        if (minOk && maxOk && defOk && (param.default < param.min || param.default > param.max)) {
          addIssue(`${base}.default`, `default (${param.default}) must be within [${param.min}, ${param.max}]`);
        }
      } else if (param.type === "enum") {
        if (!Array.isArray(param.values) || param.values.length === 0) {
          addIssue(`${base}.values`, "must be a non-empty array of strings");
        } else {
          const seenVals = new Set();
          param.values.forEach((v, vIdx) => {
            if (!isNonEmptyString(v)) {
              addIssue(`${base}.values[${vIdx}]`, "must be a non-empty string");
            } else if (seenVals.has(v)) {
              addIssue(`${base}.values[${vIdx}]`, `duplicate enum value '${v}'`);
            } else {
              seenVals.add(v);
            }
          });
          if (!isNonEmptyString(param.default) || !seenVals.has(param.default)) {
            addIssue(`${base}.default`, `default '${String(param.default)}' must be one of values`);
          }
        }
      } else {
        addIssue(`${base}.type`, `unsupported parameter type '${String(param.type)}' (expected 'float' or 'enum')`);
      }
      paramMap.set(param.id, /** @type {import("./types.js").ParameterDef} */ (param));
    });
  }

  // 5. assets
  /** @type {Set<string>} */
  const assetIds = new Set();
  if (!isPlainObject(data.assets)) {
    addIssue("$.assets", "must be an object");
  } else {
    let baseOrigin = null;
    if (modelUrl) {
      try {
        baseOrigin = new URL(modelUrl).origin;
      } catch {
        // Ignore if non-URL identifier passed in unit test
      }
    }
    for (const [assetId, assetDef] of Object.entries(data.assets)) {
      const base = `$.assets.${assetId}`;
      if (!isNonEmptyString(assetId)) {
        addIssue("$.assets", "asset key must be a non-empty string");
        continue;
      }
      if (!isPlainObject(assetDef)) {
        addIssue(base, "must be an object");
        continue;
      }
      const pathErr = validateRelativeAssetPath(assetDef.path);
      if (pathErr) {
        addIssue(`${base}.path`, pathErr);
      } else if (modelUrl && baseOrigin) {
        try {
          const resolved = new URL(assetDef.path, modelUrl);
          if (resolved.origin !== baseOrigin) {
            addIssue(`${base}.path`, `must resolve to same origin as model.json (got '${resolved.origin}')`);
          }
        } catch {
          addIssue(`${base}.path`, `failed to resolve relative to model URL '${modelUrl}'`);
        }
      }
      assetIds.add(assetId);
    }
  }

  // 6. nodes
  /** @type {Map<string, { node: import("./types.js").NodeDef, index: number }>} */
  const nodeMap = new Map();
  if (!Array.isArray(data.nodes) || data.nodes.length === 0) {
    addIssue("$.nodes", "must be a non-empty array");
  } else {
    data.nodes.forEach((node, idx) => {
      const base = `$.nodes[${idx}]`;
      if (!isPlainObject(node)) {
        addIssue(base, "must be an object");
        return;
      }
      if (!isNonEmptyString(node.id)) {
        addIssue(`${base}.id`, "must be a non-empty string");
        return;
      }
      if (nodeMap.has(node.id)) {
        addIssue(`${base}.id`, `duplicate node id '${node.id}'`);
        return;
      }
      if (node.parent !== null && !isNonEmptyString(node.parent)) {
        addIssue(`${base}.parent`, "must be null or a non-empty string");
      }
      const zErr = validateNodeZIndex(node.zIndex);
      if (zErr) {
        addIssue(`${base}.zIndex`, zErr);
      }

      // transform
      if (!isPlainObject(node.transform)) {
        addIssue(`${base}.transform`, "must be an object");
      } else {
        const t = node.transform;
        if (
          !Array.isArray(t.position) ||
          t.position.length !== 2 ||
          !isFiniteNumber(t.position[0]) ||
          !isFiniteNumber(t.position[1])
        ) {
          addIssue(`${base}.transform.position`, "must be [x, y] of finite numbers");
        }
        if (!isFiniteNumber(t.rotation)) {
          addIssue(`${base}.transform.rotation`, "must be a finite number");
        }
        if (
          !Array.isArray(t.scale) ||
          t.scale.length !== 2 ||
          !isFiniteNumber(t.scale[0]) ||
          !isFiniteNumber(t.scale[1]) ||
          t.scale[0] <= 0 ||
          t.scale[1] <= 0
        ) {
          addIssue(`${base}.transform.scale`, "must be [sx, sy] of finite numbers > 0");
        }
        if (!isFiniteNumber(t.opacity) || t.opacity < 0 || t.opacity > 1) {
          addIssue(`${base}.transform.opacity`, "must be a finite number in [0, 1]");
        }
      }

      // pivot
      if (
        !Array.isArray(node.pivot) ||
        node.pivot.length !== 2 ||
        validateNodePivotComponent(node.pivot[0]) !== null ||
        validateNodePivotComponent(node.pivot[1]) !== null
      ) {
        addIssue(`${base}.pivot`, "must be [u, v] of finite numbers in [0, 1]");
      }

      // render
      if (node.render !== null) {
        if (!isPlainObject(node.render)) {
          addIssue(`${base}.render`, "must be null or an object");
        } else if (node.render.mode === "single") {
          if (!isNonEmptyString(node.render.asset) || !assetIds.has(node.render.asset)) {
            addIssue(`${base}.render.asset`, `unknown asset reference '${String(node.render.asset)}'`);
          }
          if (Object.prototype.hasOwnProperty.call(node.render, "transition")) {
            addIssue(`${base}.render.transition`, "transition is only supported for render.mode === 'slot'");
          }
        } else if (node.render.mode === "slot") {
          if (!isPlainObject(node.render.slots) || Object.keys(node.render.slots).length === 0) {
            addIssue(`${base}.render.slots`, "must be a non-empty object");
          } else {
            for (const [slotKey, slotAsset] of Object.entries(node.render.slots)) {
              if (slotAsset !== null) {
                if (!isNonEmptyString(slotAsset) || !assetIds.has(slotAsset)) {
                  addIssue(
                    `${base}.render.slots.${slotKey}`,
                    `unknown asset reference '${String(slotAsset)}'`
                  );
                }
              }
            }
            if (!isNonEmptyString(node.render.defaultSlot) || !(node.render.defaultSlot in node.render.slots)) {
              addIssue(
                `${base}.render.defaultSlot`,
                `defaultSlot '${String(node.render.defaultSlot)}' does not exist in slots`
              );
            }
          }
          if (Object.prototype.hasOwnProperty.call(node.render, "transition")) {
            validateSlotTransition(node.render.transition, `${base}.render.transition`, addIssue);
          }
        } else {
          addIssue(
            `${base}.render.mode`,
            `unsupported render mode '${String(node.render.mode)}' (expected 'single' or 'slot')`
          );
        }
      }

      // mesh (optional)
      if (node.mesh !== undefined) {
        if (node.render === null) {
          addIssue(`${base}.mesh`, "virtual node (render: null) cannot define 'mesh'");
        } else if (!isPlainObject(node.mesh)) {
          addIssue(`${base}.mesh`, "must be an object when provided");
        } else {
          const m = node.mesh;
          if (!Number.isInteger(m.cols) || m.cols < 1 || m.cols > MAX_MESH_GRID_DIVISIONS) {
            addIssue(
              `${base}.mesh.cols`,
              `must be an integer in [1, ${MAX_MESH_GRID_DIVISIONS}] (got '${String(m.cols)}')`
            );
          }
          if (!Number.isInteger(m.rows) || m.rows < 1 || m.rows > MAX_MESH_GRID_DIVISIONS) {
            addIssue(
              `${base}.mesh.rows`,
              `must be an integer in [1, ${MAX_MESH_GRID_DIVISIONS}] (got '${String(m.rows)}')`
            );
          }
          if (m.bounds !== undefined) {
            if (!Array.isArray(m.bounds) || m.bounds.length !== 4) {
              addIssue(`${base}.mesh.bounds`, "must be a 4-element array [x, y, w, h]");
            } else {
              const [bx, by, bw, bh] = m.bounds;
              const allFinite =
                isFiniteNumber(bx) &&
                isFiniteNumber(by) &&
                isFiniteNumber(bw) &&
                isFiniteNumber(bh);
              if (!allFinite) {
                addIssue(`${base}.mesh.bounds`, "all [x, y, w, h] values must be finite numbers");
              } else {
                if (bx < 0 || by < 0) {
                  addIssue(`${base}.mesh.bounds`, `bounds origin (${bx}, ${by}) must have x >= 0 and y >= 0`);
                }
                if (bw < 1 || bh < 1) {
                  addIssue(`${base}.mesh.bounds`, `bounds size (${bw}x${bh}) must have w >= 1 and h >= 1`);
                }
              }
            }
          }
        }
      }

      nodeMap.set(node.id, { node: /** @type {import("./types.js").NodeDef} */ (node), index: idx });
    });

    // Parent references, root existence, self-parent, and cycle detection
    let rootCount = 0;
    for (const [nodeId, entry] of nodeMap.entries()) {
      const parentId = entry.node.parent;
      const base = `$.nodes[${entry.index}].parent`;
      if (parentId === null) {
        rootCount++;
      } else if (parentId === nodeId) {
        addIssue(base, `node '${nodeId}' cannot be its own parent`);
      } else if (!nodeMap.has(parentId)) {
        addIssue(base, `unknown parent node '${parentId}'`);
      }
    }
    if (rootCount === 0 && nodeMap.size > 0) {
      addIssue("$.nodes", "model must have at least one root node with parent === null");
    }

    // Cycle check via 3-color DFS (0=unvisited, 1=visiting, 2=visited)
    /** @type {Map<string, number>} */
    const state = new Map();
    for (const [startId] of nodeMap.entries()) {
      if (state.get(startId) === 2) continue;
      /** @type {string[]} */
      const chain = [];
      let cur = startId;
      while (cur !== null && nodeMap.has(cur)) {
        const s = state.get(cur) || 0;
        if (s === 2) break;
        if (s === 1) {
          const cycleStart = chain.indexOf(cur);
          const cyclePath = [...chain.slice(cycleStart), cur].join(" -> ");
          const entry = nodeMap.get(cur);
          addIssue(`$.nodes[${entry.index}].parent`, `parent cycle detected: ${cyclePath}`);
          break;
        }
        state.set(cur, 1);
        chain.push(cur);
        cur = nodeMap.get(cur).node.parent;
      }
      for (const id of chain) {
        state.set(id, 2);
      }
    }
  }

  // 7. bindings
  /** @type {Map<string, number>} */
  const setBindingTargets = new Map();
  if (!Array.isArray(data.bindings)) {
    addIssue("$.bindings", "must be an array");
  } else {
    data.bindings.forEach((binding, idx) => {
      const base = `$.bindings[${idx}]`;
      if (!isPlainObject(binding)) {
        addIssue(base, "must be an object");
        return;
      }
      const paramDef = isNonEmptyString(binding.param) ? paramMap.get(binding.param) : undefined;
      if (!paramDef) {
        addIssue(`${base}.param`, `unknown parameter '${String(binding.param)}'`);
      }
      const targetEntry = isNonEmptyString(binding.target) ? nodeMap.get(binding.target) : undefined;
      if (!targetEntry) {
        addIssue(`${base}.target`, `unknown target node '${String(binding.target)}'`);
      }
      if (!ALLOWED_BINDING_PROPERTIES.includes(binding.property)) {
        addIssue(
          `${base}.property`,
          `unsupported property '${String(binding.property)}'`
        );
      }
      if (
        ALLOWED_MESH_PROPERTIES.includes(binding.property) &&
        targetEntry &&
        (targetEntry.node.render === null || !isPlainObject(targetEntry.node.mesh))
      ) {
        addIssue(
          `${base}.target`,
          `target node '${binding.target}' has no mesh definition for property '${binding.property}'`
        );
      }
      if (binding.mode !== "set" && binding.mode !== "add" && binding.mode !== "multiply") {
        addIssue(`${base}.mode`, `invalid mode '${String(binding.mode)}' (expected 'set', 'add', or 'multiply')`);
      }

      // Check mapping kind exclusivity
      const hasMap = binding.map !== undefined;
      const hasCases = binding.cases !== undefined;
      const hasDirectMap = binding.directMap !== undefined;
      const mappingCount = (hasMap ? 1 : 0) + (hasCases ? 1 : 0) + (hasDirectMap ? 1 : 0);
      if (mappingCount !== 1) {
        addIssue(base, "binding must define exactly one of 'map', 'cases', or 'directMap'");
      }

      // Duplicate 'set' check (applies to both numeric properties and slot)
      if (binding.mode === "set" && targetEntry && ALLOWED_BINDING_PROPERTIES.includes(binding.property)) {
        const key = `${binding.target}::${binding.property}`;
        if (setBindingTargets.has(key)) {
          addIssue(
            base,
            `duplicate 'set' binding for target '${binding.target}' property '${binding.property}' (already set at $.bindings[${setBindingTargets.get(key)}])`
          );
        } else {
          setBindingTargets.set(key, idx);
        }
      }

      if (binding.property === "slot") {
        if (binding.mode !== "set") {
          addIssue(`${base}.mode`, "property 'slot' only allows mode 'set'");
        }
        const slotsObj =
          targetEntry && targetEntry.node.render && targetEntry.node.render.mode === "slot"
            ? targetEntry.node.render.slots
            : null;
        if (targetEntry && !slotsObj) {
          addIssue(`${base}.target`, `target node '${binding.target}' does not have render.mode === 'slot'`);
        }

        if (paramDef && paramDef.type === "float") {
          if (!hasCases) {
            addIssue(base, "float-to-slot binding must use 'cases'");
          } else if (!Array.isArray(binding.cases) || binding.cases.length === 0) {
            addIssue(`${base}.cases`, "must be a non-empty array");
          } else {
            let prevMax = -Infinity;
            binding.cases.forEach((c, cIdx) => {
              const cBase = `${base}.cases[${cIdx}]`;
              if (!isPlainObject(c)) {
                addIssue(cBase, "must be an object");
                return;
              }
              if (!isFiniteNumber(c.max)) {
                addIssue(`${cBase}.max`, "must be a finite number");
              } else {
                if (cIdx === 0 && isFiniteNumber(paramDef.min) && c.max < paramDef.min) {
                  addIssue(`${cBase}.max`, `first case max (${c.max}) must be >= parameter min (${paramDef.min})`);
                }
                if (c.max <= prevMax) {
                  addIssue(`${cBase}.max`, `case max (${c.max}) must be strictly greater than previous max (${prevMax})`);
                }
                prevMax = c.max;
              }
              if (!isNonEmptyString(c.value)) {
                addIssue(`${cBase}.value`, "must be a non-empty string");
              } else if (slotsObj && !(c.value in slotsObj)) {
                addIssue(`${cBase}.value`, `slot '${c.value}' does not exist on node '${binding.target}'`);
              }
            });
            const lastCase = binding.cases[binding.cases.length - 1];
            if (isPlainObject(lastCase) && isFiniteNumber(lastCase.max) && isFiniteNumber(paramDef.max)) {
              if (lastCase.max !== paramDef.max) {
                addIssue(
                  `${base}.cases[${binding.cases.length - 1}].max`,
                  `final case max (${lastCase.max}) must equal parameter '${paramDef.id}' max (${paramDef.max})`
                );
              }
            }
          }
        } else if (paramDef && paramDef.type === "enum") {
          if (binding.directMap !== true) {
            addIssue(`${base}.directMap`, "enum-to-slot binding must set directMap: true");
          } else if (slotsObj && Array.isArray(paramDef.values)) {
            for (const enumVal of paramDef.values) {
              if (!(enumVal in slotsObj)) {
                addIssue(
                  `${base}.directMap`,
                  `enum value '${enumVal}' of parameter '${paramDef.id}' has no matching slot on node '${binding.target}'`
                );
              }
            }
          }
        }
      } else if (ALLOWED_NUMERIC_PROPERTIES.includes(binding.property)) {
        if (paramDef && paramDef.type !== "float") {
          addIssue(`${base}.param`, `numeric property '${binding.property}' requires a 'float' parameter`);
        }
        if (!hasMap) {
          addIssue(base, `numeric property '${binding.property}' requires 'map'`);
        } else if (!isPlainObject(binding.map)) {
          addIssue(`${base}.map`, "must be an object");
        } else {
          const m = binding.map;
          const inMinOk = isFiniteNumber(m.inMin);
          const inMaxOk = isFiniteNumber(m.inMax);
          if (!inMinOk) addIssue(`${base}.map.inMin`, "must be a finite number");
          if (!inMaxOk) addIssue(`${base}.map.inMax`, "must be a finite number");
          if (inMinOk && inMaxOk && !(m.inMin < m.inMax)) {
            addIssue(`${base}.map`, `inMin (${m.inMin}) must be strictly less than inMax (${m.inMax})`);
          }
          if (!isFiniteNumber(m.outMin)) addIssue(`${base}.map.outMin`, "must be a finite number");
          if (!isFiniteNumber(m.outMax)) addIssue(`${base}.map.outMax`, "must be a finite number");
        }
      }
    });
  }

  // 8. physics
  /** @type {Set<string>} */
  const physicsIds = new Set();
  if (!Array.isArray(data.physics)) {
    addIssue("$.physics", "must be an array");
  } else {
    data.physics.forEach((phys, idx) => {
      const base = `$.physics[${idx}]`;
      if (!isPlainObject(phys)) {
        addIssue(base, "must be an object");
        return;
      }
      if (!isNonEmptyString(phys.id)) {
        addIssue(`${base}.id`, "must be a non-empty string");
      } else if (physicsIds.has(phys.id)) {
        addIssue(`${base}.id`, `duplicate physics id '${phys.id}'`);
      } else {
        physicsIds.add(phys.id);
      }
      const targetEntry = isNonEmptyString(phys.target) ? nodeMap.get(phys.target) : undefined;
      if (!targetEntry) {
        addIssue(`${base}.target`, `unknown target node '${String(phys.target)}'`);
      }
      if (!ALLOWED_PHYSICS_PROPERTIES.includes(phys.property)) {
        addIssue(`${base}.property`, `unsupported physics property '${String(phys.property)}'`);
      }
      if (
        ALLOWED_MESH_PHYSICS_PROPERTIES.includes(phys.property) &&
        targetEntry &&
        (targetEntry.node.render === null || !isPlainObject(targetEntry.node.mesh))
      ) {
        addIssue(
          `${base}.target`,
          `target node '${phys.target}' has no mesh definition for physics property '${phys.property}'`
        );
      }
      if (phys.source !== "parentVelocity") {
        addIssue(`${base}.source`, `unsupported physics source '${String(phys.source)}' (expected 'parentVelocity')`);
      }
      if (!isPlainObject(phys.params)) {
        addIssue(`${base}.params`, "must be an object");
      } else {
        const p = phys.params;
        for (const paramKey of /** @type {const} */ (["stiffness", "damping", "mass", "inputScale", "maxOutput"])) {
          const pErr = validateSpringParam(paramKey, p[paramKey]);
          if (pErr) {
            addIssue(`${base}.params.${paramKey}`, pErr);
          }
        }
      }
    });
  }

  // 9. controllers (Phase 2: sineWave & randomPulse; max 1 controller per float parameter)
  /** @type {Map<string, number>} */
  const controllerParamIndex = new Map();
  if (!Array.isArray(data.controllers)) {
    addIssue("$.controllers", "must be an array");
  } else {
    data.controllers.forEach((ctrl, idx) => {
      const base = `$.controllers[${idx}]`;
      if (!isPlainObject(ctrl)) {
        addIssue(base, "must be an object");
        return;
      }

      if (!ALLOWED_CONTROLLER_TYPES.includes(ctrl.type)) {
        addIssue(
          `${base}.type`,
          `unsupported controller type '${String(ctrl.type)}' (expected 'sineWave' or 'randomPulse')`
        );
      }

      const paramDef = isNonEmptyString(ctrl.param) ? paramMap.get(ctrl.param) : undefined;
      if (!paramDef) {
        addIssue(`${base}.param`, `unknown parameter '${String(ctrl.param)}'`);
      } else if (paramDef.type !== "float") {
        addIssue(
          `${base}.param`,
          `controller target parameter '${ctrl.param}' must have type 'float' (got '${paramDef.type}')`
        );
      } else if (controllerParamIndex.has(ctrl.param)) {
        addIssue(
          `${base}.param`,
          `duplicate controller for parameter '${ctrl.param}' (already defined at $.controllers[${controllerParamIndex.get(ctrl.param)}])`
        );
      } else {
        controllerParamIndex.set(ctrl.param, idx);
      }

      const floatParamRangeOk =
        paramDef !== undefined &&
        paramDef.type === "float" &&
        isFiniteNumber(paramDef.min) &&
        isFiniteNumber(paramDef.max) &&
        paramDef.min <= paramDef.max;

      if (ctrl.type === "sineWave") {
        if (!isFiniteNumber(ctrl.periodSec) || ctrl.periodSec < MIN_CONTROLLER_TIME_SEC) {
          addIssue(
            `${base}.periodSec`,
            `must be a finite number >= ${MIN_CONTROLLER_TIME_SEC} (1/120s)`
          );
        }
        const minOk = isFiniteNumber(ctrl.min);
        const maxOk = isFiniteNumber(ctrl.max);
        if (!minOk) addIssue(`${base}.min`, "must be a finite number");
        if (!maxOk) addIssue(`${base}.max`, "must be a finite number");
        if (minOk && maxOk && ctrl.min > ctrl.max) {
          addIssue(`${base}.min`, `min (${ctrl.min}) must be <= max (${ctrl.max})`);
        }
        if (floatParamRangeOk) {
          if (minOk && (ctrl.min < paramDef.min || ctrl.min > paramDef.max)) {
            addIssue(
              `${base}.min`,
              `min (${ctrl.min}) must be within parameter '${paramDef.id}' range [${paramDef.min}, ${paramDef.max}]`
            );
          }
          if (maxOk && (ctrl.max < paramDef.min || ctrl.max > paramDef.max)) {
            addIssue(
              `${base}.max`,
              `max (${ctrl.max}) must be within parameter '${paramDef.id}' range [${paramDef.min}, ${paramDef.max}]`
            );
          }
        }
        if (ctrl.phaseDeg !== undefined && !isFiniteNumber(ctrl.phaseDeg)) {
          addIssue(`${base}.phaseDeg`, "must be a finite number when provided");
        }
      } else if (ctrl.type === "randomPulse") {
        const minIntOk = isFiniteNumber(ctrl.minIntervalSec) && ctrl.minIntervalSec >= MIN_CONTROLLER_TIME_SEC;
        const maxIntOk = isFiniteNumber(ctrl.maxIntervalSec) && ctrl.maxIntervalSec >= MIN_CONTROLLER_TIME_SEC;
        if (!minIntOk) {
          addIssue(
            `${base}.minIntervalSec`,
            `must be a finite number >= ${MIN_CONTROLLER_TIME_SEC} (1/120s)`
          );
        }
        if (!maxIntOk) {
          addIssue(
            `${base}.maxIntervalSec`,
            `must be a finite number >= ${MIN_CONTROLLER_TIME_SEC} (1/120s)`
          );
        }
        if (minIntOk && maxIntOk && ctrl.minIntervalSec > ctrl.maxIntervalSec) {
          addIssue(
            `${base}.minIntervalSec`,
            `minIntervalSec (${ctrl.minIntervalSec}) must be <= maxIntervalSec (${ctrl.maxIntervalSec})`
          );
        }
        if (!isFiniteNumber(ctrl.durationSec) || ctrl.durationSec < MIN_CONTROLLER_TIME_SEC) {
          addIssue(
            `${base}.durationSec`,
            `must be a finite number >= ${MIN_CONTROLLER_TIME_SEC} (1/120s)`
          );
        }
        if (ctrl.seed !== undefined) {
          if (!Number.isInteger(ctrl.seed) || ctrl.seed < 0 || ctrl.seed > UINT32_MAX) {
            addIssue(
              `${base}.seed`,
              `must be an integer in [0, ${UINT32_MAX}] (uint32, got '${String(ctrl.seed)}')`
            );
          }
        }

        const baseProvided = ctrl.base !== undefined;
        const peakProvided = ctrl.peak !== undefined;
        const baseOk = !baseProvided || isFiniteNumber(ctrl.base);
        const peakOk = !peakProvided || isFiniteNumber(ctrl.peak);
        if (!baseOk) addIssue(`${base}.base`, "must be a finite number when provided");
        if (!peakOk) addIssue(`${base}.peak`, "must be a finite number when provided");

        if (floatParamRangeOk) {
          const effBase = baseProvided ? ctrl.base : paramDef.default;
          const effPeak = peakProvided ? ctrl.peak : paramDef.max;
          if (baseProvided && baseOk && (ctrl.base < paramDef.min || ctrl.base > paramDef.max)) {
            addIssue(
              `${base}.base`,
              `base (${ctrl.base}) must be within parameter '${paramDef.id}' range [${paramDef.min}, ${paramDef.max}]`
            );
          }
          if (peakProvided && peakOk && (ctrl.peak < paramDef.min || ctrl.peak > paramDef.max)) {
            addIssue(
              `${base}.peak`,
              `peak (${ctrl.peak}) must be within parameter '${paramDef.id}' range [${paramDef.min}, ${paramDef.max}]`
            );
          }
          if (baseOk && peakOk && isFiniteNumber(effBase) && isFiniteNumber(effPeak) && effBase > effPeak) {
            addIssue(
              baseProvided ? `${base}.base` : `${base}.peak`,
              `effective base (${effBase}) must be <= effective peak (${effPeak})`
            );
          }
        }
      }
    });
  }

  if (issues.length > 0) {
    throw new ModelValidationError(issues);
  }

  return /** @type {import("./types.js").ModelData} */ (data);
}

/**
 * Post-load validation: ensure all non-null slot assets on a given slot node have identical dimensions.
 * @param {import("./types.js").ModelData} model
 * @param {Map<string, import("./types.js").LoadedAsset>} assetMap
 */
export function validateLoadedSlotDimensions(model, assetMap) {
  /** @type {import("./types.js").ValidationIssue[]} */
  const issues = [];
  model.nodes.forEach((node, idx) => {
    if (!node.render || node.render.mode !== "slot") return;
    /** @type {{ width: number, height: number, slotKey: string, assetId: string } | null} */
    let ref = null;
    for (const [slotKey, assetId] of Object.entries(node.render.slots)) {
      if (assetId === null) continue;
      const loaded = assetMap.get(assetId);
      if (!loaded || loaded.width <= 0 || loaded.height <= 0) {
        issues.push({
          path: `$.nodes[${idx}].render.slots.${slotKey}`,
          message: `asset '${assetId}' has invalid image dimensions`,
        });
        continue;
      }
      if (!ref) {
        ref = { width: loaded.width, height: loaded.height, slotKey, assetId };
      } else if (loaded.width !== ref.width || loaded.height !== ref.height) {
        issues.push({
          path: `$.nodes[${idx}].render.slots.${slotKey}`,
          message: `node '${node.id}' dimension mismatch for slot '${slotKey}' (asset '${assetId}': ${loaded.width}x${loaded.height}) vs slot '${ref.slotKey}' (asset '${ref.assetId}': ${ref.width}x${ref.height})`,
        });
      }
    }
  });
  if (issues.length > 0) {
    throw new ModelValidationError(issues);
  }
}

/**
 * Post-load validation: ensure mesh.bounds fit within loaded image dimensions [0..W, 0..H].
 * Never silently clamps out-of-range bounds.
 * @param {import("./types.js").ModelData} model
 * @param {Map<string, import("./types.js").LoadedAsset>} assetMap
 */
export function validateLoadedMeshBounds(model, assetMap) {
  /** @type {import("./types.js").ValidationIssue[]} */
  const issues = [];

  model.nodes.forEach((node, idx) => {
    if (!node.mesh) return;
    /** @type {import("./types.js").LoadedAsset | undefined} */
    let loaded;
    if (node.render && node.render.mode === "single") {
      loaded = assetMap.get(node.render.asset);
    } else if (node.render && node.render.mode === "slot") {
      for (const assetId of Object.values(node.render.slots)) {
        if (assetId !== null) {
          loaded = assetMap.get(assetId);
          if (loaded) break;
        }
      }
    }

    if (!loaded || loaded.width <= 0 || loaded.height <= 0) {
      issues.push({
        path: `$.nodes[${idx}].mesh`,
        message: `node '${node.id}' defines mesh but has no loaded image with valid dimensions`,
      });
      return;
    }

    if (node.mesh.bounds !== undefined) {
      const [bx, by, bw, bh] = node.mesh.bounds;
      if (bx + bw > loaded.width || by + bh > loaded.height) {
        issues.push({
          path: `$.nodes[${idx}].mesh.bounds`,
          message: `bounds [${bx}, ${by}, ${bw}, ${bh}] exceeds image dimensions ${loaded.width}x${loaded.height} (x+w=${bx + bw}, y+h=${by + bh})`,
        });
      }
    }
  });

  if (issues.length > 0) {
    throw new ModelValidationError(issues);
  }
}
