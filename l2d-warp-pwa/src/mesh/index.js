import { createGrid } from "./grid.js";
import { createAnatomy } from "./anatomy.js";
import { createMaskPolicy } from "./mask.js";

/** @typedef {{x: number, y: number}} Point2D */
/** @typedef {{minX: number, minY: number, maxX: number, maxY: number, hasAlpha: boolean}} ForegroundBounds */
/** @typedef {keyof typeof DEFAULT_PINS} PinKey */
/** @typedef {Record<PinKey, Point2D>} Pins */
/** @typedef {{center: Point2D, radiusX: number, radiusY: number}} FeatureRegion */
/** @typedef {{leftEye: FeatureRegion, rightEye: FeatureRegion, mouth: FeatureRegion, headRadiusX: number, headRadiusY: number, swayRadius: number}} Regions */
/** @typedef {{version: "1.0.0", source: "auto"|"fallback_template"|"manual_adjusted", confidence: number, imageWidth: number, imageHeight: number, bounds: ForegroundBounds, pins: Pins, regions: Regions}} ControlPointsData */
/** @typedef {{head: Float32Array, neckGrad: Float32Array, leftEye: Float32Array, rightEye: Float32Array, mouth: Float32Array, chest: Float32Array, swayLeft: Float32Array, swayRight: Float32Array, swayBottom: Float32Array, anchorLock: Float32Array}} WeightChannels */
/** @typedef {{x: number, y: number, radiusY: number}} FeaturePivot */
/** @typedef {{neck: Point2D, chest: Point2D, leftEye: FeaturePivot, rightEye: FeaturePivot, mouth: FeaturePivot}} Pivots */
/** @typedef {{version: "1.0.0", imageWidth: number, imageHeight: number, cols: number, rows: number, vertexCount: number, triangleCount: number, basePositions: Float32Array, uvs: Float32Array, indices: Uint32Array, pivots: Pivots, weights: WeightChannels}} RiggedMeshData */

const DEFAULT_PINS = {
  headTop: { x: 0.50, y: 0.12 }, leftEye: { x: 0.42, y: 0.30 },
  rightEye: { x: 0.58, y: 0.30 }, mouth: { x: 0.50, y: 0.39 },
  chin: { x: 0.50, y: 0.45 }, neck: { x: 0.50, y: 0.50 },
  leftShoulder: { x: 0.31, y: 0.56 }, rightShoulder: { x: 0.69, y: 0.56 },
  chest: { x: 0.50, y: 0.64 }, swayLeft: { x: 0.28, y: 0.44 },
  swayRight: { x: 0.72, y: 0.44 },
};
const PIN_NAMES = /** @type {PinKey[]} */ (Object.keys(DEFAULT_PINS));
const MAX_EXACT_FLOAT32_INTEGER = 2 ** 24;

/** @param {number|undefined} value @returns {number} */
function dimension(value) {
  return Number.isFinite(value)
    ? Math.max(1, Math.min(MAX_EXACT_FLOAT32_INTEGER, Math.floor(value))) : 1;
}

/** @param {number|undefined} value @param {number} fallback @returns {number} */
function unit(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

/** @param {number|undefined} value @param {number} fallback @returns {number} */
function extent(value, fallback) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0.008, value)) : fallback;
}

/** @param {Partial<ForegroundBounds>} [raw] @returns {ForegroundBounds} */
function safeBounds(raw) {
  const hasAlpha = raw?.hasAlpha === true;
  const minX = unit(raw?.minX, 0), minY = unit(raw?.minY, 0);
  const maxX = unit(raw?.maxX, 1), maxY = unit(raw?.maxY, 1);
  return minX < maxX && minY < maxY
    ? { minX, minY, maxX, maxY, hasAlpha }
    : { minX: 0, minY: 0, maxX: 1, maxY: 1, hasAlpha };
}

/** @param {Partial<Pins>} [raw] @returns {Pins} */
function safePins(raw) {
  const pins = /** @type {Pins} */ ({});
  for (const key of PIN_NAMES) {
    const p = raw?.[key], fallback = DEFAULT_PINS[key];
    pins[key] = { x: unit(p?.x, fallback.x), y: unit(p?.y, fallback.y) };
  }
  return pins;
}

