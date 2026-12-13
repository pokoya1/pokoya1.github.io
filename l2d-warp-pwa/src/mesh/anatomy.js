/** @typedef {import("./index.js").Point2D} Point2D */
/** @typedef {import("./index.js").WeightChannels} WeightChannels */

/**
 * Cubic ramp with zero slope at both ends. The width floor also handles
 * coincident or reversed pin heights without a division by zero.
 * @param {number} start @param {number} end @param {number} value
 * @returns {number}
 */
function smooth(start, end, value) {
  const t = Math.max(0, Math.min(1, (value - start) / Math.max(1e-6, end - start)));
  return t * t * (3 - 2 * t);
}

/**
 * Squared distance in ellipse coordinates. A squared-distance ramp gives
 * the inner vertices of even a sparsely sampled feature appreciable weight.
 * @param {number} dx @param {number} dy @param {number} rx @param {number} ry
 * @returns {number}
 */
function distance2(dx, dy, rx, ry) {
  const u = dx / rx, v = dy / ry;
  return u * u + v * v;
}

/**
 * @param {number} x @param {number} y
 * @param {import("./index.js").FeatureRegion} region
 * @returns {number}
 */
function feature(x, y, region) {
  const { center, radiusX, radiusY } = region;
  return 1 - smooth(0, 1, distance2(x - center.x, y - center.y, radiusX, radiusY));
}

/**
 * Precompute the nine geometric channels from sanitized Contract A values.
 * All coordinates and radii here are normalized to the full image. Mask
 * support and anchorLock are applied separately by the caller.
 * @param {import("./index.js").Pins} pins
 * @param {import("./index.js").Regions} regions
 * @param {import("./index.js").ForegroundBounds} bounds
 * @returns {(x: number, y: number, index: number, weights: WeightChannels) => void}
 */
export function createAnatomy(pins, regions, bounds) {
  const { headTop, chin, neck, leftShoulder, rightShoulder, chest } = pins;
  const { leftEye, rightEye, mouth, headRadiusX: rx, swayRadius: r } = regions;
  const hx = (headTop.x + chin.x) / 2;
  const hy = (headTop.y + chin.y) / 2;
  const ry = Math.max(regions.headRadiusY, Math.abs(chin.y - headTop.y) / 2);
  const neckY = Math.max(chin.y + 0.12 * ry, neck.y);
  const shoulderY = Math.max(neckY + 0.15 * ry, (leftShoulder.y + rightShoulder.y) / 2);
  const shoulderX = (leftShoulder.x + rightShoulder.x) / 2;
  const halfSpan = Math.max(0.6 * rx, Math.abs(rightShoulder.x - leftShoulder.x) / 2);
  const torsoRX = Math.max(1.8 * halfSpan, 1.3 * rx);
  const torsoRY = Math.max(1.2 * ry, 1.8 * Math.abs(chest.y - shoulderY),
    0.27 * (bounds.maxY - bounds.minY));

  // Protect the complete feature ellipses AND the space between them (nose).
  // A rounded feather outside their union's bounding box avoids a hard seam.
  const x0 = Math.min(leftEye.center.x - leftEye.radiusX,
    rightEye.center.x - rightEye.radiusX, mouth.center.x - mouth.radiusX);
  const x1 = Math.max(leftEye.center.x + leftEye.radiusX,
    rightEye.center.x + rightEye.radiusX, mouth.center.x + mouth.radiusX);
  const y0 = Math.min(leftEye.center.y - leftEye.radiusY,
    rightEye.center.y - rightEye.radiusY, mouth.center.y - mouth.radiusY);
  const y1 = Math.max(leftEye.center.y + leftEye.radiusY,
    rightEye.center.y + rightEye.radiusY, mouth.center.y + mouth.radiusY);

  // Each named pin carries its own lobe plus a softer hair-to-sleeve band.
  // A continuous signed offset follows a dragged pin across the midline;
  // no sorting, renaming, or sudden flip when two pins coincide.
  /** @param {Point2D} pin @returns {(x: number, y: number, blend: number, band: number) => number} */
  function side(pin) {
    const offset = Math.max(-1, Math.min(1, (pin.x - hx) / (0.85 * rx)));
    const hairX = hx + offset * rx;
    const sleeveX = shoulderX + offset * halfSpan;
    return (x, y, blend, band) => {
      const centerX = hairX + (sleeveX - hairX) * blend;
      const contour = band * (1 - smooth(0, 0.8 * r, Math.abs(x - centerX)));
      const lobe = 1 - smooth(0, 1, distance2(x - pin.x, y - pin.y, r, 1.25 * r));
      return lobe + (1 - lobe) * contour;
    };
  }
  const left = side(pins.swayLeft), right = side(pins.swayRight);
  // Engine travel is scaled to the whole image. On small subjects keep it
  // proportional to the local head/support scale instead (full-size = 1).
  const swayGain = Math.min(1, (rx / 0.19) ** 1.3, (ry / 0.18) ** 1.3);
  const hemY = chest.y + 0.66 * Math.max(0.04, bounds.maxY - chest.y);
  const hemWidth = Math.max(halfSpan, 0.5 * (bounds.maxX - bounds.minX));

  return (x, y, i, w) => {
    const headD2 = distance2(x - hx, y - hy, rx, ry);
    w.head[i] = (1 - smooth(0.82 ** 2, 1.56 ** 2, headD2))
      * (1 - smooth(chin.y, shoulderY, y));

    // Start the neck blend inside the head plateau. The deformer supplies
    // its own 0.65 factor and (1 - head) term, so do not bake them in here.
    const neckX = chin.x + (neck.x - chin.x) * smooth(chin.y, neckY, y);
    w.neckGrad[i] = smooth(chin.y - 0.65 * ry, chin.y, y)
      * (1 - smooth(chin.y, shoulderY, y))
      * (1 - smooth(0.22 * rx, rx, Math.abs(x - neckX)));

    w.leftEye[i] = feature(x, y, leftEye);
    w.rightEye[i] = feature(x, y, rightEye);
    // The current solver's lip shift is asymmetric. Ease the lower falloff
    // before its quadratic response so nearby rows do not overtake one
    // another at full opening; the center and upper lip keep their support.
    const lowerLip = smooth(0, 0.48, (y - mouth.center.y) / mouth.radiusY);
    w.mouth[i] = (1 - 0.40 * lowerLip) * feature(x, y, mouth);

    const blend = smooth(hy, shoulderY, y);
    const band = 0.64 * smooth(hy - ry, hy, y) * (1 - smooth(shoulderY, shoulderY + r, y));
    const dx = Math.max(0, x0 - x, x - x1), dy = Math.max(0, y0 - y, y - y1);
    const clear = smooth(0, 1, Math.sqrt(distance2(dx, dy, 0.60 * rx, 0.60 * ry)));
    const free = swayGain * clear * smooth(0.64 ** 2, 1, headD2);

    const torsoX = shoulderX + (chest.x - shoulderX) * smooth(shoulderY, chest.y, y);
    w.chest[i] = clear * smooth(neckY, shoulderY, y)
      * (1 - smooth(0.1, 1, distance2(x - torsoX, y - chest.y, torsoRX, torsoRY)));
    w.swayLeft[i] = free * left(x, y, blend, band);
    w.swayRight[i] = free * right(x, y, blend, band);
    w.swayBottom[i] = free * smooth(chest.y, hemY, y) * (1 - smooth(0.9, 1, y))
      * (1 - smooth(0.55 * hemWidth, 1.15 * hemWidth, Math.abs(x - chest.x)));
  };
}
