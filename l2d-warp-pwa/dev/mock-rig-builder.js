/**
 * l2d-warp-pwa — Phase 2C 検証専用モックリグ＆テスト画像ビルダー
 *
 * ※本ファイルは Phase 2C 単体検証用のハーネスであり、
 *   Phase 2B (GPT担当: src/mesh/) の本番実装には一切干渉しない。
 */

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function ellipseWeight(nx, ny, cx, cy, rx, ry, innerRatio = 0.25) {
  const dx = (nx - cx) / Math.max(rx, 1e-4);
  const dy = (ny - cy) / Math.max(ry, 1e-4);
  const d = Math.hypot(dx, dy);
  return 1.0 - smoothstep(innerRatio, 1.0, d);
}

/**
 * 契約A (ControlPointsData) から 契約B (RiggedMeshData) 準拠のモックメッシュを生成
 * @param {any} controlPoints
 * @param {{ cols?: number; rows?: number; hasAlphaOverride?: boolean }} [options]
 */
export function buildMockRigFromControlPoints(controlPoints, options = {}) {
  const cols = options.cols ?? 32;
  const rows = options.rows ?? 40;
  const width = controlPoints.imageWidth;
  const height = controlPoints.imageHeight;
  const hasAlpha =
    options.hasAlphaOverride !== undefined
      ? options.hasAlphaOverride
      : Boolean(controlPoints.bounds?.hasAlpha);

  const vCols = cols + 1;
  const vRows = rows + 1;
  const vertexCount = vCols * vRows;
  const triangleCount = cols * rows * 2;

  const basePositions = new Float32Array(vertexCount * 2);
  const uvs = new Float32Array(vertexCount * 2);
  const indices = new Uint32Array(triangleCount * 3);

  const weights = {
    head: new Float32Array(vertexCount),
    neckGrad: new Float32Array(vertexCount),
    leftEye: new Float32Array(vertexCount),
    rightEye: new Float32Array(vertexCount),
    mouth: new Float32Array(vertexCount),
    chest: new Float32Array(vertexCount),
    swayLeft: new Float32Array(vertexCount),
    swayRight: new Float32Array(vertexCount),
    swayBottom: new Float32Array(vertexCount),
    anchorLock: new Float32Array(vertexCount),
  };

  const pins = controlPoints.pins;
  const reg = controlPoints.regions;

  const headCx = (pins.leftEye.x + pins.rightEye.x) * 0.5;
  const headCy = (pins.headTop.y + pins.chin.y) * 0.52;
  const shoulderSpan = Math.max(0.18, Math.abs(pins.rightShoulder.x - pins.leftShoulder.x));

  // 頂点・UV・10チャンネルウェイトの構築
  let vi = 0;
  for (let r = 0; r <= rows; r++) {
    const ny = r / rows;
    const py = ny * height;
    for (let c = 0; c <= cols; c++) {
      const nx = c / cols;
      const px = nx * width;

      basePositions[vi * 2] = px;
      basePositions[vi * 2 + 1] = py;
      uvs[vi * 2] = nx;
      uvs[vi * 2 + 1] = ny;

      // 1. 頭部ウェイト（頭部楕円＋顎より上を滑らかに覆う）
      const headEllip = ellipseWeight(
        nx,
        ny,
        headCx,
        headCy,
        reg.headRadiusX * 1.48,
        reg.headRadiusY * 1.42,
        0.48
      );
      const aboveNeck = 1.0 - smoothstep(pins.chin.y - 0.02, pins.neck.y + 0.05, ny);
      const wHead = clamp01(headEllip * (0.35 + 0.65 * aboveNeck));

      // 2. 首グラデーションウェイト
      const neckBand =
        smoothstep(pins.headTop.y, pins.chin.y, ny) *
        (1.0 - smoothstep(pins.neck.y - 0.03, pins.chest.y + 0.02, ny));
      const neckXMask = 1.0 - smoothstep(reg.headRadiusX * 0.7, reg.headRadiusX * 1.8, Math.abs(nx - pins.neck.x));
      const wNeck = clamp01(neckBand * neckXMask);

      // 3. 目・口（楕円局所化）
      const wLEye = ellipseWeight(
        nx,
        ny,
        reg.leftEye.center.x,
        reg.leftEye.center.y,
        reg.leftEye.radiusX * 1.25,
        reg.leftEye.radiusY * 1.35,
        0.18
      );
      const wREye = ellipseWeight(
        nx,
        ny,
        reg.rightEye.center.x,
        reg.rightEye.center.y,
        reg.rightEye.radiusX * 1.25,
        reg.rightEye.radiusY * 1.35,
        0.18
      );
      const wMouth = ellipseWeight(
        nx,
        ny,
        reg.mouth.center.x,
        reg.mouth.center.y,
        reg.mouth.radiusX * 1.25,
        reg.mouth.radiusY * 1.45,
        0.15
      );

      // 4. 胸・呼吸ウェイト
      const chestEllip = ellipseWeight(
        nx,
        ny,
        pins.chest.x,
        pins.chest.y - 0.02,
        shoulderSpan * 0.92,
        0.24,
        0.2
      );
      const belowNeck = smoothstep(pins.neck.y - 0.04, pins.leftShoulder.y + 0.02, ny);
      const wChest = clamp01(chestEllip * belowNeck);

      // 5. 顔中心マスク（目・口・鼻に髪揺れが乗らないように保護）
      const faceCoreProtect = ellipseWeight(
        nx,
        ny,
        headCx,
        (pins.leftEye.y + pins.mouth.y) * 0.52,
        reg.headRadiusX * 0.78,
        reg.headRadiusY * 0.78,
        0.45
      );
      const nonFaceMask = 1.0 - faceCoreProtect;

      // 6. 左右揺れ（サイド髪・袖）
      const wSwayL = clamp01(
        ellipseWeight(nx, ny, pins.swayLeft.x, pins.swayLeft.y + 0.04, reg.swayRadius * 1.15, reg.swayRadius * 1.55, 0.2) *
          nonFaceMask *
          (1.0 - smoothstep(headCx - 0.04, headCx + 0.06, nx))
      );
      const wSwayR = clamp01(
        ellipseWeight(nx, ny, pins.swayRight.x, pins.swayRight.y + 0.04, reg.swayRadius * 1.15, reg.swayRadius * 1.55, 0.2) *
          nonFaceMask *
          smoothstep(headCx - 0.06, headCx + 0.04, nx)
      );

      // 7. 下部揺れ（裾・後ろ髪）
      const wSwayB = clamp01(
        smoothstep(pins.chest.y + 0.04, 0.88, ny) *
          (1.0 - smoothstep(0.92, 1.0, ny)) *
          (1.0 - smoothstep(0.32, 0.48, Math.abs(nx - 0.5)))
      );

      // 8. 外周固定アンカー（anchorLock）
      let wAnchor = 0.0;
      if (!hasAlpha) {
        // 背景あり画像：四辺マージン（11%）で滑らかに 1.0 へ立ち上げ
        const margin = 0.11;
        const lockL = 1.0 - smoothstep(0.0, margin, nx);
        const lockR = 1.0 - smoothstep(0.0, margin, 1.0 - nx);
        const lockT = 1.0 - smoothstep(0.0, margin, ny);
        const lockB = 1.0 - smoothstep(0.0, margin, 1.0 - ny);
        wAnchor = Math.max(lockL, lockR, lockT, lockB);
      } else {
        // 透過PNG：下端の見切れ境界のみ軽く固定
        wAnchor = smoothstep(0.95, 1.0, ny) * 0.85;
      }

      weights.head[vi] = wHead;
      weights.neckGrad[vi] = wNeck;
      weights.leftEye[vi] = wLEye;
      weights.rightEye[vi] = wREye;
      weights.mouth[vi] = wMouth;
      weights.chest[vi] = wChest;
      weights.swayLeft[vi] = wSwayL;
      weights.swayRight[vi] = wSwayR;
      weights.swayBottom[vi] = wSwayB;
      weights.anchorLock[vi] = clamp01(wAnchor);

      vi++;
    }
  }

  // 三角形インデックス構築（CCW）
  let ii = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = r * vCols + c;
      const tr = tl + 1;
      const bl = (r + 1) * vCols + c;
      const br = bl + 1;

      // 画面座標系（y下向き）で左回り
      indices[ii++] = tl;
      indices[ii++] = bl;
      indices[ii++] = tr;

      indices[ii++] = tr;
      indices[ii++] = bl;
      indices[ii++] = br;
    }
  }

  return {
    version: '1.0.0',
    imageWidth: width,
    imageHeight: height,
    cols,
    rows,
    vertexCount,
    triangleCount,
    basePositions,
    uvs,
    indices,
    pivots: {
      neck: { x: pins.neck.x * width, y: pins.neck.y * height },
      chest: { x: pins.chest.x * width, y: pins.chest.y * height },
      leftEye: {
        x: reg.leftEye.center.x * width,
        y: reg.leftEye.center.y * height,
        radiusY: reg.leftEye.radiusY * height,
      },
      rightEye: {
        x: reg.rightEye.center.x * width,
        y: reg.rightEye.center.y * height,
        radiusY: reg.rightEye.radiusY * height,
      },
      mouth: {
        x: reg.mouth.center.x * width,
        y: reg.mouth.center.y * height,
        radiusY: reg.mouth.radiusY * height,
      },
    },
    weights,
  };
}

