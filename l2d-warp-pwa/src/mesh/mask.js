/** @param {number} value @returns {number} */
const clamp01 = (value) => Math.min(1, Math.max(0, value));

/** @param {number} value @returns {number} */
function smooth(value) {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

const BORDER_MARGIN = 0.10;
const BOTTOM_START = 0.90;
const BOTTOM_SIDE_FEATHER = 0.065;

/**
 * Prepare the mask once per generated rig. No image or Canvas dependency.
 * @param {boolean} hasAlpha
 * @param {Uint8Array|null|undefined} candidate
 * @param {number} width
 * @param {number} height
 * @param {number} cols
 * @param {number} rows
 * @returns {{empty: boolean, anchorAt: (x: number, y: number) => number, swayAt: (x: number, y: number) => number}}
 */
export function createMaskPolicy(hasAlpha, candidate, width, height, cols, rows) {
  const mask = hasAlpha && ArrayBuffer.isView(candidate) &&
    Object.prototype.toString.call(candidate) === "[object Uint8Array]" &&
    candidate.length === width * height ? candidate : null;

  if (!mask) {
    return {
      empty: false,
      anchorAt: (x, y) => 1 -
        smooth(Math.min(x, 1 - x) / BORDER_MARGIN) * smooth(Math.min(y, 1 - y) / BORDER_MARGIN),
      swayAt: () => 1,
    };
  }

  let first = 0;
  while (first < mask.length && mask[first] === 0) first++;
  if (first === mask.length) return { empty: true, anchorAt: () => 1, swayAt: () => 0 };

  // Only pixels touching the final image row imply a cut-off at the bottom.
  const bottom = (height - 1) * width;
  let contact = 0;
  while (contact < width && mask[bottom + contact] === 0) contact++;
  /** @type {Uint32Array|null} */
  let distances = null;
  if (contact !== width) {
    distances = new Uint32Array(width);
    let last = -width;
    for (let x = 0; x < width; x++) {
      if (mask[bottom + x] !== 0) last = x;
      distances[x] = x - last;
    }
    last = width * 2;
    for (let x = width - 1; x >= 0; x--) {
      if (mask[bottom + x] !== 0) last = x;
      distances[x] = Math.min(distances[x], last - x);
    }
  }

  // Integrate the binary mask over a fixed-size image-space footprint.
  // A center-pixel weighted stencil creates sharp jumps when the face grid
  // is refined and an adjacent vertex crosses the cutout edge.
  const stride = width + 1;
  const integral = new Uint32Array(stride * (height + 1));
  for (let y = 1; y <= height; y++) {
    const row = y * stride, input = (y - 1) * width;
    let sum = 0;
    for (let x = 1; x <= width; x++) {
      sum += mask[input + x - 1] > 0 ? 1 : 0;
      integral[row + x] = sum + integral[row - stride + x];
    }
  }

  /** @param {number} x pixel-edge x @param {number} y pixel-edge y @returns {number} */
  function prefix(x, y) {
    const a = Math.floor(x), b = Math.floor(y);
    const i = b * stride + a, j = b < height ? i + stride : i;
    const next = a < width ? 1 : 0;
    const fx = x - a, fy = y - b;
    const top = integral[i] + fx * (integral[i + next] - integral[i]);
    const bottom = integral[j] + fx * (integral[j + next] - integral[j]);
    return top + fy * (bottom - top);
  }

  const dx = Math.max(0.024, Math.min(0.040, 1.05 / cols)) * width;
  const dy = Math.max(0.024, Math.min(0.040, 1.12 / rows)) * height;
  return {
    empty: false,
    anchorAt: (x, y) => {
      if (!distances || y <= BOTTOM_START) return 0;
      const u = Math.min(width - 1, Math.max(0, x * width - 0.5));
      const a = Math.floor(u), b = Math.min(width - 1, a + 1);
      const d = distances[a] + (distances[b] - distances[a]) * (u - a);
      const lateral = 1 - smooth((d / width - 0.012) / BOTTOM_SIDE_FEATHER);
      return lateral * smooth((y - BOTTOM_START) / (1 - BOTTOM_START));
    },
    swayAt: (x, y) => {
      const px = x * width, py = y * height;
      const x0 = Math.max(0, px - dx), x1 = Math.min(width, px + dx);
      const y0 = Math.max(0, py - dy), y1 = Math.min(height, py + dy);
      const coverage = (prefix(x1, y1) - prefix(x0, y1) - prefix(x1, y0) + prefix(x0, y0))
        / ((x1 - x0) * (y1 - y0));
      // Some support just outside the cutout prevents its shared triangles
      // from pulling against adjoining, completely unmoving vertices.
      return 0.18 + 0.82 * smooth(coverage);
    },
  };
}
