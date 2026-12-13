/**
 * l2d-warp-pwa — 共通モーションジェネレーター
 *
 * 呼吸・まばたき・口パク・頭部動作（傾げ/頷き）・物理揺れを統合し、
 * プリセット切替時に滑らかにクロスフェードしながら毎フレームの MotionFrameState を生成する。
 */

import {
  PRESET_PROFILES,
  clamp,
  lerp,
} from './constants.js';
import { SwayPhysicsSystem } from './physics.js';

const TWO_PI = Math.PI * 2;

/**
 * 0..1 に対するスムーズステップ
 * @param {number} t
 */
function smoothstep01(t) {
  const x = clamp(t, 0, 1, 0);
  return x * x * (3 - 2 * x);
}

export class MotionController {
  constructor() {
    /** @type {import('./constants.js').MotionPresetId} */
    this.preset = 'idle';

    // モーション内部クロック（秒）
    this.time = 0;
    this.breathPhase = 0;

    // プリセット切替の滑らか補間用プロファイル
    this._activeProfile = { ...PRESET_PROFILES.idle };

    // まばたき状態管理
    this._blinkTimer = 2.4;        // 次回まばたきまでのカウントダウン(秒)
    this._blinkElapsed = -1;       // >= 0 の間はまばたき進行中
    this._blinkDoublePending = false;
    this._blinkCloseDur = 0.075;   // 閉じる時間(秒)
    this._blinkHoldDur = 0.032;    // 閉じ保持時間(秒)
    this._blinkOpenDur = 0.135;    // 開く時間(秒)

    // 物理エンジン
    this.physics = new SwayPhysicsSystem();

    // 毎フレーム再利用する出力状態（ゼロアロケーション）
    this.frame = {
      /** 呼吸の正規化値 (-1.0 ~ +1.0, 正が吸気・胸上昇) */
      breath: 0,
      /** まばたき閉じ度 (0.0 = 全開, 1.0 = 全閉) */
      blink: 0,
      /** 口の開き度 (0.0 = 閉じ, 1.0 = 最大開き) */
      mouthOpen: 0,
      /** 口の横すぼめ係数 (-0.15 ~ +0.15) */
      mouthWidthMod: 0,
      /** 頭部ロール角（正規化 -1 ~ +1、右傾きが正） */
      headRollNorm: 0,
      /** 頭部上下シフト（正規化 -1 ~ +1、下が正＝頷き） */
      headPitchYNorm: 0,
      /** 頭部横シフト（正規化 -1 ~ +1、右が正） */
      headShiftXNorm: 0,
      /** 物理揺れ出力（正規化 -1 ~ +1） */
      swayLeftX: 0,
      swayLeftY: 0,
      swayRightX: 0,
      swayRightY: 0,
      swayBottomX: 0,
      swayBottomY: 0,
    };
  }

  /**
   * プリセット変更
   * @param {import('./constants.js').MotionPresetId} preset
   */
  setPreset(preset) {
    if (preset in PRESET_PROFILES) {
      this.preset = preset;
    }
  }

  /**
   * 手動で1回まばたきを発火（blinkRate === 0 でも実行する）
   */
  triggerBlink() {
    this._blinkElapsed = 0;
    this._blinkDoublePending = false;
  }

  /**
   * 内部状態リセット（別リグ読み込み時など）
   */
  reset() {
    this.time = 0;
    this.breathPhase = 0;
    this._activeProfile = { ...(PRESET_PROFILES[this.preset] || PRESET_PROFILES.idle) };
    this._blinkElapsed = -1;
    this._blinkDoublePending = false;
    this._blinkTimer = 2.0;
    this.physics.reset();

    this.frame.breath = 0;
    this.frame.blink = 0;
    this.frame.mouthOpen = 0;
    this.frame.mouthWidthMod = 0;
    this.frame.headRollNorm = 0;
    this.frame.headPitchYNorm = 0;
    this.frame.headShiftXNorm = 0;
    this.frame.swayLeftX = 0;
    this.frame.swayLeftY = 0;
    this.frame.swayRightX = 0;
    this.frame.swayRightY = 0;
    this.frame.swayBottomX = 0;
    this.frame.swayBottomY = 0;
  }