/** @param {Pins} pins @param {Partial<Regions>} [raw] @returns {Regions} */
function safeRegions(pins, raw) {
  /** @param {"leftEye"|"rightEye"|"mouth"} key @param {number} rx @param {number} ry @returns {FeatureRegion} */
  const feature = (key, rx, ry) => ({
    // Contract A keeps center and pin coincident. Defensive inputs use the pin
    // as authority so the weight center and engine pivot cannot drift apart.
    center: pins[key],
    radiusX: extent(raw?.[key]?.radiusX, rx),
    radiusY: extent(raw?.[key]?.radiusY, ry),
  });
  return {
    leftEye: feature("leftEye", 0.052, 0.036),
    rightEye: feature("rightEye", 0.052, 0.036),
    mouth: feature("mouth", 0.045, 0.022),
    headRadiusX: extent(raw?.headRadiusX, 0.19),
    headRadiusY: extent(raw?.headRadiusY, 0.18),
    swayRadius: extent(raw?.swayRadius, 0.18),
  };
}

/** @param {number} size @returns {WeightChannels} */
function allocateWeights(size) {
  return {
    head: new Float32Array(size), neckGrad: new Float32Array(size),
    leftEye: new Float32Array(size), rightEye: new Float32Array(size),
    mouth: new Float32Array(size), chest: new Float32Array(size),
    swayLeft: new Float32Array(size), swayRight: new Float32Array(size),
    swayBottom: new Float32Array(size), anchorLock: new Float32Array(size),
  };
}

/**
 * Convert Contract A pins to a rectangular grid and Contract B weights.
 * No IO, no input mutation, no dependency on the rendering engine.
 * @param {ControlPointsData} controlPoints
 * @param {{cols?: number, rows?: number, alphaMask?: Uint8Array|null}} [options]
 * @returns {RiggedMeshData}
 */
export function generateRiggedMesh(controlPoints, options = {}) {
  const imageWidth = dimension(controlPoints?.imageWidth);
  const imageHeight = dimension(controlPoints?.imageHeight);
  const bounds = safeBounds(controlPoints?.bounds);
  const pins = safePins(controlPoints?.pins);
  const regions = safeRegions(pins, controlPoints?.regions);
  let grid = createGrid(imageWidth, imageHeight, options?.cols, options?.rows,
    [regions.leftEye, regions.rightEye, regions.mouth]);
  const { cols, rows, vertexCount } = grid;
  const weights = allocateWeights(vertexCount);
  const policy = createMaskPolicy(bounds.hasAlpha, options?.alphaMask, imageWidth, imageHeight, cols, rows);

  if (policy.empty) {
    grid = createGrid(imageWidth, imageHeight, cols, rows);
    weights.anchorLock.fill(1);
  } else {
    const anatomy = createAnatomy(pins, regions, bounds);
    const { anchorLock, swayLeft, swayRight, swayBottom } = weights;
    for (let row = 0, i = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++, i++) {
        const x = grid.uvs[2 * i], y = grid.uvs[2 * i + 1];
        anatomy(x, y, i, weights);
        anchorLock[i] = policy.anchorAt(x, y);
        if (swayLeft[i] || swayRight[i] || swayBottom[i]) {
          const support = policy.swayAt(x, y);
          swayLeft[i] *= support;
          swayRight[i] *= support;
          swayBottom[i] *= support;
        }
      }
    }
  }

  /** @param {Point2D} p @returns {Point2D} */
  const pixel = (p) => ({ x: p.x * imageWidth, y: p.y * imageHeight });
  /** @param {FeatureRegion} region @returns {FeaturePivot} */
  const pivot = (region) => ({
    ...pixel(region.center),
    radiusY: Math.max(1, region.radiusY * imageHeight),
  });
  const pivots = {
    neck: pixel(pins.neck), chest: pixel(pins.chest),
    leftEye: pivot(regions.leftEye), rightEye: pivot(regions.rightEye), mouth: pivot(regions.mouth),
  };

  return { version: "1.0.0", imageWidth, imageHeight, ...grid, pivots, weights };
}
