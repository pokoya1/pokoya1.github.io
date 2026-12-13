/** @typedef {import("./index.js").Point2D} Point2D */
/** @typedef {import("./index.js").ForegroundBounds} ForegroundBounds */
/** @typedef {import("./index.js").Pins} Pins */
/** @typedef {{detect: (canvas: HTMLCanvasElement) => {faceLandmarks?: Point2D[][]}, close?: () => void}} Landmarker */

// Keep the JS and WASM on exactly the same published release.
const VISION_ROOT = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32";
const VISION_MODULE = VISION_ROOT + "/vision_bundle.mjs";
const WASM_ROOT = VISION_ROOT + "/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const INIT_TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 15000;

/** @type {Promise<Landmarker|null>|null} */
let cachedLandmarker = null;
let retryAfter = 0;

/** @param {Landmarker|null|undefined} detector */
function closeQuietly(detector) {
  try { detector?.close?.(); } catch { /* Disposal must not block fallback. */ }
}

/** @returns {Promise<Landmarker|null>} */
function getLandmarker() {
  if (cachedLandmarker) return cachedLandmarker;
  if (Date.now() < retryAfter) return Promise.resolve(null);

  let expired = false;
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let timer;
  /** @type {Promise<null>} */
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      expired = true;
      resolve(null);
    }, INIT_TIMEOUT_MS);
  });

  const load = (async () => {
    const { FilesetResolver, FaceLandmarker } = await import(VISION_MODULE);
    if (expired) return null;
    const files = await FilesetResolver.forVisionTasks(WASM_ROOT);
    if (expired) return null;
    const detector = await FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
      runningMode: "IMAGE",
      numFaces: 1,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });
    if (expired) {
      closeQuietly(detector);
      return null;
    }
    return detector;
  })();

  cachedLandmarker = Promise.race([load, timeout])
    .catch(() => null)
    .then((detector) => {
      clearTimeout(timer);
      if (!detector) {
        cachedLandmarker = null;
        retryAfter = Date.now() + RETRY_DELAY_MS;
      }
      return detector;
    });
  return cachedLandmarker;
}

/** @param {number} n @param {number} lo @param {number} hi */
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

/** @param {Point2D[]} points @param {number[]} indices @returns {Point2D|null} */
function centerOf(points, indices) {
  let x = 0;
  let y = 0;
  for (const i of indices) {
    const point = points[i];
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) ||
        point.x < -0.02 || point.x > 1.02 || point.y < -0.02 || point.y > 1.02) {
      return null;
    }
    x += point.x;
    y += point.y;
  }
  return { x: x / indices.length, y: y / indices.length };
}

/**
 * Convert the frontal landmark geometry to screen-space pins.
 * Face points are measured; hairline extension and torso pins are heuristics.
 * @param {Point2D[]} landmarks
 * @param {HTMLCanvasElement} canvas
 * @param {ForegroundBounds} bounds
 * @returns {{pins: Pins, confidence: number}|null}
 */