/**
 * 変形品質を目視確認しやすいアニメキャラ風テスト画像Canvasを生成する
 * （mock-control-points.json のピン位置に厳密に合わせて描画）
 *
 * @param {any} cp ControlPointsData
 * @param {{ withBackground?: boolean }} [options]
 * @returns {HTMLCanvasElement}
 */
export function createTestCharacterCanvas(cp, options = {}) {
  const w = cp.imageWidth;
  const h = cp.imageHeight;
  const withBackground = Boolean(options.withBackground);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const px = (nx) => nx * w;
  const py = (ny) => ny * h;

  if (withBackground) {
    // 非透過背景（外周アンカーの引き伸ばし防止確認用の格子背景）
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1e293b');
    bg.addColorStop(1, '#334155');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 2;
    const step = 48;
    for (let x = 0; x <= w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 外周ボーダー枠（anchorLock で動かないことを確認する目印）
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, w - 24, h - 24);
  } else {
    ctx.clearRect(0, 0, w, h);
  }

  const pins = cp.pins;
  const reg = cp.regions;

  // 後ろ髪（揺れ確認用）
  ctx.fillStyle = '#3b4f94';
  ctx.beginPath();
  ctx.moveTo(px(0.24), py(0.24));
  ctx.quadraticCurveTo(px(0.16), py(0.55), px(0.20), py(0.86));
  ctx.quadraticCurveTo(px(0.50), py(0.93), px(0.80), py(0.86));
  ctx.quadraticCurveTo(px(0.84), py(0.55), px(0.76), py(0.24));
  ctx.quadraticCurveTo(px(0.50), py(0.05), px(0.24), py(0.24));
  ctx.closePath();
  ctx.fill();

  // 体・服（肩〜胸〜裾）
  const dressGrad = ctx.createLinearGradient(0, py(0.50), 0, py(0.98));
  dressGrad.addColorStop(0, '#f8fafc');
  dressGrad.addColorStop(0.45, '#e2e8f0');
  dressGrad.addColorStop(1, '#6366f1');
  ctx.fillStyle = dressGrad;
  ctx.beginPath();
  ctx.moveTo(px(pins.leftShoulder.x), py(pins.leftShoulder.y));
  ctx.quadraticCurveTo(px(0.20), py(0.74), px(0.18), py(0.98));
  ctx.lineTo(px(0.82), py(0.98));
  ctx.quadraticCurveTo(px(0.80), py(0.74), px(pins.rightShoulder.x), py(pins.rightShoulder.y));
  ctx.quadraticCurveTo(px(0.50), py(0.50), px(pins.leftShoulder.x), py(pins.leftShoulder.y));
  ctx.closePath();
  ctx.fill();

  // 胸リボン（呼吸の上下・膨張が分かりやすい目印）
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.ellipse(px(pins.chest.x - 0.045), py(pins.chest.y - 0.04), w * 0.042, h * 0.022, -0.25, 0, Math.PI * 2);
  ctx.ellipse(px(pins.chest.x + 0.045), py(pins.chest.y - 0.04), w * 0.042, h * 0.022, 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fb7185';
  ctx.beginPath();
  ctx.arc(px(pins.chest.x), py(pins.chest.y - 0.04), w * 0.018, 0, Math.PI * 2);
  ctx.fill();

  // 首
  ctx.fillStyle = '#f5d0b5';
  ctx.beginPath();
  ctx.roundRect(px(pins.neck.x - 0.055), py(pins.chin.y - 0.02), w * 0.11, h * 0.11, 16);
  ctx.fill();
  // 首の影
  ctx.fillStyle = 'rgba(180, 110, 85, 0.25)';
  ctx.beginPath();
  ctx.ellipse(px(pins.neck.x), py(pins.chin.y + 0.015), w * 0.055, h * 0.02, 0, 0, Math.PI * 2);
  ctx.fill();

  // 顔の輪郭
  const faceCx = px(0.50);
  const faceCy = py(0.30);
  ctx.fillStyle = '#ffe4d0';
  ctx.strokeStyle = '#c08468';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(faceCx, faceCy, w * reg.headRadiusX * 0.88, h * reg.headRadiusY * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // チーク
  ctx.fillStyle = 'rgba(251, 113, 133, 0.28)';
  ctx.beginPath();
  ctx.ellipse(px(pins.leftEye.x - 0.015), py(pins.leftEye.y + 0.052), w * 0.036, h * 0.014, 0, 0, Math.PI * 2);
  ctx.ellipse(px(pins.rightEye.x + 0.015), py(pins.rightEye.y + 0.052), w * 0.036, h * 0.014, 0, 0, Math.PI * 2);
  ctx.fill();

  // アニメ目描画ヘルパー（まばたきスクワッシュ確認用）
  const drawAnimeEye = (eye) => {
    const cx = px(eye.center.x);
    const cy = py(eye.center.y);
    const rx = eye.radiusX * w;
    const ry = eye.radiusY * h;

    // 白目
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.92, ry * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();

    // 虹彩
    const irisGrad = ctx.createLinearGradient(cx, cy - ry * 0.7, cx, cy + ry * 0.7);
    irisGrad.addColorStop(0, '#1e3a8a');
    irisGrad.addColorStop(0.55, '#3b82f6');
    irisGrad.addColorStop(1, '#93c5fd');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + ry * 0.04, rx * 0.62, ry * 0.74, 0, 0, Math.PI * 2);
    ctx.fill();

    // 瞳孔
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(cx, cy + ry * 0.06, rx * 0.28, ry * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // ハイライト
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx - rx * 0.24, cy - ry * 0.24, rx * 0.16, 0, Math.PI * 2);
    ctx.arc(cx + rx * 0.22, cy + ry * 0.24, rx * 0.09, 0, Math.PI * 2);
    ctx.fill();

    // 上まつ毛（太めのカーブ）
    ctx.strokeStyle = '#1e1b4b';
    ctx.lineWidth = Math.max(4, ry * 0.22);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.96, ry * 0.86, 0, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();

    // 下まつ毛
    ctx.lineWidth = Math.max(2, ry * 0.08);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.85, ry * 0.82, 0, Math.PI * 0.18, Math.PI * 0.82);
    ctx.stroke();
  };

  drawAnimeEye(reg.leftEye);
  drawAnimeEye(reg.rightEye);

  // 鼻（小さな点）
  ctx.fillStyle = '#c08468';
  ctx.beginPath();
  ctx.arc(px(0.50), py(0.35), 2.5, 0, Math.PI * 2);
  ctx.fill();

  // 口（口パク開閉確認用）
  const mx = px(reg.mouth.center.x);
  const my = py(reg.mouth.center.y);
  const mrx = reg.mouth.radiusX * w;
  const mry = reg.mouth.radiusY * h;
  ctx.fillStyle = '#e11d48';
  ctx.strokeStyle = '#9f1239';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(mx, my, mrx * 0.65, mry * 0.55, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 前髪＋左右のサイド髪（swayLeft / swayRight 揺れ確認用）
  const hairGrad = ctx.createLinearGradient(0, py(0.08), 0, py(0.66));
  hairGrad.addColorStop(0, '#4f46e5');
  hairGrad.addColorStop(1, '#312e81');
  ctx.fillStyle = hairGrad;

  // 前髪アーチ
  ctx.beginPath();
  ctx.moveTo(px(0.28), py(0.27));
  ctx.quadraticCurveTo(px(0.34), py(0.09), px(0.50), py(0.09));
  ctx.quadraticCurveTo(px(0.66), py(0.09), px(0.72), py(0.27));
  ctx.lineTo(px(0.65), py(0.21));
  ctx.lineTo(px(0.58), py(0.26));
  ctx.lineTo(px(0.50), py(0.19));
  ctx.lineTo(px(0.42), py(0.26));
  ctx.lineTo(px(0.35), py(0.21));
  ctx.closePath();
  ctx.fill();

  // 左サイド髪（swayLeft ピン周辺）
  ctx.beginPath();
  ctx.moveTo(px(0.31), py(0.22));
  ctx.quadraticCurveTo(px(0.22), py(0.38), px(0.25), py(0.62));
  ctx.quadraticCurveTo(px(0.31), py(0.56), px(0.34), py(0.34));
  ctx.closePath();
  ctx.fill();

  // 右サイド髪（swayRight ピン周辺）
  ctx.beginPath();
  ctx.moveTo(px(0.69), py(0.22));
  ctx.quadraticCurveTo(px(0.78), py(0.38), px(0.75), py(0.62));
  ctx.quadraticCurveTo(px(0.69), py(0.56), px(0.66), py(0.34));
  ctx.closePath();
  ctx.fill();

  return canvas;
}