  /**
   * まばたき状態を進める
   * @param {number} dt 秒
   * @param {number} blinkRate 0..1
   * @returns {number} 0..1
   */
  _stepBlink(dt, blinkRate) {
    const totalDur = this._blinkCloseDur + this._blinkHoldDur + this._blinkOpenDur;

    if (this._blinkElapsed >= 0) {
      this._blinkElapsed += dt;
      const e = this._blinkElapsed;

      if (e < this._blinkCloseDur) {
        // 素早く閉じる（やや加速）
        const t = e / this._blinkCloseDur;
        return smoothstep01(Math.pow(t, 0.85));
      }
      if (e < this._blinkCloseDur + this._blinkHoldDur) {
        return 1.0;
      }
      if (e < totalDur) {
        // 柔らかく開く
        const t = (e - this._blinkCloseDur - this._blinkHoldDur) / this._blinkOpenDur;
        return 1.0 - smoothstep01(t);
      }

      // 1回のまばたき完了
      if (this._blinkDoublePending) {
        // ダブルブリンクの2回目へ短いインターバルなしで即移行
        this._blinkDoublePending = false;
        this._blinkElapsed = 0;
        return 0.05;
      }

      this._blinkElapsed = -1;
      this._scheduleNextBlink(blinkRate);
      return 0.0;
    }

    // 自動まばたき待機（blinkRate <= 0 なら自動発火しない）
    if (blinkRate > 0.001) {
      this._blinkTimer -= dt;
      if (this._blinkTimer <= 0) {
        this._blinkElapsed = 0;
        // 約14%の確率で自然な2回連続まばたき
        this._blinkDoublePending = Math.random() < 0.14;
      }
    }

    return 0.0;
  }

  /**
   * 次の自動まばたきまでの待機時間を設定
   * @param {number} blinkRate
   */
  _scheduleNextBlink(blinkRate) {
    const rate = clamp(blinkRate, 0.05, 1.0, 0.5);
    // blinkRate=0.5 で平均約 3.8秒、1.0 で平均約 2.1秒、0.1 で約 7.5秒
    const baseInterval = lerp(8.0, 1.8, Math.pow(rate, 0.72));
    const jitter = 0.65 + Math.random() * 0.75;
    this._blinkTimer = baseInterval * jitter;
  }

