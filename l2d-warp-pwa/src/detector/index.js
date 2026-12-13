import { prepareImage } from "./image.js";
import { createFallbackControlPoints, recalculateDerivedRegions } from "./geometry.js";
import { detectFacePins } from "./face.js";

/** @typedef {{x: number, y: number}} Point2D */
/** @typedef {{center: Point2D, radiusX: number, radiusY: number}} FeatureRegion */
/** @typedef {{minX: number, minY: number, maxX: number, maxY: number, hasAlpha: boolean}} ForegroundBounds */
/** @typedef {{headTop: Point2D, leftEye: Point2D, rightEye: Point2D, mouth: Point2D, chin: Point2D, neck: Point2D, leftShoulder: Point2D, rightShoulder: Point2D, chest: Point2D, swayLeft: Point2D, swayRight: Point2D}} Pins */
/** @typedef {{leftEye: FeatureRegion, rightEye: FeatureRegion, mouth: FeatureRegion, headRadiusX: number, headRadiusY: number, swayRadius: number}} Regions */
/** @typedef {{version: "1.0.0", source: "auto"|"fallback_template"|"manual_adjusted", confidence: number, imageWidth: number, imageHeight: number, bounds: ForegroundBounds, pins: Pins, regions: Regions}} ControlPointsData */

/**
 * Prepare a detached canvas and 11 normalized control pins for Contract A.
 * Model failures do not replace or change the already prepared canvas/mask.
 * @param {HTMLImageElement|ImageBitmap|HTMLCanvasElement} image
 * @param {{maxSize?: number, useFallbackOnly?: boolean}} [options]
 * @returns {Promise<{canvas: HTMLCanvasElement, alphaMask: Uint8Array|null, controlPoints: ControlPointsData}>}
 */
export async function detectControlPoints(image, options = {}) {
  const { canvas, alphaMask, bounds, canDetect } = prepareImage(image, options?.maxSize);
  const fallback = () => ({
    canvas,
    alphaMask,
    controlPoints: createFallbackControlPoints(canvas.width, canvas.height, bounds),
  });

  if (options?.useFallbackOnly === true || !canDetect) return fallback();

  try {
    const face = await detectFacePins(canvas, bounds);
    if (!face) return fallback();

    return {
      canvas,
      alphaMask,
      controlPoints: {
        version: "1.0.0",
        source: "auto",
        confidence: face.confidence,
        imageWidth: canvas.width,
        imageHeight: canvas.height,
        bounds,
        pins: face.pins,
        regions: recalculateDerivedRegions(face.pins),
      },
    };
  } catch {
    return fallback();
  }
}

export { createFallbackControlPoints, updateControlPin } from "./geometry.js";
