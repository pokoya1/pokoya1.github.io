/**
 * @fileoverview Abstract contract for the Render Layer.
 * Renderers accept only sorted RenderItem[] and viewport camera parameters;
 * they never mutate compute state, physics, or parameters.
 */

export class RendererInterface {
  /**
   * @param {HTMLElement} _mountElement
   * @param {{ width?: number, height?: number, resolution?: number }} [_options]
   */
  async init(_mountElement, _options) {
    throw new Error("RendererInterface.init() must be implemented by subclass");
  }

  /**
   * @param {Map<string, import("../core/types.js").LoadedAsset>} _assets
   */
  loadAssets(_assets) {
    throw new Error("RendererInterface.loadAssets() must be implemented by subclass");
  }

  clearModel() {
    throw new Error("RendererInterface.clearModel() must be implemented by subclass");
  }

  /**
   * @param {import("../core/types.js").ViewportPreset} _viewport
   */
  setViewport(_viewport) {
    throw new Error("RendererInterface.setViewport() must be implemented by subclass");
  }

  /**
   * @param {import("../core/types.js").RenderItem[]} _renderItems
   */
  render(_renderItems) {
    throw new Error("RendererInterface.render() must be implemented by subclass");
  }

  destroy() {
    throw new Error("RendererInterface.destroy() must be implemented by subclass");
  }
}
