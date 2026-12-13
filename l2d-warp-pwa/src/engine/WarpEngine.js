/**
 * l2d-warp-pwa — PixiJS v8 メッシュ変形・モーション・物理コアエンジン
 *
 * 【契約C】EngineAPI & MotionParams (docs/01_DATA_CONTRACTS.md v1.0.0) 完全準拠
 */

import {
  DEFAULT_MOTION_PARAMS,
  isValidPresetId,
  mergeMotionParams,
} from './constants.js';
import {
  deformMeshVertices,
  extractUniqueWireframeEdges,
} from './meshDeformer.js';
import { MotionController } from './motionController.js';
import { loadPixi } from './pixiLoader.js';
import { validateRiggedMeshData } from './rigValidator.js';

export class WarpEngine {
  constructor() {
    /** @type {any | null} */
    this._pixi = null;
    /** @type {any | null} */
    this._app = null;
    /** @type {HTMLElement | null} */
    this._container = null;
    /** @type {any | null} */
    this._sceneContainer = null;
    /** @type {any | null} */
    this._mesh = null;
    /** @type {any | null} */
    this._geometry = null;
    /** @type {any | null} */
    this._texture = null;
    /** @type {any | null} */
    this._wireframeGraphics = null;

    /** @type {import('./rigValidator.js').RiggedMeshData | null} */
    this._rig = null;
    /** @type {Uint32Array | null} */
    this._wireframeEdges = null;

    /** @type {import('./constants.js').MotionParams} */
    this._params = { ...DEFAULT_MOTION_PARAMS };
    this._motion = new MotionController();

    this._isInitialized = false;
    this._isDestroyed = false;
    this._isPlaying = true;

    // ビューポート（CSSピクセル単位）と現在の画像描画矩形
    this._viewWidth = 1;
    this._viewHeight = 1;
    this._renderRect = { x: 0, y: 0, width: 0, height: 0 };

    // Ticker用バインド関数
    this._onTick = this._handleTick.bind(this);
  }

  /**
   * 指定コンテナDOMへPixiJS Canvasを初期化してマウント
   * @param {HTMLElement} container
   * @param {{ backgroundAlpha?: number; pixi?: any; pixiUrl?: string }} [options]
   * @returns {Promise<void>}
   */
  async init(container, options = {}) {
    if (!container || !(container instanceof HTMLElement)) {
      throw new Error('[WarpEngine] init(container) requires a valid HTMLElement.');
    }

    if (this._isInitialized) {
      this.destroy();
    }

    this._isDestroyed = false;
    this._container = container;

    const PIXI = await loadPixi(options);
    if (this._isDestroyed) {
      return;
    }
    this._pixi = PIXI;

    const rect = container.getBoundingClientRect();
    const initialWidth = Math.max(1, Math.round(rect.width || container.clientWidth || 640));
    const initialHeight = Math.max(1, Math.round(rect.height || container.clientHeight || 480));
    this._viewWidth = initialWidth;
    this._viewHeight = initialHeight;

    const backgroundAlpha =
      typeof options.backgroundAlpha === 'number' && Number.isFinite(options.backgroundAlpha)
        ? Math.max(0, Math.min(1, options.backgroundAlpha))
        : 0;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const resolution = Math.min(dpr, 2);

    const app = new PIXI.Application();
    await app.init({
      width: initialWidth,
      height: initialHeight,
      backgroundAlpha,
      antialias: true,
      autoDensity: true,
      resolution,
      preference: 'webgl',
      powerPreference: 'high-performance',
    });

    if (this._isDestroyed) {
      app.destroy(true, { children: true, texture: true, textureSource: true });
      return;
    }

    this._app = app;

    // Canvas スタイルをコンテナにフィットさせる
    const canvas = app.canvas;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    // シーンコンテナ（レターボックス配置用）
    this._sceneContainer = new PIXI.Container();
    app.stage.addChild(this._sceneContainer);

    // デバッグワイヤフレーム描画用 Graphics（最前面）
    this._wireframeGraphics = new PIXI.Graphics();
    this._wireframeGraphics.visible = this._params.debugMeshWireframe;
    this._sceneContainer.addChild(this._wireframeGraphics);

    app.ticker.add(this._onTick);
    this._isInitialized = true;
    this._updateLayout();
  }

