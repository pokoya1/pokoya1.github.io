/**
 * l2d-warp-pwa — バネ・ダンパー振り子物理演算システム（髪・服揺れ）
 *
 * 頭部の傾き・頷き・呼吸の加速度から慣性力を受けて、
 * 左髪/袖 (swayLeft)・右髪/袖 (swayRight)・裾/後ろ髪 (swayBottom) が
 * 自然に遅れて追従・減衰する2次バネモデルを実装する。
 */

import { softClamp } from './constants.js';

/**
 * 単軸 2次バネ-ダンパー振動子
 */
class SpringOscillator {
  /**
   * @param {number} stiffness バネ定数 (omega^2)
   * @param {number} damping 減衰係数 (2 * zeta * omega)
   * @param {number} maxOffset ソフトクランプ上限
   */
  constructor(stiffness, damping, maxOffset = 1.0) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.maxOffset = maxOffset;
    this.position = 0;
    this.velocity = 0;
  }

  /**
   * セミインプリシット・オイラー法で1ステップ進める
   * @param {number} dt 秒（十分小さいこと）
   * @param {number} target 目標平衡位置
   * @param {number} externalAccel 外部慣性加速度
   * @returns {number}
   */
  step(dt, target, externalAccel) {
    const force = (target - this.position) * this.stiffness - this.velocity * this.damping + externalAccel;
    this.velocity += force * dt;
    this.position += this.velocity * dt;

    // 数値安全ガード（極端な入力による発散防止）
    if (!Number.isFinite(this.position) || !Number.isFinite(this.velocity)) {
      this.position = 0;
      this.velocity = 0;
      return 0;
    }

    // 速度の安全クランプ
    const maxVel = this.maxOffset * 18.0;
    if (this.velocity > maxVel) this.velocity = maxVel;
    else if (this.velocity < -maxVel) this.velocity = -maxVel;

    return softClamp(this.position, this.maxOffset);
  }

  reset() {
    this.position = 0;
    this.velocity = 0;
  }
}

/**
 * 髪・服揺れの3系統物理シミュレータ
 */
export class SwayPhysicsSystem {
  constructor() {
    // 左右でわずかに固有振動数をずらし、機械的な完全対称感を防ぐ
    // 1枚絵ワープでゴム的な跳ね返り（揺れ過多）を避けるため減衰比 ζ ≈ 0.50〜0.55 に調整
    this.leftX = new SpringOscillator(40.0, 6.4, 1.0);
    this.leftY = new SpringOscillator(48.0, 7.2, 0.82);

    this.rightX = new SpringOscillator(36.0, 6.1, 1.0);
    this.rightY = new SpringOscillator(44.0, 6.9, 0.82);

    // 裾・後ろ髪はやや重めでゆっくり揺れる
    this.bottomX = new SpringOscillator(26.0, 5.4, 1.0);
    this.bottomY = new SpringOscillator(32.0, 6.2, 0.72);

    // 前フレームの頭部・呼吸状態（速度・加速度推定用）
    this._prevHeadRoll = 0;
    this._prevHeadRollVel = 0;
    this._prevHeadPitchY = 0;
    this._prevHeadPitchYVel = 0;
    this._prevBreath = 0;
    this._initialized = false;

    // 再利用出力オブジェクト（毎フレームのGC回避）
    this.state = {
      leftX: 0,
      leftY: 0,
      rightX: 0,
      rightY: 0,
      bottomX: 0,
      bottomY: 0,
    };
  }

  /**
   * 物理状態を初期化
   */
  reset() {
    this.leftX.reset();
    this.leftY.reset();
    this.rightX.reset();
    this.rightY.reset();
    this.bottomX.reset();
    this.bottomY.reset();

    this._prevHeadRoll = 0;
    this._prevHeadRollVel = 0;
    this._prevHeadPitchY = 0;
    this._prevHeadPitchYVel = 0;
    this._prevBreath = 0;
    this._initialized = false;

    this.state.leftX = 0;
    this.state.leftY = 0;
    this.state.rightX = 0;
    this.state.rightY = 0;
    this.state.bottomX = 0;
    this.state.bottomY = 0;
  }

