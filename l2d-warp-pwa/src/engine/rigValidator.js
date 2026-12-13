/**
 * l2d-warp-pwa — RiggedMeshData (契約B) バリデータ＆サニタイザ
 * 01_DATA_CONTRACTS.md v1.0.0 準拠
 */

/** @type {readonly string[]} */
export const REQUIRED_WEIGHT_CHANNELS = Object.freeze([
  'head',
  'neckGrad',
  'leftEye',
  'rightEye',
  'mouth',
  'chest',
  'swayLeft',
  'swayRight',
  'swayBottom',
  'anchorLock',
]);

/**
 * Float32Array 等に NaN / Infinity が含まれていないか検証
 * @param {ArrayLike<number>} arr
 * @param {string} name
 */
function assertFiniteArray(arr, name) {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new Error(`[WarpEngine] RiggedMeshData.${name}[${i}] is not finite (${arr[i]}).`);
    }
  }
}

/**
 * ピボット座標検証
 * @param {any} pivot
 * @param {string} name
 * @param {boolean} requireRadiusY
 */
function assertPivot(pivot, name, requireRadiusY = false) {
  if (!pivot || typeof pivot !== 'object') {
    throw new Error(`[WarpEngine] RiggedMeshData.pivots.${name} is missing.`);
  }
  if (!Number.isFinite(pivot.x) || !Number.isFinite(pivot.y)) {
    throw new Error(`[WarpEngine] RiggedMeshData.pivots.${name} has invalid coordinates.`);
  }
  if (requireRadiusY && (!Number.isFinite(pivot.radiusY) || pivot.radiusY <= 0)) {
    throw new Error(`[WarpEngine] RiggedMeshData.pivots.${name}.radiusY must be a positive number.`);
  }
}

/**
 * @typedef {Object} WeightChannels
 * @property {Float32Array} head
 * @property {Float32Array} neckGrad
 * @property {Float32Array} leftEye
 * @property {Float32Array} rightEye
 * @property {Float32Array} mouth
 * @property {Float32Array} chest
 * @property {Float32Array} swayLeft
 * @property {Float32Array} swayRight
 * @property {Float32Array} swayBottom
 * @property {Float32Array} anchorLock
 */

/**
 * @typedef {Object} RiggedMeshData
 * @property {string} version
 * @property {number} imageWidth
 * @property {number} imageHeight
 * @property {number} cols
 * @property {number} rows
 * @property {number} vertexCount
 * @property {number} triangleCount
 * @property {Float32Array} basePositions
 * @property {Float32Array} uvs
 * @property {Uint32Array} indices
 * @property {{
 *   neck: { x: number; y: number };
 *   chest: { x: number; y: number };
 *   leftEye: { x: number; y: number; radiusY: number };
 *   rightEye: { x: number; y: number; radiusY: number };
 *   mouth: { x: number; y: number; radiusY: number };
 * }} pivots
 * @property {WeightChannels} weights
 */

/**
 * 契約Bの RiggedMeshData を検証し、エンジン内部で安全に扱える正規化ビューを返す。
 * 元のオブジェクト・TypedArray は破壊しない。
 *
 * @param {RiggedMeshData | any} rig
 * @returns {RiggedMeshData}
 */