function mapFace(landmarks, canvas, bounds) {
  const eyeA = centerOf(landmarks, [33, 133, 159, 145]);
  const eyeB = centerOf(landmarks, [362, 263, 386, 374]);
  const mouthCenter = centerOf(landmarks, [13, 14, 61, 291]);
  const forehead = centerOf(landmarks, [10]);
  const jaw = centerOf(landmarks, [152]);
  const cheekA = centerOf(landmarks, [234]);
  const cheekB = centerOf(landmarks, [454]);
  if (!eyeA || !eyeB || !mouthCenter || !forehead || !jaw || !cheekA || !cheekB) return null;

  const [eyeL, eyeR] = eyeA.x < eyeB.x ? [eyeA, eyeB] : [eyeB, eyeA];
  const [cheekL, cheekR] = cheekA.x < cheekB.x ? [cheekA, cheekB] : [cheekB, cheekA];
  const faceW = cheekR.x - cheekL.x;
  const faceH = jaw.y - forehead.y;
  const eyeSpan = eyeR.x - eyeL.x;
  const boundsW = bounds.maxX - bounds.minX;
  const boundsH = bounds.maxY - bounds.minY;
  const faceAspect = (faceW * canvas.width) / (faceH * canvas.height);
  const meanEyeY = (eyeL.y + eyeR.y) / 2;
  const meanEyeX = (eyeL.x + eyeR.x) / 2;

  if (faceW < Math.max(0.018, boundsW * 0.07) || faceW > Math.min(0.96, boundsW * 1.06) ||
      faceH < Math.max(0.02, boundsH * 0.08) || faceH > boundsH * 1.06 ||
      faceAspect < 0.35 || faceAspect > 1.65 ||
      eyeSpan < faceW * 0.21 || eyeSpan > faceW * 0.82 ||
      Math.abs(eyeL.y - eyeR.y) > faceH * 0.24 ||
      forehead.y >= Math.min(eyeL.y, eyeR.y) ||
      Math.max(eyeL.y, eyeR.y) >= mouthCenter.y || mouthCenter.y >= jaw.y ||
      eyeL.x < cheekL.x - faceW * 0.04 || eyeR.x > cheekR.x + faceW * 0.04 ||
      Math.abs(mouthCenter.x - meanEyeX) > faceW * 0.30 ||
      Math.abs(jaw.x - meanEyeX) > faceW * 0.34) return null;

  const toleranceX = Math.min(0.02, boundsW * 0.08);
  const toleranceY = Math.min(0.02, boundsH * 0.08);
  if ([eyeL, eyeR, mouthCenter, forehead, jaw, cheekL, cheekR].some(
    ({ x, y }) => x < bounds.minX - toleranceX || x > bounds.maxX + toleranceX ||
      y < bounds.minY - toleranceY || y > bounds.maxY + toleranceY,
  )) return null;

  /** @param {number} x @param {number} y @returns {Point2D} */
  const point = (x, y) => ({
    x: clamp(x, bounds.minX, bounds.maxX),
    y: clamp(y, bounds.minY, bounds.maxY),
  });

  const mid = (forehead.x + jaw.x * 2 + meanEyeX) / 4;
  const room = Math.max(0, bounds.maxY - jaw.y);
  const neckOffset = Math.min(faceH * 0.17, room * 0.29);
  const shoulderOffset = Math.min(faceH * 0.36, room * 0.57);
  const chestOffset = Math.min(faceH * 0.66, room * 0.84);
  const shoulderHalf = Math.min(boundsW * 0.44, faceW * 0.88);
  const swayHalf = Math.min(boundsW * 0.46, faceW * 0.74);
  const swayY = jaw.y + Math.min(faceH * 0.04, room * 0.12);

  const pins = {
    headTop: point(forehead.x, forehead.y - faceH * 0.14),
    leftEye: point(eyeL.x, eyeL.y),
    rightEye: point(eyeR.x, eyeR.y),
    mouth: point(mouthCenter.x, mouthCenter.y),
    chin: point(jaw.x, jaw.y),
    neck: point(mid, jaw.y + neckOffset),
    leftShoulder: point(mid - shoulderHalf, jaw.y + shoulderOffset),
    rightShoulder: point(mid + shoulderHalf, jaw.y + shoulderOffset),
    chest: point(mid, jaw.y + chestOffset),
    swayLeft: point(mid - swayHalf, swayY),
    swayRight: point(mid + swayHalf, swayY),
  };
  if (pins.leftEye.x >= pins.rightEye.x || pins.leftShoulder.x >= pins.rightShoulder.x ||
      pins.swayLeft.x >= pins.swayRight.x ||
      Math.max(pins.leftEye.y, pins.rightEye.y) >= pins.mouth.y ||
      pins.mouth.y >= pins.chin.y) return null;

  // MediaPipe does not expose a per-face confidence score here. Use a bounded
  // geometry quality estimate, not a detector probability or a manual approval.
  const level = 1 - Math.min(1, Math.abs(eyeL.y - eyeR.y) / (faceH * 0.24));
  const vertical = 1 - Math.min(1, Math.abs((meanEyeY - forehead.y) / faceH - 0.43) * 2);
  const confidence = 0.55 + 0.35 * (level + vertical) / 2;
  return { pins, confidence };
}

/**
 * Return a plausible face or null; initialization/network failures are non-fatal.
 * No images are sent over the network: only static SDK/WASM/model assets load.
 * @param {HTMLCanvasElement} canvas
 * @param {ForegroundBounds} bounds
 * @returns {Promise<{pins: Pins, confidence: number}|null>}
 */
export async function detectFacePins(canvas, bounds) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return null;
  const detector = await getLandmarker();
  if (!detector) return null;

  let result;
  try {
    result = detector.detect(canvas);
  } catch {
    // A failed WASM/graphics context should not be reused for subsequent images.
    cachedLandmarker = null;
    retryAfter = Date.now() + RETRY_DELAY_MS;
    closeQuietly(detector);
    return null;
  }
  const first = result?.faceLandmarks?.[0];
  return first ? mapFace(first, canvas, bounds) : null;
}
