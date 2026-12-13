/**
 * l2d-warp-pwa — Phase 2C Engine Constants & Math Utilities
 * 契約C (01_DATA_CONTRACTS.md v1.0.0) 準拠
 */

/** @typedef {"idle" | "nod" | "talk" | "gentle" | "paused"} MotionPresetId */

/**
 * @typedef {Object} MotionParams
 * @property {number} breathIntensity
 * @property {number} headMotion
 * @property {number} swayIntensity
 * @property {number} blinkRate
 * @property {number} mouthTalkLevel
 * @property {number} speed
 * @property {boolean} debugMeshWireframe
 */

/** @type {readonly MotionPresetId[]} */
export const MOTION_PRESET_IDS = Object.freeze([
  'idle',
  'nod',
  'talk',
  'gentle',
  'paused',
]);

/** @type {Readonly<MotionParams>} */
export const DEFAULT_MOTION_PARAMS = Object.freeze({
  breathIntensity: 0.55,
  headMotion: 0.50,
  swayIntensity: 0.60,
  blinkRate: 0.50,
  mouthTalkLevel: 0.00,
  speed: 1.00,
  debugMeshWireframe: false,
});

/**
 * パラメータ安全レンジ（契約C準拠）
 */
export const PARAM_RANGES = Object.freeze({
  breathIntensity: { min: 0.0, max: 1.0 },
  headMotion: { min: 0.0, max: 1.0 },
  swayIntensity: { min: 0.0, max: 1.0 },
  blinkRate: { min: 0.0, max: 1.0 },
  mouthTalkLevel: { min: 0.0, max: 1.0 },
  speed: { min: 0.5, max: 1.5 },
});

/**
 * 1枚絵ワープでゴム伸び破綻を起こさない安全可動域係数
 * （画像サイズに対する比率またはラジアン、Phase 3 アニメ絵チューニング確定値）
 */
export const SAFE_DEFORM_LIMITS = Object.freeze({
  // 頭部回転（ラジアン）: 最大 約 ±3.9度（首歪み・サイド髪せん断を防止）
  maxHeadRollRad: 0.068,
  // 頷きによる上下移動（画像高さ比・短首ちびキャラ向けスパン制限あり）
  maxHeadPitchYRatio: 0.013,
  // 頭部横スウェイ（画像幅比）
  maxHeadShiftXRatio: 0.008,
  // 呼吸による胸の上下移動（画像高さ比）
  maxBreathLiftYRatio: 0.0085,
  // 呼吸による胸郭の横膨張率
  maxBreathExpandX: 0.016,
  // 呼吸による胸郭の縦膨張率
  maxBreathExpandY: 0.011,
  // 髪・服の物理揺れ最大変位（画像幅・高さ比、揺れ過多防止レンジ）
  maxSwayXRatio: 0.020,
  maxSwayYRatio: 0.012,
  // 下部揺れ最大変位
  maxSwayBottomXRatio: 0.015,
  maxSwayBottomYRatio: 0.0085,
  // まばたきスクワッシュ最大圧縮率（目潰れ防止＋二次応答カーブでまつ毛閉鎖を自然化）
  maxBlinkSquash: 0.82,
  // まばたき収束位置オフセット（eye.radiusY 比、下まつ毛側へわずかに寄せる）
  blinkCloseOffsetRatio: 0.20,
  // 口パク最大開き（mouth.radiusY に対する倍率）
  maxMouthOpenScale: 0.90,
  // 非透過背景画像（外周anchorLock検出時）の背景引きずり軽減係数
  bgAnchorSwayDamp: 0.60,
  bgAnchorHeadDamp: 0.82,
});

/**
 * プリセット別の動作プロファイル
 * （各モーション要素の相対倍率・周期）
 */
export const PRESET_PROFILES = Object.freeze({
  idle: Object.freeze({
    breathScale: 1.0,
    breathFreqHz: 0.26,
    headRollScale: 0.72,
    headNodScale: 0.25,
    headShiftScale: 0.70,
    nodPulseScale: 0.0,
    talkAutoLevel: 0.0,
    swayWindScale: 0.65,
    timeScale: 1.0,
  }),
  nod: Object.freeze({
    breathScale: 0.95,
    breathFreqHz: 0.27,
    headRollScale: 0.45,
    headNodScale: 0.45,
    headShiftScale: 0.35,
    nodPulseScale: 1.0,
    talkAutoLevel: 0.0,
    swayWindScale: 0.55,
    timeScale: 1.0,
  }),
  talk: Object.freeze({
    breathScale: 1.05,
    breathFreqHz: 0.30,
    headRollScale: 0.85,
    headNodScale: 0.65,
    headShiftScale: 0.80,
    nodPulseScale: 0.32,
    talkAutoLevel: 0.78,
    swayWindScale: 0.75,
    timeScale: 1.0,
  }),
  gentle: Object.freeze({
    breathScale: 1.15,
    breathFreqHz: 0.20,
    headRollScale: 0.55,
    headNodScale: 0.20,
    headShiftScale: 0.50,
    nodPulseScale: 0.0,
    talkAutoLevel: 0.0,
    swayWindScale: 0.85,
    timeScale: 0.78,
  }),
  paused: Object.freeze({
    breathScale: 0.0,
    breathFreqHz: 0.26,
    headRollScale: 0.0,
    headNodScale: 0.0,
    headShiftScale: 0.0,
    nodPulseScale: 0.0,
    talkAutoLevel: 0.0,
    swayWindScale: 0.0,
    timeScale: 0.0,
  }),
});

/**
 * 値を [min, max] にクランプする（NaN/Infinity時はfallbackを返す）
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @param {number} [fallback]
 * @returns {number}
 */
export function clamp(value, min, max, fallback = min) {
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * 線形補間
 * @param {number} a
 * @param {number} b
 * @param {number} t
 * @returns {number}
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * ソフトサチュレーション（急激なクリップを避けて [-limit, limit] へ滑らかに収める）
 * @param {number} value
 * @param {number} limit
 * @returns {number}
 */
export function softClamp(value, limit) {
  if (limit <= 0 || !Number.isFinite(value)) return 0;
  return Math.tanh(value / limit) * limit;
}

/**
 * MotionParams の部分更新を安全にマージ・クランプして返す
 * @param {MotionParams} base
 * @param {Partial<MotionParams> | null | undefined} partial
 * @returns {MotionParams}
 */
export function mergeMotionParams(base, partial) {
  const next = { ...base };
  if (!partial || typeof partial !== 'object') {
    return next;
  }

  for (const key of Object.keys(PARAM_RANGES)) {
    if (key in partial && partial[key] !== undefined) {
      const range = PARAM_RANGES[key];
      const num = Number(partial[key]);
      if (Number.isFinite(num)) {
        next[key] = clamp(num, range.min, range.max, base[key]);
      }
    }
  }

  if ('debugMeshWireframe' in partial && partial.debugMeshWireframe !== undefined) {
    next.debugMeshWireframe = Boolean(partial.debugMeshWireframe);
  }

  return next;
}

/**
 * プリセットIDの妥当性検証
 * @param {string} preset
 * @returns {preset is MotionPresetId}
 */
export function isValidPresetId(preset) {
  return MOTION_PRESET_IDS.includes(/** @type {MotionPresetId} */ (preset));
}