export function validateRiggedMeshData(rig) {
  if (!rig || typeof rig !== 'object') {
    throw new Error('[WarpEngine] RiggedMeshData must be an object.');
  }

  if (!Number.isFinite(rig.imageWidth) || rig.imageWidth <= 0) {
    throw new Error(`[WarpEngine] Invalid imageWidth: ${rig.imageWidth}`);
  }
  if (!Number.isFinite(rig.imageHeight) || rig.imageHeight <= 0) {
    throw new Error(`[WarpEngine] Invalid imageHeight: ${rig.imageHeight}`);
  }

  const vertexCount = rig.vertexCount;
  const triangleCount = rig.triangleCount;

  if (!Number.isInteger(vertexCount) || vertexCount < 3) {
    throw new Error(`[WarpEngine] Invalid vertexCount: ${vertexCount}`);
  }
  if (!Number.isInteger(triangleCount) || triangleCount < 1) {
    throw new Error(`[WarpEngine] Invalid triangleCount: ${triangleCount}`);
  }

  if (!rig.basePositions || typeof rig.basePositions.length !== 'number') {
    throw new Error('[WarpEngine] RiggedMeshData.basePositions is missing.');
  }
  if (!rig.uvs || typeof rig.uvs.length !== 'number') {
    throw new Error('[WarpEngine] RiggedMeshData.uvs is missing.');
  }
  if (!rig.indices || typeof rig.indices.length !== 'number') {
    throw new Error('[WarpEngine] RiggedMeshData.indices is missing.');
  }

  const basePositions = rig.basePositions instanceof Float32Array
    ? rig.basePositions
    : new Float32Array(rig.basePositions);
  const uvs = rig.uvs instanceof Float32Array
    ? rig.uvs
    : new Float32Array(rig.uvs);
  const indices = rig.indices instanceof Uint32Array
    ? rig.indices
    : new Uint32Array(rig.indices);

  if (basePositions.length !== vertexCount * 2) {
    throw new Error(
      `[WarpEngine] basePositions length (${basePositions.length}) does not match vertexCount * 2 (${vertexCount * 2}).`
    );
  }
  if (uvs.length !== vertexCount * 2) {
    throw new Error(
      `[WarpEngine] uvs length (${uvs.length}) does not match vertexCount * 2 (${vertexCount * 2}).`
    );
  }
  if (indices.length !== triangleCount * 3) {
    throw new Error(
      `[WarpEngine] indices length (${indices.length}) does not match triangleCount * 3 (${triangleCount * 3}).`
    );
  }

  assertFiniteArray(basePositions, 'basePositions');
  assertFiniteArray(uvs, 'uvs');

  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];
    if (idx >= vertexCount) {
      throw new Error(
        `[WarpEngine] indices[${i}] (${idx}) is out of bounds for vertexCount (${vertexCount}).`
      );
    }
  }

  if (!rig.pivots || typeof rig.pivots !== 'object') {
    throw new Error('[WarpEngine] RiggedMeshData.pivots is missing.');
  }
  assertPivot(rig.pivots.neck, 'neck', false);
  assertPivot(rig.pivots.chest, 'chest', false);
  assertPivot(rig.pivots.leftEye, 'leftEye', true);
  assertPivot(rig.pivots.rightEye, 'rightEye', true);
  assertPivot(rig.pivots.mouth, 'mouth', true);

  if (!rig.weights || typeof rig.weights !== 'object') {
    throw new Error('[WarpEngine] RiggedMeshData.weights is missing.');
  }

  /** @type {Record<string, Float32Array>} */
  const normalizedWeights = {};
  for (const channel of REQUIRED_WEIGHT_CHANNELS) {
    const raw = rig.weights[channel];
    if (!raw || raw.length !== vertexCount) {
      throw new Error(
        `[WarpEngine] weights.${channel} must have length ${vertexCount} (got ${raw ? raw.length : 'missing'}).`
      );
    }
    const arr = raw instanceof Float32Array ? raw : new Float32Array(raw);
    // 防御的チェック＆0..1クランプ（範囲外・NaNがあれば安全にクランプしたコピーを使う）
    let needsClampCopy = false;
    for (let i = 0; i < vertexCount; i++) {
      const v = arr[i];
      if (!Number.isFinite(v) || v < 0 || v > 1) {
        needsClampCopy = true;
        break;
      }
    }
    if (needsClampCopy) {
      const clamped = new Float32Array(vertexCount);
      for (let i = 0; i < vertexCount; i++) {
        const v = arr[i];
        clamped[i] = Number.isFinite(v) ? (v < 0 ? 0 : v > 1 ? 1 : v) : 0;
      }
      normalizedWeights[channel] = clamped;
    } else {
      normalizedWeights[channel] = arr;
    }
  }

  // Phase 3: 契約Bを拡張せず内部メタ情報のみ事前算出（毎フレームコストゼロ）
  // 上辺・左右上側（y <= 85%）の外周頂点の anchorLock 平均から非透過背景画像を自動判別する
  const epsX = Math.max(1, rig.imageWidth * 0.01);
  const epsY = Math.max(1, rig.imageHeight * 0.01);
  const upperCutY = rig.imageHeight * 0.85;
  const anchorArr = normalizedWeights.anchorLock;
  let perimeterSum = 0;
  let perimeterCount = 0;
  for (let i = 0; i < vertexCount; i++) {
    const px = basePositions[i * 2];
    const py = basePositions[i * 2 + 1];
    if (py <= upperCutY && (py <= epsY || px <= epsX || px >= rig.imageWidth - epsX)) {
      perimeterSum += anchorArr[i];
      perimeterCount++;
    }
  }
  const perimeterAnchorRatio = perimeterCount > 0 ? perimeterSum / perimeterCount : 0;
  const neckToChestPx = Math.hypot(
    rig.pivots.chest.x - rig.pivots.neck.x,
    rig.pivots.chest.y - rig.pivots.neck.y
  );

  return {
    version: rig.version || '1.0.0',
    imageWidth: rig.imageWidth,
    imageHeight: rig.imageHeight,
    cols: Number.isInteger(rig.cols) ? rig.cols : 0,
    rows: Number.isInteger(rig.rows) ? rig.rows : 0,
    vertexCount,
    triangleCount,
    basePositions,
    uvs,
    indices,
    pivots: {
      neck: { x: rig.pivots.neck.x, y: rig.pivots.neck.y },
      chest: { x: rig.pivots.chest.x, y: rig.pivots.chest.y },
      leftEye: {
        x: rig.pivots.leftEye.x,
        y: rig.pivots.leftEye.y,
        radiusY: rig.pivots.leftEye.radiusY,
      },
      rightEye: {
        x: rig.pivots.rightEye.x,
        y: rig.pivots.rightEye.y,
        radiusY: rig.pivots.rightEye.radiusY,
      },
      mouth: {
        x: rig.pivots.mouth.x,
        y: rig.pivots.mouth.y,
        radiusY: rig.pivots.mouth.radiusY,
      },
    },
    weights: /** @type {any} */ (normalizedWeights),
    _engineMeta: {
      perimeterAnchorRatio,
      isOpaqueBackground: perimeterAnchorRatio > 0.85,
      neckToChestPx,
    },
  };
}
