/**
 * l2d-warp-pwa — 高速2Dメッシュ頂点変形ソルバー
 *
 * 契約B (RiggedMeshData) の basePositions と 10チャンネルウェイト、
 * および MotionController のフレーム状態から変形後の頂点座標を
 * ゼロアロケーションで出力 Float32Array へ直接書き込む。
 */

import { SAFE_DEFORM_LIMITS } from './constants.js';

/**
 * 1フレーム分の頂点座標変形を実行する
 *
 * @param {import('./rigValidator.js').RiggedMeshData | any} rig 検証済み RiggedMeshData
 * @param {import('./motionController.js').MotionController['frame']} motion モーション状態
 * @param {Float32Array} outPositions 書き込み先（長さ vertexCount * 2、PixiJS MeshGeometry.positions 等）
 */
export function deformMeshVertices(rig, motion, outPositions) {
  const vertexCount = rig.vertexCount;
  const base = rig.basePositions;
  const w = rig.weights;

  const wHeadArr = w.head;
  const wNeckArr = w.neckGrad;
  const wLEyeArr = w.leftEye;
  const wREyeArr = w.rightEye;
  const wMouthArr = w.mouth;
  const wChestArr = w.chest;
  const wSwayLArr = w.swayLeft;
  const wSwayRArr = w.swayRight;
  const wSwayBArr = w.swayBottom;
  const wAnchorArr = w.anchorLock;

  const imgW = rig.imageWidth;
  const imgH = rig.imageHeight;

  // ピボット座標（ピクセル単位）
  const neckX = rig.pivots.neck.x;
  const neckY = rig.pivots.neck.y;
  const chestX = rig.pivots.chest.x;
  const chestY = rig.pivots.chest.y;

  const lEyeX = rig.pivots.leftEye.x;
  const lEyeY = rig.pivots.leftEye.y;
  const lEyeRy = rig.pivots.leftEye.radiusY;
  const lEyeCloseY = lEyeY + lEyeRy * SAFE_DEFORM_LIMITS.blinkCloseOffsetRatio;

  const rEyeX = rig.pivots.rightEye.x;
  const rEyeY = rig.pivots.rightEye.y;
  const rEyeRy = rig.pivots.rightEye.radiusY;
  const rEyeCloseY = rEyeY + rEyeRy * SAFE_DEFORM_LIMITS.blinkCloseOffsetRatio;

  const mouthX = rig.pivots.mouth.x;
  const mouthY = rig.pivots.mouth.y;
  const mouthRy = rig.pivots.mouth.radiusY;
  const invMouthRy = 1.0 / Math.max(mouthRy, 1.0);

  // 非透過背景（外周anchorLockあり）時は背景引きずり軽減係数を自動適用
  const isOpaqueBg = Boolean(rig._engineMeta && rig._engineMeta.isOpaqueBackground);
  const bgSwayDamp = isOpaqueBg ? SAFE_DEFORM_LIMITS.bgAnchorSwayDamp : 1.0;
  const bgHeadDamp = isOpaqueBg ? SAFE_DEFORM_LIMITS.bgAnchorHeadDamp : 1.0;

  // 短首・ちびキャラの首潰れ防止：首〜胸スパンに応じた頷き上下量キャップ
  const neckToChestPx =
    rig._engineMeta && Number.isFinite(rig._engineMeta.neckToChestPx)
      ? rig._engineMeta.neckToChestPx
      : Math.hypot(chestX - neckX, chestY - neckY);
  const pitchCapPx = Math.min(
    imgH * SAFE_DEFORM_LIMITS.maxHeadPitchYRatio,
    Math.max(4.0, neckToChestPx * 0.14)
  );

  // モーション量をピクセル／ラジアン単位へ事前計算
  const headRollRad = motion.headRollNorm * SAFE_DEFORM_LIMITS.maxHeadRollRad * bgHeadDamp;
  const headPitchYPx = motion.headPitchYNorm * pitchCapPx * bgHeadDamp;
  const headShiftXPx = motion.headShiftXNorm * (imgW * SAFE_DEFORM_LIMITS.maxHeadShiftXRatio) * bgHeadDamp;

  const breath = motion.breath;
  const breathLiftYPx = -breath * (imgH * SAFE_DEFORM_LIMITS.maxBreathLiftYRatio);
  const breathExpX = breath * SAFE_DEFORM_LIMITS.maxBreathExpandX;
  const breathExpY = breath * SAFE_DEFORM_LIMITS.maxBreathExpandY;

  const blinkSquash = motion.blink * SAFE_DEFORM_LIMITS.maxBlinkSquash;
  const blinkExpandX = blinkSquash * 0.055;

  const mouthOpenPx = motion.mouthOpen * (mouthRy * SAFE_DEFORM_LIMITS.maxMouthOpenScale);
  const mouthWidthFactor = motion.mouthWidthMod - motion.mouthOpen * 0.05;

  const swayLX = motion.swayLeftX * (imgW * SAFE_DEFORM_LIMITS.maxSwayXRatio) * bgSwayDamp;
  const swayLY = motion.swayLeftY * (imgH * SAFE_DEFORM_LIMITS.maxSwayYRatio) * bgSwayDamp;
  const swayRX = motion.swayRightX * (imgW * SAFE_DEFORM_LIMITS.maxSwayXRatio) * bgSwayDamp;
  const swayRY = motion.swayRightY * (imgH * SAFE_DEFORM_LIMITS.maxSwayYRatio) * bgSwayDamp;
  const swayBX = motion.swayBottomX * (imgW * SAFE_DEFORM_LIMITS.maxSwayBottomXRatio) * bgSwayDamp;
  const swayBY = motion.swayBottomY * (imgH * SAFE_DEFORM_LIMITS.maxSwayBottomYRatio) * bgSwayDamp;

  const hasBlink = blinkSquash > 1e-5;
  const hasMouth = mouthOpenPx > 1e-5 || Math.abs(mouthWidthFactor) > 1e-5;
  const hasBreath = Math.abs(breath) > 1e-5;
  const hasHeadMove =
    Math.abs(headRollRad) > 1e-6 ||
    Math.abs(headPitchYPx) > 1e-4 ||
    Math.abs(headShiftXPx) > 1e-4;

  for (let i = 0; i < vertexCount; i++) {
    const idx = i * 2;
    const bx = base[idx];
    const by = base[idx + 1];

    const free = 1.0 - wAnchorArr[i];
    if (free <= 1e-5) {
      outPositions[idx] = bx;
      outPositions[idx + 1] = by;
      continue;
    }

    let x = bx;
    let y = by;

    // 1. 目・口の局所変形（頭部回転の前にローカル座標系で適用して傾き時のズレを防ぐ）
    // 有界勾配の二次応答カーブ w*(1.85 - 0.85*w) により、中央の目潰れを抑えつつ
    // まつ毛周辺まで自然に閉じるまばたきを実現する（C1連続・ゼロ超越関数）。
    if (hasBlink) {
      const wL = wLEyeArr[i];
      if (wL > 1e-4) {
        const effL = wL * (1.85 - 0.85 * wL);
        x += (bx - lEyeX) * (blinkExpandX * effL);
        y += (lEyeCloseY - by) * (blinkSquash * effL);
      }

      const wR = wREyeArr[i];
      if (wR > 1e-4) {
        const effR = wR * (1.85 - 0.85 * wR);
        x += (bx - rEyeX) * (blinkExpandX * effR);
        y += (rEyeCloseY - by) * (blinkSquash * effR);
      }
    }

    if (hasMouth) {
      const wM = wMouthArr[i];
      if (wM > 1e-4) {
        const effM = wM * (1.60 - 0.60 * wM);
        const relY = by - mouthY;
        const normY = relY * invMouthRy;
        // 下唇側を主に開き、上唇側をわずかに持ち上げる滑らかな連続関数
        const lipShift = (0.28 + 0.56 * Math.tanh(normY * 1.4)) * mouthOpenPx;
        x += (bx - mouthX) * (mouthWidthFactor * effM);
        y += lipShift * effM;
      }
    }

    // 2. 頭部・首の剛体回転＆頷き並進（neck ピボット基準）
    if (hasHeadMove) {
      const wH = wHeadArr[i];
      const wN = wNeckArr[i];
      if (wH > 1e-4 || wN > 1e-4) {
        // 首元〜顎で滑らかに合成（二重加算・折れ防止）
        const headInfluence = wH + wN * (1.0 - wH) * 0.65;
        const theta = headRollRad * headInfluence;

        if (Math.abs(theta) > 1e-6) {
          const c = Math.cos(theta);
          const s = Math.sin(theta);
          const rx = x - neckX;
          const ry = y - neckY;
          x = neckX + rx * c - ry * s;
          y = neckY + rx * s + ry * c;
        }

        x += headShiftXPx * headInfluence;
        y += headPitchYPx * headInfluence;
      }
    }

    // 3. 呼吸（chest ピボット基準の上下リフト＋胸郭膨張）
    if (hasBreath) {
      const wC = wChestArr[i];
      if (wC > 1e-4) {
        x += (bx - chestX) * (breathExpX * wC);
        y += (breathLiftYPx + (by - chestY) * breathExpY) * wC;
      }
    }

    // 4. 髪・服のバネ物理揺れ
    const wSL = wSwayLArr[i];
    const wSR = wSwayRArr[i];
    const wSB = wSwayBArr[i];
    if (wSL > 1e-4 || wSR > 1e-4 || wSB > 1e-4) {
      x += wSL * swayLX + wSR * swayRX + wSB * swayBX;
      y += wSL * swayLY + wSR * swayRY + wSB * swayBY;
    }

    // 5. 外周固定アンカー（anchorLock）を全変形量へ乗算
    const finalX = bx + (x - bx) * free;
    const finalY = by + (y - by) * free;

    outPositions[idx] = Number.isFinite(finalX) ? finalX : bx;
    outPositions[idx + 1] = Number.isFinite(finalY) ? finalY : by;
  }
}

/**
 * ワイヤフレーム描画用に重複なしのユニークエッジ配列を構築する
 * （隣接三角形の共有辺を1回だけ描画することで描画負荷を約半減する）
 *
 * @param {Uint32Array} indices 三角形インデックス (T * 3)
 * @returns {Uint32Array} [a0, b0, a1, b1, ...]
 */
export function extractUniqueWireframeEdges(indices) {
  const edgeSet = new Set();
  /** @type {number[]} */
  const edges = [];

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i];
    const i1 = indices[i + 1];
    const i2 = indices[i + 2];

    const pairs = [
      [i0, i1],
      [i1, i2],
      [i2, i0],
    ];

    for (let p = 0; p < 3; p++) {
      const a = pairs[p][0];
      const b = pairs[p][1];
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      // 頂点数上限 4,000 なので 16bit シフトで一意キー化可能
      const key = lo * 65536 + hi;
      if (!edgeSet.has(key)) {
        edgeSet.add(key);
        edges.push(lo, hi);
      }
    }
  }

  return new Uint32Array(edges);
}