  /**
   * リサイズ済み画像Canvasと契約BのRiggedMeshDataをロード（既存テクスチャは自動解放）
   * @param {HTMLCanvasElement} sourceCanvas
   * @param {any} rig
   */
  loadRig(sourceCanvas, rig) {
    this._assertInitialized('loadRig');

    if (!sourceCanvas || typeof sourceCanvas.width !== 'number' || sourceCanvas.width <= 0) {
      throw new Error('[WarpEngine] loadRig requires a valid HTMLCanvasElement.');
    }

    const validatedRig = validateRiggedMeshData(rig);
    const PIXI = this._pixi;

    // 既存メッシュ・ジオメトリ・テクスチャを確実に解放（メモリリーク防止）
    this._disposeMeshAndTexture();

    // メッシュ専有の CanvasSource + Texture を生成（グローバルキャッシュ汚染を回避）
    const source = new PIXI.CanvasSource({
      resource: sourceCanvas,
      scaleMode: 'linear',
    });
    const texture = new PIXI.Texture({ source });

    this._texture = texture;
    this._rig = validatedRig;
    this._wireframeEdges = extractUniqueWireframeEdges(validatedRig.indices);

    // Geometry と Mesh 構築
    this._createMeshForCurrentRig();

    // モーションと物理履歴をリセットし、初期フレームを即描画反映（プリセットは維持）
    this._motion.reset();
    this._updateLayout();
    this._applyCurrentDeformation();
  }

  /**
   * ピン調整後にメッシュ/ウェイトのみ差し替える（テクスチャ再利用で高速更新）
   * @param {any} rig
   */
  updateRig(rig) {
    this._assertInitialized('updateRig');

    if (!this._texture) {
      throw new Error('[WarpEngine] updateRig() called before loadRig().');
    }

    const validatedRig = validateRiggedMeshData(rig);
    const prevRig = this._rig;
    this._rig = validatedRig;
    this._wireframeEdges = extractUniqueWireframeEdges(validatedRig.indices);

    const canReuseGeometry =
      this._geometry &&
      this._mesh &&
      prevRig &&
      prevRig.vertexCount === validatedRig.vertexCount &&
      prevRig.triangleCount === validatedRig.triangleCount &&
      this._geometry.positions.length === validatedRig.basePositions.length &&
      this._geometry.uvs.length === validatedRig.uvs.length &&
      this._geometry.indices.length === validatedRig.indices.length;

    if (canReuseGeometry) {
      // 同一トポロジの場合は既存バッファをインプレース更新（GPU再確保ゼロ）
      const posBuffer = this._geometry.getBuffer('aPosition');
      const uvBuffer = this._geometry.getBuffer('aUV');
      const idxBuffer = this._geometry.indexBuffer;

      this._geometry.positions.set(validatedRig.basePositions);
      this._geometry.uvs.set(validatedRig.uvs);
      this._geometry.indices.set(validatedRig.indices);

      if (posBuffer) posBuffer.update();
      if (uvBuffer) uvBuffer.update();
      if (idxBuffer) idxBuffer.update();
    } else {
      // 頂点数・三角形数が変化した場合はジオメトリのみ再構築（テクスチャは維持）
      this._disposeMeshOnly();
      this._createMeshForCurrentRig();
    }

    this._updateLayout();
    this._applyCurrentDeformation();
  }

  /**
   * モーションプリセット切替
   * @param {import('./constants.js').MotionPresetId} preset
   */
  setPreset(preset) {
    if (!isValidPresetId(preset)) {
      console.warn(`[WarpEngine] Unknown MotionPresetId "${preset}" ignored.`);
      return;
    }
    this._motion.setPreset(preset);
  }

  /**
   * パラメータの部分更新
   * @param {Partial<import('./constants.js').MotionParams>} partial
   */
  setParams(partial) {
    this._params = mergeMotionParams(this._params, partial);

    if (this._wireframeGraphics) {
      this._wireframeGraphics.visible = this._params.debugMeshWireframe;
      if (this._params.debugMeshWireframe) {
        this._drawWireframe();
      } else {
        this._wireframeGraphics.clear();
      }
    }
  }

  /**
   * 現在のパラメータ取得（防御的コピー）
   * @returns {import('./constants.js').MotionParams}
   */
  getParams() {
    return { ...this._params };
  }

