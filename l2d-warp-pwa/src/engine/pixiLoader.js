/**
 * l2d-warp-pwa — PixiJS v8 ESM ローダー
 *
 * 既定ではバージョン固定の jsDelivr CDN (pixi.js@8.x) から ESM を読み込む。
 * オフラインPWA化やテスト時には options.pixi または options.pixiUrl で差し替え可能。
 */

export const DEFAULT_PIXI_CDN_URL =
  'https://cdn.jsdelivr.net/npm/pixi.js@8.23.0/dist/pixi.min.mjs';

/** @type {Promise<any> | null} */
let cachedPixiPromise = null;

/**
 * PixiJS v8 モジュールを取得する
 * @param {{ pixi?: any; pixiUrl?: string }} [options]
 * @returns {Promise<any>}
 */
export async function loadPixi(options = {}) {
  if (options && options.pixi) {
    return options.pixi;
  }

  // グローバルに既に PixiJS v8 が読み込まれている場合は再利用
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.PIXI &&
    globalThis.PIXI.Application &&
    globalThis.PIXI.MeshGeometry
  ) {
    return globalThis.PIXI;
  }

  const targetUrl = (options && options.pixiUrl) || DEFAULT_PIXI_CDN_URL;

  // カスタムURLの場合はキャッシュせず直接ロード
  if (options && options.pixiUrl) {
    return import(targetUrl);
  }

  if (!cachedPixiPromise) {
    cachedPixiPromise = import(targetUrl).catch((err) => {
      cachedPixiPromise = null;
      throw new Error(
        `[WarpEngine] PixiJS v8 の読み込みに失敗しました (${targetUrl}): ${err?.message || err}`
      );
    });
  }

  return cachedPixiPromise;
}
