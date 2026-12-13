/**
 * @fileoverview 2D affine matrix and scalar math helpers.
 * Coordinate system: Y-axis downward, pixel units, clockwise rotation in degrees.
 */

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * @returns {import("./types.js").Mat2D}
 */
export function identityMat2D() {
  return { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
}

/**
 * @param {import("./types.js").Mat2D} m
 * @returns {import("./types.js").Mat2D}
 */
export function cloneMat2D(m) {
  return { a: m.a, b: m.b, c: m.c, d: m.d, tx: m.tx, ty: m.ty };
}

/**
 * Multiply two 2D affine matrices: out = left * right (column vector convention).
 * @param {import("./types.js").Mat2D} left
 * @param {import("./types.js").Mat2D} right
 * @returns {import("./types.js").Mat2D}
 */
export function multiplyMat2D(left, right) {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    tx: left.a * right.tx + left.c * right.ty + left.tx,
    ty: left.b * right.tx + left.d * right.ty + left.ty,
  };
}

/**
 * Build local node matrix:
 * L = T(posX, posY) * T(pivotX, pivotY) * R(clockwiseDeg) * S(scaleX, scaleY) * T(-pivotX, -pivotY)
 *
 * @param {number} posX
 * @param {number} posY
 * @param {number} rotationDeg Clockwise rotation in degrees (Y-down coordinate system)
 * @param {number} scaleX
 * @param {number} scaleY
 * @param {number} pivotX Pivot X in local image pixels (0 for virtual nodes)
 * @param {number} pivotY Pivot Y in local image pixels (0 for virtual nodes)
 * @returns {import("./types.js").Mat2D}
 */
export function composeLocalMat2D(posX, posY, rotationDeg, scaleX, scaleY, pivotX, pivotY) {
  const rad = rotationDeg * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // R * S
  const a = cos * scaleX;
  const b = sin * scaleX;
  const c = -sin * scaleY;
  const d = cos * scaleY;

  // T(pos + pivot) * (R * S) * T(-pivot)
  const tx = posX + pivotX - (a * pivotX + c * pivotY);
  const ty = posY + pivotY - (b * pivotX + d * pivotY);

  return { a, b, c, d, tx, ty };
}

/**
 * Transform a 2D point by an affine matrix.
 * @param {import("./types.js").Mat2D} m
 * @param {number} x
 * @param {number} y
 * @returns {{ x: number, y: number }}
 */
export function transformPoint(m, x, y) {
  return {
    x: m.a * x + m.c * y + m.tx,
    y: m.b * x + m.d * y + m.ty,
  };
}

/**
 * Transform a 2D velocity/direction vector by the inverse of the linear 2x2 part of m.
 * Used to convert parent world velocity into parent local linear axes.
 * @param {import("./types.js").Mat2D} m
 * @param {number} vx
 * @param {number} vy
 * @returns {{ x: number, y: number }}
 */
export function inverseLinearTransformVector(m, vx, vy) {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12) {
    return { x: 0, y: 0 };
  }
  const invDet = 1 / det;
  return {
    x: (m.d * vx - m.c * vy) * invDet,
    y: (-m.b * vx + m.a * vy) * invDet,
  };
}

/**
 * Invert a 2D affine matrix. Returns null if the matrix is singular or non-finite.
 * @param {import("./types.js").Mat2D} m
 * @returns {import("./types.js").Mat2D | null}
 */
export function invertMat2D(m) {
  if (!isFiniteMat2D(m)) return null;
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12) {
    return null;
  }
  const invDet = 1 / det;
  const a = m.d * invDet;
  const b = -m.b * invDet;
  const c = -m.c * invDet;
  const d = m.a * invDet;
  const tx = -(a * m.tx + c * m.ty);
  const ty = -(b * m.tx + d * m.ty);
  const inv = { a, b, c, d, tx, ty };
  return isFiniteMat2D(inv) ? inv : null;
}

/**
 * Compute linear 2x2 part A = R(clockwiseDeg) * S(scaleX, scaleY).
 * @param {number} rotationDeg
 * @param {number} scaleX
 * @param {number} scaleY
 * @returns {{ a: number, b: number, c: number, d: number }}
 */
export function composeLinear2x2(rotationDeg, scaleX, scaleY) {
  const rad = rotationDeg * DEG_TO_RAD;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    a: cos * scaleX,
    b: sin * scaleX,
    c: -sin * scaleY,
    d: cos * scaleY,
  };
}

/**
 * Check whether rotation and scale form an exact identity linear transform.
 * @param {number} rotationDeg
 * @param {[number, number]} scale
 * @returns {boolean}
 */
export function isIdentityLinearTRS(rotationDeg, scale) {
  return rotationDeg === 0 && scale[0] === 1 && scale[1] === 1;
}

/**
 * Extract world clockwise angle (in degrees) from an affine matrix.
 * @param {import("./types.js").Mat2D} m
 * @returns {number}
 */
export function extractWorldAngleDeg(m) {
  return Math.atan2(m.b, m.a) * RAD_TO_DEG;
}

/**
 * Compute shortest signed angular difference (toDeg - fromDeg) in (-180, 180].
 * @param {number} fromDeg
 * @param {number} toDeg
 * @returns {number}
 */
export function shortestAngleDiffDeg(fromDeg, toDeg) {
  let diff = (toDeg - fromDeg) % 360;
  if (diff > 180) diff -= 360;
  if (diff <= -180) diff += 360;
  return diff;
}

/**
 * Clamp value to [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Linear interpolation.
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Linear mapping with input clamping to [inMin, inMax].
 * Supports reversed output range (outMin > outMax).
 * @param {number} value
 * @param {number} inMin
 * @param {number} inMax
 * @param {number} outMin
 * @param {number} outMax
 * @returns {number}
 */
export function mapClamped(value, inMin, inMax, outMin, outMax) {
  const clamped = clamp(value, inMin, inMax);
  const t = (clamped - inMin) / (inMax - inMin);
  return lerp(outMin, outMax, t);
}

/**
 * Check if all 6 entries of a Mat2D are finite numbers.
 * @param {import("./types.js").Mat2D} m
 * @returns {boolean}
 */
export function isFiniteMat2D(m) {
  return (
    Number.isFinite(m.a) &&
    Number.isFinite(m.b) &&
    Number.isFinite(m.c) &&
    Number.isFinite(m.d) &&
    Number.isFinite(m.tx) &&
    Number.isFinite(m.ty)
  );
}