  /**
   * 再生開始／再開
   */
  play() {
    this._isPlaying = true;
    if (this._app && this._app.ticker && !this._app.ticker.started) {
      this._app.ticker.start();
    }
  }

  /**
   * 一時停止
   */
  pause() {
    this._isPlaying = false;
  }

  /**
   * 手動で1回まばたきを発火（UIテストボタン等）
   */
  triggerBlink() {
    this._motion.triggerBlink();
  }

  /**
   * コンテナリサイズ追従
   * @param {number} width
   * @param {number} height
   */
  resize(width, height) {
    if (!this._isInitialized || !this._app) return;

    const rawW = Number(width);
    const rawH = Number(height);
    // 非表示状態 (0x0) や不正値によるレイアウト崩壊を防止
    if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW < 1 || rawH < 1) {
      return;
    }

    const w = Math.round(rawW);
    const h = Math.round(rawH);

    if (w === this._viewWidth && h === this._viewHeight) {
      return;
    }

    this._viewWidth = w;
    this._viewHeight = h;
    this._app.renderer.resize(w, h);
    this._updateLayout();
  }

  /**
   * 表示領域内での画像描画矩形（ピンオーバーレイUIの座標合わせ用）
   * @returns {{ x: number; y: number; width: number; height: number }}
   */
  getRenderRect() {
    return {
      x: this._renderRect.x,
      y: this._renderRect.y,
      width: this._renderRect.width,
      height: this._renderRect.height,
    };
  }

  /**
   * WebGLリソース・イベントの完全解放
   */
  destroy() {
    this._isDestroyed = true;
    this._isInitialized = false;

    if (this._app && this._app.ticker) {
      this._app.ticker.remove(this._onTick);
    }

    this._disposeMeshAndTexture();

    if (this._wireframeGraphics) {
      this._wireframeGraphics.destroy();
      this._wireframeGraphics = null;
    }

    if (this._sceneContainer) {
      this._sceneContainer.destroy({ children: false });
      this._sceneContainer = null;
    }

    if (this._app) {
      const canvas = this._app.canvas;
      this._app.destroy(true, {
        children: true,
        texture: true,
        textureSource: true,
      });
      if (canvas && canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
      this._app = null;
    }

    this._container = null;
    this._rig = null;
    this._wireframeEdges = null;
    this._renderRect = { x: 0, y: 0, width: 0, height: 0 };
  }

  // =========================================================================
  // 内部ヘルパーメソッド
  // =========================================================================

  /**
   * @param {string} methodName
   */
  _assertInitialized(methodName) {
    if (!this._isInitialized || !this._app || !this._pixi) {
      throw new Error(`[WarpEngine] ${methodName}() requires init() to be called first.`);
    }
  }

  /**
   * 現在の this._rig と this._texture から PixiJS MeshGeometry / Mesh を生成
   */
  _createMeshForCurrentRig() {
    const PIXI = this._pixi;
    const rig = this._rig;
    if (!PIXI || !rig || !this._texture || !this._sceneContainer) return;

    // basePositions を汚さないよう、描画用バッファは独立したコピーを確保
    const positions = new Float32Array(rig.basePositions);
    const uvs = new Float32Array(rig.uvs);
    const indices = new Uint32Array(rig.indices);

    const geometry = new PIXI.MeshGeometry({
      positions,
      uvs,
      indices,
      shrinkBuffersToFit: false,
    });
    // 毎フレーム頂点変形するため、頂点数に関わらず常にGPUバッファ直接更新経路を使う
    geometry.batchMode = 'no-batch';

    const mesh = new PIXI.Mesh({
      geometry,
      texture: this._texture,
    });

    // PixiJS v8 のデフォルトカリングで裏返らないよう両面描画を明示（CCW/CW揺らぎ耐性）
    if (mesh.state) {
      mesh.state.culling = false;
    }

    this._geometry = geometry;
    this._mesh = mesh;

    // ワイヤフレームの下（index 0）に配置
    this._sceneContainer.addChildAt(mesh, 0);
  }

  /**
   * Mesh と Geometry のみ破棄（テクスチャは残す）
   */
  _disposeMeshOnly() {
    const geom = this._geometry;
    this._geometry = null;

    if (this._mesh) {
      if (this._mesh.parent) {
        this._mesh.parent.removeChild(this._mesh);
      }
      this._mesh.destroy({
        texture: false,
        textureSource: false,
      });
      this._mesh = null;
    }

    // PixiJS v8 では MeshGeometry の GPU バッファも明示破棄してメモリリークを防止
    if (geom && !geom.destroyed) {
      geom.destroy(true);
    }
  }

  /**
   * Mesh・Geometry・Texture（CanvasSource含む）を完全解放
   */
  _disposeMeshAndTexture() {
    this._disposeMeshOnly();

    if (this._texture) {
      this._texture.destroy(true);
      this._texture = null;
    }

    if (this._wireframeGraphics) {
      this._wireframeGraphics.clear();
    }
  }

  /**
   * アスペクト比維持（レターボックス）でシーン配置と getRenderRect() を更新
   */
  _updateLayout() {
    if (!this._sceneContainer) return;

    if (!this._rig) {
      this._renderRect = { x: 0, y: 0, width: 0, height: 0 };
      return;
    }

    const imgW = this._rig.imageWidth;
    const imgH = this._rig.imageHeight;
    const scale = Math.min(this._viewWidth / imgW, this._viewHeight / imgH);

    const drawW = imgW * scale;
    const drawH = imgH * scale;
    const drawX = (this._viewWidth - drawW) * 0.5;
    const drawY = (this._viewHeight - drawH) * 0.5;

    this._sceneContainer.position.set(drawX, drawY);
    this._sceneContainer.scale.set(scale);

    this._renderRect = {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    };
  }

  /**
   * PixiJS Ticker 毎フレームコールバック
   * @param {any} ticker
   */
  _handleTick(ticker) {
    if (!this._isInitialized || !this._rig || !this._geometry) {
      return;
    }

    // 一時停止中・paused プリセット中は頂点再計算と GPU バッファ転送をスキップ
    if (!this._isPlaying || this._motion.preset === 'paused') {
      return;
    }

    // PixiJS v8 の ticker.deltaMS は前フレームからのミリ秒
    const dtSec = Math.min((ticker.deltaMS || 16.6667) * 0.001, 0.05);

    this._motion.update(dtSec, this._params, this._isPlaying);
    this._applyCurrentDeformation();
  }

  /**
   * 現在のモーション状態を頂点バッファへ反映し、GPUへアップロード
   */
  _applyCurrentDeformation() {
    if (!this._rig || !this._geometry) return;

    const positions = this._geometry.positions;
    deformMeshVertices(this._rig, this._motion.frame, positions);

    const posBuffer = this._geometry.getBuffer('aPosition');
    if (posBuffer) {
      posBuffer.update();
    }

    if (this._params.debugMeshWireframe && this._wireframeGraphics) {
      this._drawWireframe();
    }
  }

  /**
   * デバッグ用ワイヤフレームと主要ピボットの描画
   */
  _drawWireframe() {
    const g = this._wireframeGraphics;
    if (!g || !this._geometry || !this._wireframeEdges || !this._rig) return;

    const pos = this._geometry.positions;
    const edges = this._wireframeEdges;

    g.clear();

    // メッシュのエッジ線（1回のパス構築＋strokeで高速描画）
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i] * 2;
      const b = edges[i + 1] * 2;
      g.moveTo(pos[a], pos[a + 1]);
      g.lineTo(pos[b], pos[b + 1]);
    }
    g.stroke({ width: 1, color: 0x00e5ff, alpha: 0.42, pixelLine: true });

    // 参照ピボット（neck / chest / eyes / mouth）を小さく表示
    const pivots = this._rig.pivots;
    const r = Math.max(3, Math.min(this._rig.imageWidth, this._rig.imageHeight) * 0.006);

    g.circle(pivots.neck.x, pivots.neck.y, r).fill({ color: 0xffd54f, alpha: 0.9 });
    g.circle(pivots.chest.x, pivots.chest.y, r).fill({ color: 0x69f0ae, alpha: 0.9 });
    g.circle(pivots.leftEye.x, pivots.leftEye.y, r * 0.85).fill({ color: 0xff5252, alpha: 0.9 });
    g.circle(pivots.rightEye.x, pivots.rightEye.y, r * 0.85).fill({ color: 0xff5252, alpha: 0.9 });
    g.circle(pivots.mouth.x, pivots.mouth.y, r * 0.85).fill({ color: 0xff4081, alpha: 0.9 });
  }
}
