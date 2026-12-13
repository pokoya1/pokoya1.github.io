const MIN_CELLS = 2;
const MAX_VERTICES = 4000;

/**
 * Preserve valid requests exactly. For oversized grids, search the longer
 * axis for the largest feasible count at the requested aspect ratio.
 * Dividing first keeps the search bounded even for Number.MAX_VALUE.
 * @param {number} cols
 * @param {number} rows
 * @returns {{cols: number, rows: number}}
 */
function fitGrid(cols, rows) {
  cols = Number.isFinite(cols) ? Math.max(MIN_CELLS, Math.floor(cols)) : 32;
  rows = Number.isFinite(rows) ? Math.max(MIN_CELLS, Math.floor(rows)) : 40;
  if (cols + 1 <= MAX_VERTICES / (rows + 1)) return { cols, rows };

  const ratio = Math.min(cols, rows) / Math.max(cols, rows);
  /** @param {number} count */
  const shorter = (count) => Math.max(MIN_CELLS, Math.round(count * ratio));
  let low = MIN_CELLS;
  let high = Math.min(Math.max(cols, rows), Math.floor(MAX_VERTICES / (MIN_CELLS + 1)) - 1);
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((mid + 1) * (shorter(mid) + 1) <= MAX_VERTICES) low = mid;
    else high = mid - 1;
  }
  return cols >= rows ? { cols: low, rows: shorter(low) } : { cols: shorter(low), rows: low };
}

/**
 * Redistribute cells onto the face only when a feature is undersampled.
 * The grid stays rectangular with the same topology, count, outer edges and
 * pixel-to-UV correspondence. Keeping several cells outside the face avoids
 * moving all resolution away from the silhouette or edge anchors.
 * @param {number} count
 * @param {import("./index.js").FeatureRegion[]} features
 * @param {"x"|"y"} axis
 * @returns {Float64Array|null}
 */
function facialAxis(count, features, axis) {
  if (count < 16) return null;
  const radius = axis === "x" ? "radiusX" : "radiusY";
  let deficit = 0;
  for (const f of features) {
    const u = f.center[axis] * count;
    const fraction = u - Math.floor(u);
    const step = axis === "x"
      ? Math.min(fraction, 1 - fraction)
      // A center vertex alone cannot compress/open vertically.
      : Math.max(fraction, 1 - fraction);
    const comfortable = (axis === "x" ? 0.45 : 0.88) * f[radius] * count;
    deficit = Math.max(deficit, (step - comfortable) / comfortable);
  }
  if (deficit <= 0) return null;
  // Blend in rather than switching the entire sampling field on a small
  // pin drag across the threshold.
  const t = Math.min(1, deficit / 0.19);
  const blend = t * t * (3 - 2 * t);

  const pad = Math.min(0.035, 0.8 / count);
  const start = Math.max(0, Math.min(...features.map(f => f.center[axis] - f[radius])) - pad);
  const end = Math.min(1, Math.max(...features.map(f => f.center[axis] + f[radius])) + pad);
  const span = end - start;
  if (!(span > 0) || span > 0.52) return null;
  const desiredStep = Math.max(.004, 0.38 * Math.min(...features.map(f => f[radius])));
  const leftMin = Math.ceil(start * 9), rightMin = Math.ceil((1 - end) * 9);
  const middle = Math.min(count - leftMin - rightMin, Math.ceil(span / desiredStep));
  if (middle <= Math.ceil(span * count)) return null;

  const exterior = count - middle;
  const left = Math.min(exterior - rightMin, Math.max(leftMin,
    Math.round(exterior * start / (1 - span))));
  const right = exterior - left;
  const values = new Float64Array(count + 1);
  let j = 0;
  for (const [a, b, steps] of [[0, start, left], [start, end, middle], [end, 1, right]]) {
    for (let k = 0; k < steps; k++) values[j++] = a + (b - a) * (k / steps);
  }
  values[count] = 1;
  if (blend < 1) {
    for (let i = 1; i < count; i++) values[i] = i / count + (values[i] - i / count) * blend;
  }
  return values;
}

/**
 * Row-major rectangular grid, origin at the top left. The last vertex lies on the
 * bottom-right image edge, not the center of the last pixel.
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @param {number} [requestedCols=32] Horizontal cell count, not vertex count.
 * @param {number} [requestedRows=40] Vertical cell count, not vertex count.
 * @param {import("./index.js").FeatureRegion[]} [features]
 * @returns {{cols: number, rows: number, vertexCount: number, triangleCount: number,
 *   basePositions: Float32Array, uvs: Float32Array, indices: Uint32Array}}
 */
export function createGrid(imageWidth, imageHeight, requestedCols = 32, requestedRows = 40, features) {
  const { cols, rows } = fitGrid(requestedCols, requestedRows);
  const faceX = features ? facialAxis(cols, features, "x") : null;
  const faceY = features ? facialAxis(rows, features, "y") : null;
  const stride = cols + 1;
  const vertexCount = stride * (rows + 1);
  const triangleCount = 2 * cols * rows;
  const basePositions = new Float32Array(2 * vertexCount);
  const uvs = new Float32Array(2 * vertexCount);
  const indices = new Uint32Array(3 * triangleCount);

  let offset = 0;
  for (let row = 0; row <= rows; row++) {
    const v = faceY ? faceY[row] : row / rows;
    for (let col = 0; col <= cols; col++) {
      const u = faceX ? faceX[col] : col / cols;
      const tl = row * stride + col;
      basePositions[2 * tl] = u * imageWidth;
      basePositions[2 * tl + 1] = v * imageHeight;
      uvs[2 * tl] = u;
      uvs[2 * tl + 1] = v;
      if (col === cols || row === rows) continue;

      // Counterclockwise on screen (y increases downwards).
      const tr = tl + 1;
      const bl = tl + stride;
      const br = bl + 1;
      indices[offset++] = tl;
      indices[offset++] = bl;
      indices[offset++] = tr;
      indices[offset++] = tr;
      indices[offset++] = bl;
      indices[offset++] = br;
    }
  }
  return { cols, rows, vertexCount, triangleCount, basePositions, uvs, indices };
}
