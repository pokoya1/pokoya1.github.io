/** @typedef {{ x: number, y: number }} Point2D */
/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number, hasAlpha: boolean }} ForegroundBounds */
/** @typedef {keyof typeof TEMPLATE} PinKey */
/** @typedef {Record<PinKey, Point2D>} Pins */
/** @typedef {{ center: Point2D, radiusX: number, radiusY: number }} Ellipse */
/** @typedef {{ leftEye: Ellipse, rightEye: Ellipse, mouth: Ellipse, headRadiusX: number, headRadiusY: number, swayRadius: number }} Regions */
/**
 * @typedef {object} ControlPointsData
 * @property {'1.0.0'} version
 * @property {'auto' | 'fallback_template' | 'manual_adjusted'} source
 * @property {number} confidence
 * @property {number} imageWidth
 * @property {number} imageHeight
 * @property {ForegroundBounds} bounds
 * @property {Pins} pins
 * @property {Regions} regions
 */

// 契約Aの mock-control-points.json と同じ画像座標。左右は画面基準。
const TEMPLATE = {
  headTop:       { x: 0.50, y: 0.12 },
  leftEye:       { x: 0.42, y: 0.30 },
  rightEye:      { x: 0.58, y: 0.30 },
  mouth:         { x: 0.50, y: 0.39 },
  chin:          { x: 0.50, y: 0.45 },
  neck:          { x: 0.50, y: 0.50 },
  leftShoulder:  { x: 0.31, y: 0.56 },
  rightShoulder: { x: 0.69, y: 0.56 },
  chest:         { x: 0.50, y: 0.64 },
  swayLeft:      { x: 0.28, y: 0.44 },
  swayRight:     { x: 0.72, y: 0.44 },
};
const PIN_KEYS = /** @type {PinKey[]} */ (Object.keys(TEMPLATE));

/** @param {number} value @param {number} [previous] @returns {number} */
function coordinate(value, previous = 0) {
  if (typeof value !== 'number' || Number.isNaN(value)) return previous;
  return Math.max(0, Math.min(1, value));
}

/** @param {ForegroundBounds} [bounds] @returns {ForegroundBounds} */
function normalizeBounds(bounds) {
  const hasAlpha = bounds?.hasAlpha === true;
  if (bounds && [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite)) {
    const minX = coordinate(bounds.minX), minY = coordinate(bounds.minY);
    const maxX = coordinate(bounds.maxX), maxY = coordinate(bounds.maxY);
    // 丸めで左右の区別がつかない矩形も空扱い。1画素の前景は保持する。
    if (maxX - minX > 16 * Number.EPSILON && maxY - minY > 16 * Number.EPSILON) {
      return { minX, minY, maxX, maxY, hasAlpha };
    }
  }
  return { minX: 0, minY: 0, maxX: 1, maxY: 1, hasAlpha };
}

/** @param {number} value @param {number} upper @returns {number} */
function radius(value, upper) {
  return Number.isFinite(value) ? Math.max(0.008, Math.min(upper, value)) : 0.008;
}

/**
 * 横は眼間隔、縦は頭頂〜顎、揺れは左右の揺れ中心間の幅を基準にする。
 * 画像幅比と画像高比を混ぜず、各軸でモックに対する倍率を求める。
 * @param {Pins} pins
 * @returns {Regions}
 */
export function recalculateDerivedRegions(pins) {
  const sx = Math.abs(pins.rightEye.x - pins.leftEye.x) / (TEMPLATE.rightEye.x - TEMPLATE.leftEye.x);
  const sy = Math.abs(pins.chin.y - pins.headTop.y) / (TEMPLATE.chin.y - TEMPLATE.headTop.y);
  const sway = Math.abs(pins.swayRight.x - pins.swayLeft.x) / (TEMPLATE.swayRight.x - TEMPLATE.swayLeft.x);

  /** @param {Point2D} center @param {number} rx @param {number} ry @returns {Ellipse} */
  function ellipse(center, rx, ry) {
    return {
      center: { x: coordinate(center.x), y: coordinate(center.y) },
      radiusX: radius(rx * sx, 0.25),
      radiusY: radius(ry * sy, 0.25),
    };
  }
  return {
    leftEye: ellipse(pins.leftEye, 0.052, 0.036),
    rightEye: ellipse(pins.rightEye, 0.052, 0.036),
    mouth: ellipse(pins.mouth, 0.045, 0.022),
    headRadiusX: radius(0.19 * sx, 0.5),
    headRadiusY: radius(0.18 * sy, 0.5),
    swayRadius: radius(0.18 * sway, 0.5),
  };
}

/**
 * モックの前景矩形を入力の前景矩形へ写す。画像の取得や通信は行わない。
 * @param {number} imageWidth リサイズ後の幅（px）
 * @param {number} imageHeight リサイズ後の高さ（px）
 * @param {ForegroundBounds} [bounds]
 * @returns {ControlPointsData}
 */
export function createFallbackControlPoints(imageWidth, imageHeight, bounds) {
  const box = normalizeBounds(bounds);
  const sx = (box.maxX - box.minX) / (0.88 - 0.12);
  const sy = (box.maxY - box.minY) / (0.98 - 0.06);
  const tx = box.minX - 0.12 * sx, ty = box.minY - 0.06 * sy;
  const pins = /** @type {Pins} */ ({});
  for (const key of PIN_KEYS) {
    const { x, y } = TEMPLATE[key];
    pins[key] = { x: tx + x * sx, y: ty + y * sy };
  }
  return {
    version: '1.0.0',
    source: 'fallback_template',
    confidence: 0,
    imageWidth: Number.isSafeInteger(imageWidth) && imageWidth > 0 ? imageWidth : 1,
    imageHeight: Number.isSafeInteger(imageHeight) && imageHeight > 0 ? imageHeight : 1,
    bounds: box,
    pins,
    regions: recalculateDerivedRegions(pins),
  };
}

/**
 * 手動で左右のピンを重ねたり交差させても、ドラッグ中のキーを入れ替えない。
 * 範囲外は画像端に制限し、NaN・欠損・数値以外の成分は直前値を使う。
 * @param {ControlPointsData} current
 * @param {PinKey} pinKey
 * @param {Point2D} nextPoint
 * @returns {ControlPointsData}
 */
export function updateControlPin(current, pinKey, nextPoint) {
  if (!PIN_KEYS.includes(pinKey)) return { ...current };
  const pins = /** @type {Pins} */ ({});
  for (const key of PIN_KEYS) pins[key] = { ...current.pins[key] };
  const old = pins[pinKey];
  pins[pinKey] = {
    x: coordinate(nextPoint?.x, old.x),
    y: coordinate(nextPoint?.y, old.y),
  };
  return {
    ...current,
    source: 'manual_adjusted',
    confidence: 1,
    bounds: { ...current.bounds },
    pins,
    regions: recalculateDerivedRegions(pins),
  };
}