  /**
   * 1フレーム分の物理演算を実行し、正規化揺れ量（概ね -1.0 ~ +1.0）を更新する
   *
   * @param {number} dt 経過時間(秒)
   * @param {Object} input
   * @param {number} input.time 累積モーション時間(秒)
   * @param {number} input.headRollNorm 頭部傾きの正規化値 (-1 ~ 1)
   * @param {number} input.headPitchYNorm 頭部上下の正規化値 (-1 ~ 1)
   * @param {number} input.breathNorm 呼吸の正規化値 (-1 ~ 1)
   * @param {number} input.windScale プリセット由来のそよ風係数 (0 ~ 1)
   * @param {number} input.swayIntensity ユーザー設定の揺れ強度 (0 ~ 1)
   */
  update(dt, input) {
    if (dt <= 0 || !Number.isFinite(dt)) {
      return this.state;
    }

    // タブ復帰時などの大きなdtを安全上限でクランプ
    const clampedDt = Math.min(dt, 0.05);

    const headRoll = input.headRollNorm;
    const headPitchY = input.headPitchYNorm;
    const breath = input.breathNorm;

    if (!this._initialized) {
      this._prevHeadRoll = headRoll;
      this._prevHeadPitchY = headPitchY;
      this._prevBreath = breath;
      this._initialized = true;
    }

    // 頭部傾き・頷き・呼吸の速度と加速度を推定（ローパス気味に安定化）
    const invDt = 1.0 / Math.max(clampedDt, 1e-4);
    const headRollVel = Math.max(-12, Math.min(12, (headRoll - this._prevHeadRoll) * invDt));
    const headRollAcc = Math.max(-40, Math.min(40, (headRollVel - this._prevHeadRollVel) * invDt));

    const headPitchYVel = Math.max(-12, Math.min(12, (headPitchY - this._prevHeadPitchY) * invDt));
    const headPitchYAcc = Math.max(-40, Math.min(40, (headPitchYVel - this._prevHeadPitchYVel) * invDt));

    const breathVel = Math.max(-6, Math.min(6, (breath - this._prevBreath) * invDt));

    this._prevHeadRoll = headRoll;
    this._prevHeadRollVel = headRollVel;
    this._prevHeadPitchY = headPitchY;
    this._prevHeadPitchYVel = headPitchYVel;
    this._prevBreath = breath;

    // 環境の微風（非周期的に見える多周波合成）
    const t = input.time;
    const windBase = input.windScale;
    const windLeftX = windBase * (0.28 * Math.sin(t * 1.15 + 0.3) + 0.14 * Math.sin(t * 2.45 + 1.1));
    const windRightX = windBase * (0.26 * Math.sin(t * 1.08 + 0.85) + 0.13 * Math.sin(t * 2.31 + 2.0));
    const windBottomX = windBase * (0.22 * Math.sin(t * 0.92 + 1.4) + 0.10 * Math.sin(t * 1.95 + 0.4));

    const windLeftY = windBase * (0.10 * Math.sin(t * 1.55 + 0.7));
    const windRightY = windBase * (0.10 * Math.sin(t * 1.48 + 1.9));
    const windBottomY = windBase * (0.08 * Math.sin(t * 1.22 + 0.2));

    // 重力による傾き追従（頭を右に傾けると髪も重力方向へ垂れ、逆方向へ慣性が働く）
    const targetLeftX = headRoll * 0.45 + windLeftX;
    const targetRightX = headRoll * 0.45 + windRightX;
    const targetBottomX = headRoll * 0.25 + windBottomX;

    // 縦方向の平衡位置（呼吸と頷きに少し遅れて追従）
    const targetLeftY = breath * 0.18 + headPitchY * 0.28 + windLeftY;
    const targetRightY = breath * 0.18 + headPitchY * 0.28 + windRightY;
    const targetBottomY = breath * 0.12 + headPitchY * 0.15 + windBottomY;

    // 慣性外力（頭が急動くと逆方向へ遅れて振れる・プリセット切替時の急跳ね抑制）
    const inertiaX = -headRollAcc * 0.30 - headRollVel * 0.95;
    const inertiaY = -headPitchYAcc * 0.26 - breathVel * 0.72;

    // サブステップで安定積分（最大 1/120s 刻み、最大4回）
    const subSteps = Math.max(1, Math.min(4, Math.ceil(clampedDt / (1 / 120))));
    const subDt = clampedDt / subSteps;

    let lx = 0;
    let ly = 0;
    let rx = 0;
    let ry = 0;
    let bx = 0;
    let by = 0;

    for (let s = 0; s < subSteps; s++) {
      lx = this.leftX.step(subDt, targetLeftX, inertiaX * 1.05);
      ly = this.leftY.step(subDt, targetLeftY, inertiaY * 0.95);

      rx = this.rightX.step(subDt, targetRightX, inertiaX * 0.98);
      ry = this.rightY.step(subDt, targetRightY, inertiaY * 1.02);

      bx = this.bottomX.step(subDt, targetBottomX, inertiaX * 0.65);
      by = this.bottomY.step(subDt, targetBottomY, inertiaY * 0.55);
    }

    // 振り子弧の幾何効果：横に大きく振れるとわずかに上に持ち上がる（-x^2）
    const arcLiftL = -lx * lx * 0.22;
    const arcLiftR = -rx * rx * 0.22;
    const arcLiftB = -bx * bx * 0.16;

    const gain = input.swayIntensity;
    this.state.leftX = lx * gain;
    this.state.leftY = (ly + arcLiftL) * gain;
    this.state.rightX = rx * gain;
    this.state.rightY = (ry + arcLiftR) * gain;
    this.state.bottomX = bx * gain;
    this.state.bottomY = (by + arcLiftB) * gain;

    return this.state;
  }
}