  /**
   * 1フレーム更新
   * @param {number} rawDt 実経過時間(秒)
   * @param {import('./constants.js').MotionParams} params
   * @param {boolean} isPlaying
   * @returns {MotionController['frame']}
   */
  update(rawDt, params, isPlaying) {
    const safeDt = clamp(rawDt, 0, 0.05, 0);
    const targetProfile = PRESET_PROFILES[this.preset] || PRESET_PROFILES.idle;

    // 一時停止中または paused プリセット時は、モーション進行を停止（手動まばたきのみ任意動作させず静止を保つ）
    if (!isPlaying || this.preset === 'paused') {
      return this.frame;
    }

    // プリセットプロファイルを滑らかにクロスフェード（約0.25秒で追従）
    const blendAlpha = 1.0 - Math.exp(-safeDt * 6.5);
    const ap = this._activeProfile;
    ap.breathScale = lerp(ap.breathScale, targetProfile.breathScale, blendAlpha);
    ap.breathFreqHz = lerp(ap.breathFreqHz, targetProfile.breathFreqHz, blendAlpha);
    ap.headRollScale = lerp(ap.headRollScale, targetProfile.headRollScale, blendAlpha);
    ap.headNodScale = lerp(ap.headNodScale, targetProfile.headNodScale, blendAlpha);
    ap.headShiftScale = lerp(ap.headShiftScale, targetProfile.headShiftScale, blendAlpha);
    ap.nodPulseScale = lerp(ap.nodPulseScale, targetProfile.nodPulseScale, blendAlpha);
    ap.talkAutoLevel = lerp(ap.talkAutoLevel, targetProfile.talkAutoLevel, blendAlpha);
    ap.swayWindScale = lerp(ap.swayWindScale, targetProfile.swayWindScale, blendAlpha);
    ap.timeScale = lerp(ap.timeScale, targetProfile.timeScale, blendAlpha);

    const speed = clamp(params.speed, 0.5, 1.5, 1.0);
    const dt = safeDt * speed * Math.max(0.1, ap.timeScale);
    this.time += dt;
    this.breathPhase += dt * ap.breathFreqHz * TWO_PI;

    const t = this.time;

    // 1. 呼吸（吸気と吐気の自然な非対称波形）
    const rawBreath =
      0.78 * Math.sin(this.breathPhase) -
      0.18 * Math.sin(this.breathPhase * 2.0 - 0.35) +
      0.06 * Math.sin(this.breathPhase * 0.5 + 0.9);
    const breath = clamp(rawBreath, -1.0, 1.0, 0) * params.breathIntensity * ap.breathScale;

    // 2. まばたき（速度は実時間ベースで自然な瞬き長を維持）
    const blink = this._stepBlink(safeDt, params.blinkRate);

    // 3. 頭部動作（首傾げ・微揺らぎ・頷きパルス）
    const headIntensity = params.headMotion;

    // 緩やかな首傾げ（複数低周波の合成で単調な往復を避ける）
    const baseRoll =
      0.62 * Math.sin(t * 0.78 + 0.2) +
      0.28 * Math.sin(t * 1.37 + 1.85) +
      0.10 * Math.sin(t * 0.41 + 3.1);

    // 緩やかな横スウェイ
    const baseShiftX =
      0.65 * Math.sin(t * 0.64 + 1.1) +
      0.35 * Math.sin(t * 1.18 + 2.4);

    // 頷き（nodプリセット時は「うん、うん」と2連頷き→小休止のリズム）
    const nodCycle = (t * 0.42) % 1.0; // 約2.4秒周期
    let nodPulse = 0;
    if (nodCycle < 0.28) {
      // 1回目の頷き（深め）
      const p = nodCycle / 0.28;
      nodPulse = Math.sin(p * Math.PI);
      nodPulse = nodPulse * nodPulse * 0.95;
    } else if (nodCycle >= 0.32 && nodCycle < 0.56) {
      // 2回目の軽い頷き
      const p = (nodCycle - 0.32) / 0.24;
      nodPulse = Math.sin(p * Math.PI);
      nodPulse = nodPulse * nodPulse * 0.58;
    }

    // 待機/会話時の緩やかな上下動＋呼吸連動
    const ambientPitchY =
      0.42 * Math.sin(t * 1.15 + 0.6) +
      0.22 * Math.sin(t * 2.15 + 1.9);

    const headRollNorm = clamp(baseRoll * ap.headRollScale * headIntensity, -1, 1, 0);
    const headShiftXNorm = clamp(baseShiftX * ap.headShiftScale * headIntensity, -1, 1, 0);
    const headPitchYNorm = clamp(
      (ambientPitchY * ap.headNodScale + nodPulse * ap.nodPulseScale) * headIntensity -
        breath * 0.16,
      -1,
      1,
      0
    );

    // 4. 口パク（talkプリセット時は自動会話リズム、それ以外も mouthTalkLevel > 0 で連動可能）
    // 音節リズム＋息継ぎのポーズ（フレーズ包絡線）
    const phraseGate = smoothstep01((Math.sin(t * 1.45) + 0.55) * 1.15);
    const syllableWave =
      0.52 +
      0.32 * Math.sin(t * 11.5) +
      0.22 * Math.sin(t * 17.3 + 1.1) +
      0.14 * Math.sin(t * 6.8 + 2.4);
    const autoTalkWave = clamp(syllableWave, 0, 1, 0) * phraseGate;

    // 契約C準拠: talk時は自動、mouthTalkLevelが設定されていればそちらを尊重・加算
    let effectiveTalkLevel = ap.talkAutoLevel;
    if (params.mouthTalkLevel > 0.001) {
      // talk時はスライダーで強弱上書き、非talk時はスライダー値で発話テスト
      effectiveTalkLevel = ap.talkAutoLevel > 0.05
        ? lerp(ap.talkAutoLevel * 0.35, 1.0, params.mouthTalkLevel)
        : params.mouthTalkLevel;
    }
    const mouthOpen = clamp(autoTalkWave * effectiveTalkLevel, 0, 1, 0);
    // 発話中に口幅をわずかに変化させて「あ・い・う・お」感を出す
    const mouthWidthMod = mouthOpen * 0.14 * Math.sin(t * 7.9 + 0.7);

    // 5. 物理演算（髪・服揺れ）
    const sway = this.physics.update(dt, {
      time: t,
      headRollNorm,
      headPitchYNorm,
      breathNorm: breath,
      windScale: ap.swayWindScale,
      swayIntensity: params.swayIntensity,
    });

    // 出力へ書き込み
    this.frame.breath = breath;
    this.frame.blink = blink;
    this.frame.mouthOpen = mouthOpen;
    this.frame.mouthWidthMod = mouthWidthMod;
    this.frame.headRollNorm = headRollNorm;
    this.frame.headPitchYNorm = headPitchYNorm;
    this.frame.headShiftXNorm = headShiftXNorm;
    this.frame.swayLeftX = sway.leftX;
    this.frame.swayLeftY = sway.leftY;
    this.frame.swayRightX = sway.rightX;
    this.frame.swayRightY = sway.rightY;
    this.frame.swayBottomX = sway.bottomX;
    this.frame.swayBottomY = sway.bottomY;

    return this.frame;
  }
}
