/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number, hasAlpha: boolean }} Bounds */
/** @typedef {{ canvas: HTMLCanvasElement, alphaMask: Uint8Array | null, bounds: Bounds, canDetect: boolean }} PreparedImage */

const ALPHA_THRESHOLD = 16;

/** @param {boolean} hasAlpha @returns {Bounds} */
function fullBounds(hasAlpha) {
  return { minX: 0, minY: 0, maxX: 1, maxY: 1, hasAlpha };
}

/** @param {HTMLCanvasElement} canvas @returns {PreparedImage} */
function blankImage(canvas) {
  const alphaMask = new Uint8Array(canvas.width * canvas.height);
  return { canvas, alphaMask, bounds: fullBounds(true), canDetect: false };
}

/**
 * 縮小後の RGBA を一度だけ走査。maxX / maxY は最終画素の外側の辺。
 * @param {HTMLCanvasElement} canvas
 * @param {Uint8ClampedArray} rgba
 * @returns {PreparedImage}
 */
function extractMask(canvas, rgba) {
  const { width, height } = canvas;
  const size = width * height;
  const alphaMask = new Uint8Array(size);
  let minX = width, minY = height, maxX = 0, maxY = 0;
  let count = 0;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (rgba[i * 4 + 3] <= ALPHA_THRESHOLD) continue;
      alphaMask[i] = 255;
      count++;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + 1);
      maxY = Math.max(maxY, y + 1);
    }
  }
  if (count === size) {
    return { canvas, alphaMask: null, bounds: fullBounds(false), canDetect: true };
  }
  if (count === 0) {
    return { canvas, alphaMask, bounds: fullBounds(true), canDetect: false };
  }
  const bounds = {
    minX: minX / width, minY: minY / height,
    maxX: maxX / width, maxY: maxY / height,
    hasAlpha: true,
  };
  return { canvas, alphaMask, bounds, canDetect: true };
}

/**
 * 読み込み済みの画像を DOM に追加しない新しい Canvas に描画する。
 * img の CSS 表示サイズではなく、画像本来の寸法を使う。
 * @param {HTMLImageElement | ImageBitmap | HTMLCanvasElement} image
 * @param {number} [maxSize=1024] 長辺の上限（px）
 * @returns {PreparedImage}
 */
export function prepareImage(image, maxSize = 1024) {
  const limit = Number.isFinite(maxSize)
    ? Math.min(1536, Math.max(64, Math.floor(maxSize))) : 1024;
  const isImg = image && typeof image === 'object' && 'naturalWidth' in image;
  const w = isImg ? image.naturalWidth : image?.width;
  const h = isImg ? image.naturalHeight : image?.height;
  const valid = Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0;
  const scale = valid ? Math.min(1, limit / Math.max(w, h)) : 0;
  const canvas = document.createElement('canvas');
  canvas.width = valid ? Math.max(1, Math.round(w * scale)) : 1;
  canvas.height = valid ? Math.max(1, Math.round(h * scale)) : 1;
  const { width, height } = canvas;
  if (!valid) return blankImage(canvas);
  let ctx;
  try {
    ctx = canvas.getContext('2d');
    if (!ctx) return blankImage(canvas);
    ctx.drawImage(image, 0, 0, width, height);
  } catch {
    // 破損画像や閉じたビットマップは空の Canvas として扱う。
    return blankImage(canvas);
  }
  let pixels;
  try {
    pixels = ctx.getImageData(0, 0, width, height);
  } catch {
    // CORS 等で画素を読めない場合、描画済みの画像を残し、推論には渡さない。
    return { canvas, alphaMask: null, bounds: fullBounds(false), canDetect: false };
  }
  return extractMask(canvas, pixels.data);
}
