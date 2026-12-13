/**
 * @fileoverview PixiJS v8 WebGL flat-hierarchy renderer.
 * Rules enforced:
 * - Single root Container directly under app.stage; zero nested Containers.
 * - All drawable items are flat MeshSimple children of the single root Container,
 *   keyed by collision-free stable RenderItem key ([nodeId, "slot", slotId] or [nodeId, "single"]).
 * - Duplicate keys in the same frame throw an Error.
 * - Retired items removed from RenderList are detached and their MeshSimple + Geometry + GPU Buffers
 *   are immediately destroyed during the same render() sync while shared model textures remain cached
 *   until model swap or destroy().
 * - Compute-layer world matrices and draw order are applied verbatim.
 * - Viewport camera transform is applied purely at render projection time.
 */

import { Application, Container, ImageSource, MeshSimple, Texture } from "../../vendor/pixi.min.mjs";
import { RendererInterface } from "./rendererInterface.js";

/**
 * Count non-null active entries in a PixiJS v8 GCManagedHash (or null if unavailable).
 * @param {any} managedHash
 * @returns {number | null}
 */
function countManagedEntries(managedHash) {
  if (!managedHash || !managedHash.items || typeof managedHash.items !== "object") {
    return null;
  }
  let count = 0;
  for (const val of Object.values(managedHash.items)) {
    if (val) count++;
  }
  return count;
}

/**
 * Resolve stable serialized key for a RenderItem.
 * @param {import("../core/types.js").RenderItem} item
 * @returns {string}
 */
function resolveItemKey(item) {
  if (typeof item.key === "string" && item.key.length > 0) {
    return item.key;
  }
  if (item.slotName !== null && item.slotName !== undefined) {
    return JSON.stringify([item.nodeId, "slot", item.slotName]);
  }
  return JSON.stringify([item.nodeId, "single"]);
}

export class PixiRenderer extends RendererInterface {
  constructor() {
    super();
    /** @type {Application | null} */
    this._app = null;
    /** @type {Container | null} */
    this._rootContainer = null;
    /** @type {Map<string, Texture>} */
    this._textures = new Map();
    /** @type {Map<string, MeshSimple>} */
    this._meshes = new Map();
    /** @type {WeakMap<MeshSimple, number>} */
    this._meshIds = new WeakMap();
    /** @type {WeakMap<MeshSimple, string>} */
    this._meshKeyByInstance = new WeakMap();
    this._meshInstanceSeq = 0;
    this._meshCreationCount = 0;
    this._meshDestroyCount = 0;
    this._textureCreationCount = 0;
    /** @type {import("../core/types.js").ViewportPreset} */
    this._viewport = { center: [256, 256], viewHeight: 512 };
    this._width = 512;
    this._height = 512;
    this._resolution = 1;
  }

  /**
   * Initialize PixiJS v8 Application explicitly targeting the WebGL rendering path.
   * @param {HTMLElement} mountElement
   * @param {{ width?: number, height?: number, resolution?: number }} [options]
   */
  async init(mountElement, options = {}) {
    this._width = options.width ?? 512;
    this._height = options.height ?? 512;
    this._resolution = options.resolution ?? (window.devicePixelRatio || 1);

    const app = new Application();
    await app.init({
      preference: "webgl",
      width: this._width,
      height: this._height,
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: this._resolution,
      preserveDrawingBuffer: true,
    });

    // Engine owns its own update/render loop; stop Pixi's internal ticker
    app.ticker.stop();

    // Single flat root Container directly under stage (no parent-child node Containers)
    const rootContainer = new Container();
    rootContainer.label = "flat-root";
    app.stage.addChild(rootContainer);

    mountElement.innerHTML = "";
    mountElement.appendChild(app.canvas);

    this._app = app;
    this._rootContainer = rootContainer;

    // Render initial blank transparent frame
    this._app.renderer.render(this._app.stage);
  }

  /**
   * Safely detach and destroy a MeshSimple along with its owned Geometry and GPU Buffers,
   * while preserving shared model textures.
   * @param {MeshSimple} mesh
   */
  _destroyMesh(mesh) {
    if (!mesh) return;
    const geom = mesh.geometry;
    if (mesh.parent) {
      mesh.parent.removeChild(mesh);
    }
    mesh.destroy({ children: false, texture: false, textureSource: false });
    if (geom && geom.buffers !== null) {
      // PixiJS v8 Mesh.destroy() does not destroy Geometry or its GPU Buffers; destroy explicitly.
      geom.destroy(true);
    }
    this._meshDestroyCount++;
  }

  /**
   * Build Pixi Textures once from preloaded image assets.
   * @param {Map<string, import("../core/types.js").LoadedAsset>} assets
   */
  loadAssets(assets) {
    this.clearModel();

    for (const [assetId, loaded] of assets.entries()) {
      if (!loaded.image) continue;
      const source = new ImageSource({
        resource: loaded.image,
      });
      const texture = new Texture({ source });
      this._textures.set(assetId, texture);
      this._textureCreationCount++;
    }
  }

  /**
   * Clear all meshes (including Geometries and GPU Buffers) and model textures,
   * then render an empty transparent canvas.
   * Ensures failed model loads never leave partial or stale renders visible.
   */
  clearModel() {
    if (this._rootContainer) {
      this._rootContainer.removeChildren();
    }

    for (const mesh of this._meshes.values()) {
      this._destroyMesh(mesh);
    }
    this._meshes.clear();

    for (const texture of this._textures.values()) {
      texture.destroy(true);
    }
    this._textures.clear();

    if (this._app) {
      this._app.renderer.render(this._app.stage);
    }
  }

  /**
   * Set active viewport camera preset (render-only transform).
   * @param {import("../core/types.js").ViewportPreset} viewport
   */
  setViewport(viewport) {
    this._viewport = {
      center: [viewport.center[0], viewport.center[1]],
      viewHeight: viewport.viewHeight,
    };
  }

  /**
   * Compute current camera projection constants (model world px -> logical canvas px).
   * @returns {{ scale: number, tx: number, ty: number }}
   */
  getCameraTransform() {
    const scale = this._height / this._viewport.viewHeight;
    const tx = this._width * 0.5 - this._viewport.center[0] * scale;
    const ty = this._height * 0.5 - this._viewport.center[1] * scale;
    return { scale, tx, ty };
  }

  /**
   * Return the exact 2D affine camera matrix C (world px -> logical canvas px) applied by this renderer.
   * @returns {import("../core/types.js").Mat2D}
   */
  getCameraMatrix() {
    const { scale, tx, ty } = this.getCameraTransform();
    return { a: scale, b: 0, c: 0, d: scale, tx, ty };
  }

  /**
   * Return logical canvas dimensions and active Pixi resolution (DPR).
   * @returns {{ width: number, height: number, resolution: number }}
   */
  getLogicalSize() {
    return {
      width: this._width,
      height: this._height,
      resolution: this._resolution,
    };
  }

  /**
   * Resize logical canvas dimensions (and optionally resolution/DPR).
   * @param {number} width
   * @param {number} height
   * @param {number} [resolution]
   */
  resize(width, height, resolution) {
    if (!this._app) return;
    this._width = width;
    this._height = height;
    if (typeof resolution === "number" && Number.isFinite(resolution) && resolution > 0) {
      this._resolution = resolution;
    }
    this._app.renderer.resize(this._width, this._height, this._resolution);
    this._app.renderer.render(this._app.stage);
  }

  /**
   * Attach a topmost overlay display object directly on app.stage (separate from flat-root).
   * Never pollutes model render list or flat-root hierarchy.
   * @param {any} displayObject
   */
  attachOverlayObject(displayObject) {
    if (!this._app || !displayObject) return;
    if (displayObject.parent !== this._app.stage) {
      this._app.stage.addChild(displayObject);
    } else {
      this._app.stage.setChildIndex(displayObject, this._app.stage.children.length - 1);
    }
    this._app.renderer.render(this._app.stage);
  }

  /**
   * Detach an overlay display object from app.stage without touching flat-root.
   * @param {any} displayObject
   */
  detachOverlayObject(displayObject) {
    if (!this._app || !displayObject) return;
    if (displayObject.parent === this._app.stage) {
      this._app.stage.removeChild(displayObject);
      this._app.renderer.render(this._app.stage);
    }
  }

  /**
   * Re-render current Pixi stage immediately (e.g. after gizmo overlay redraw).
   */
  requestRender() {
    if (this._app) {
      this._app.renderer.render(this._app.stage);
    }
  }

  /**
   * Project a world-space coordinate to logical canvas pixel coordinates using current viewport.
   * @param {number} wx
   * @param {number} wy
   * @returns {{ x: number, y: number }}
   */
  projectWorldToScreen(wx, wy) {
    const { scale, tx, ty } = this.getCameraTransform();
    return {
      x: wx * scale + tx,
      y: wy * scale + ty,
    };
  }

  /**
   * Render sorted RenderItem[] into the single flat root Container.
   * - Reuses MeshSimple instances by stable RenderItem key.
   * - Throws an Error on duplicate RenderItem keys within the same frame.
   * - Detaches and disposes retired meshes (and their Geometry/GPU Buffers) in the same sync.
   * - Applies world+camera vertices with identity Pixi node transform (no double transformation).
   *
   * @param {import("../core/types.js").RenderItem[]} renderItems
   */
  render(renderItems) {
    if (!this._app || !this._rootContainer) return;

    const { scale: camScale, tx: camTx, ty: camTy } = this.getCameraTransform();
    /** @type {Set<string>} */
    const activeKeys = new Set();
    /** @type {MeshSimple[]} */
    const orderedMeshes = [];

    for (const item of renderItems) {
      const itemKey = resolveItemKey(item);
      if (activeKeys.has(itemKey)) {
        throw new Error(`PixiRenderer: duplicate RenderItem key in same frame: ${itemKey}`);
      }
      activeKeys.add(itemKey);

      const texture = this._textures.get(item.assetId);
      if (!texture || !item.mesh) continue;

      const srcVerts = item.mesh.worldVertices;
      let mesh = this._meshes.get(itemKey);
      if (!mesh || mesh.vertices.length !== srcVerts.length) {
        if (mesh) {
          this._destroyMesh(mesh);
        }
        mesh = new MeshSimple({
          texture,
          vertices: new Float32Array(srcVerts.length),
          uvs: new Float32Array(item.mesh.uvs),
          indices: new Uint32Array(item.mesh.indices),
        });
        mesh.label = item.nodeId;
        this._meshIds.set(mesh, ++this._meshInstanceSeq);
        this._meshKeyByInstance.set(mesh, itemKey);
        this._meshes.set(itemKey, mesh);
        this._meshCreationCount++;
      } else if (mesh.texture !== texture) {
        mesh.texture = texture;
      }

      mesh.alpha = item.opacity;

      // Project compute-layer world vertices through render-layer camera transform in-place
      const dstVerts = mesh.vertices;
      for (let i = 0; i < srcVerts.length; i += 2) {
        dstVerts[i] = srcVerts[i] * camScale + camTx;
        dstVerts[i + 1] = srcVerts[i + 1] * camScale + camTy;
      }

      orderedMeshes.push(mesh);
    }

    // Remove and dispose retired meshes (and their Geometry/GPU Buffers) in the same sync
    for (const [key, mesh] of this._meshes.entries()) {
      if (!activeKeys.has(key)) {
        this._meshes.delete(key);
        this._destroyMesh(mesh);
      }
    }

    // Defensive cleanup: remove any stale child on rootContainer not in activeKeys
    const activeMeshSet = new Set(orderedMeshes);
    for (let i = this._rootContainer.children.length - 1; i >= 0; i--) {
      const child = this._rootContainer.children[i];
      if (!activeMeshSet.has(/** @type {MeshSimple} */ (child))) {
        this._rootContainer.removeChildAt(i);
      }
    }

    // Enforce exact RenderItem draw order as direct flat children of rootContainer
    for (let i = 0; i < orderedMeshes.length; i++) {
      const mesh = orderedMeshes[i];
      if (mesh.parent !== this._rootContainer) {
        this._rootContainer.addChildAt(mesh, i);
      } else if (this._rootContainer.getChildIndex(mesh) !== i) {
        this._rootContainer.setChildIndex(mesh, i);
      }
    }

    this._app.renderer.render(this._app.stage);
  }

  /**
   * Read an RGBA pixel [r, g, b, a] at logical canvas coordinate (x, y) from the WebGL framebuffer.
   *
   * @param {number} x
   * @param {number} y
   * @returns {[number, number, number, number]}
   */
  readPixelRGBA(x, y) {
    if (!this._app) return [0, 0, 0, 0];
    const canvas = this._app.canvas;
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return [0, 0, 0, 0];

    const px = Math.round(x * this._resolution);
    const py = Math.round(y * this._resolution);
    const glY = canvas.height - 1 - py;

    if (px < 0 || px >= canvas.width || glY < 0 || glY >= canvas.height) {
      return [0, 0, 0, 0];
    }

    const buf = new Uint8Array(4);
    gl.readPixels(px, glY, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    return [buf[0], buf[1], buf[2], buf[3]];
  }

  /**
   * Read the entire RGBA framebuffer (top-to-bottom row order) for full-frame comparison.
   * @returns {{ width: number, height: number, data: Uint8Array }}
   */
  readFramePixels() {
    if (!this._app) return { width: 0, height: 0, data: new Uint8Array(0) };
    const canvas = this._app.canvas;
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (!gl) return { width: 0, height: 0, data: new Uint8Array(0) };

    const w = canvas.width;
    const h = canvas.height;
    const raw = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);

    // Flip Y to top-to-bottom image order
    const flipped = new Uint8Array(w * h * 4);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcOffset = (h - 1 - y) * rowBytes;
      const dstOffset = y * rowBytes;
      flipped.set(raw.subarray(srcOffset, srcOffset + rowBytes), dstOffset);
    }
    return { width: w, height: h, data: flipped };
  }

  /**
   * Inspect Pixi scene hierarchy and renderer state (P1/P4/P12/P13/P17 verification).
   */
  getSceneStructure() {
    if (!this._app || !this._rootContainer) {
      return null;
    }
    const children = this._rootContainer.children;
    const nestedChildrenCount = children.reduce((sum, c) => sum + c.children.length, 0);
    return {
      rendererName: this._app.renderer.name,
      rendererType: this._app.renderer.type,
      canvasWidth: this._app.canvas.width,
      canvasHeight: this._app.canvas.height,
      logicalWidth: this._width,
      logicalHeight: this._height,
      resolution: this._resolution,
      stageChildCount: this._app.stage.children.length,
      overlayChildCount: Math.max(0, this._app.stage.children.length - 1),
      rootLabel: this._rootContainer.label,
      flatChildIds: children.map((c) => c.label),
      flatChildKeys: children.map((c) => this._meshKeyByInstance.get(/** @type {MeshSimple} */ (c)) ?? c.label),
      modelRootIsFlat:
        this._app.stage.children[0] === this._rootContainer &&
        children.every((c) => c.parent === this._rootContainer) &&
        nestedChildrenCount === 0,
      allDirectChildrenOfSingleRoot:
        this._app.stage.children.length === 1 &&
        this._app.stage.children[0] === this._rootContainer &&
        children.every((c) => c.parent === this._rootContainer) &&
        nestedChildrenCount === 0,
      nestedChildrenCount,
      liveMeshCount: this._meshes.size,
      loadedTextureCount: this._textures.size,
      meshCreationCount: this._meshCreationCount,
      meshDestroyCount: this._meshDestroyCount,
      textureCreationCount: this._textureCreationCount,
    };
  }

  /**
   * Inspect GPU/Pixi resource counts and WebGL context diagnostics (P13b & environment reporting).
   */
  getResourceStats() {
    if (!this._app) return null;
    const r = /** @type {any} */ (this._app.renderer);
    const canvas = this._app.canvas;
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");

    let webglInfo = null;
    let glError = null;
    if (gl) {
      glError = gl.getError();
      const dbg = gl.getExtension("WEBGL_debug_renderer_info");
      webglInfo = {
        version: gl.getParameter(gl.VERSION),
        shadingLanguageVersion: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
        vendor: gl.getParameter(gl.VENDOR),
        renderer: gl.getParameter(gl.RENDERER),
        unmaskedVendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
        unmaskedRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : null,
      };
    }

    return {
      liveMeshCount: this._meshes.size,
      rootChildCount: this._rootContainer ? this._rootContainer.children.length : 0,
      loadedTextureCount: this._textures.size,
      meshCreationCount: this._meshCreationCount,
      meshDestroyCount: this._meshDestroyCount,
      textureCreationCount: this._textureCreationCount,
      pixiManagedBuffers: countManagedEntries(r.buffer && r.buffer._managedBuffers),
      pixiManagedGeometries: countManagedEntries(r.geometry && r.geometry._managedGeometries),
      pixiManagedTextures: countManagedEntries(r.texture && r.texture._managedTextures),
      glError,
      webglInfo,
    };
  }

  /**
   * Inspect live MeshSimple instance, buffers, texture, meshId, and local transform.
   * Accepts an exact RenderItem key string, a keyTuple array, or a legacy nodeId string.
   * @param {string | [string, "single"] | [string, "slot", string]} idOrKey
   */
  getMeshDebugInfo(idOrKey) {
    /** @type {string | null} */
    let resolvedKey = null;
    /** @type {MeshSimple | undefined} */
    let mesh;

    if (Array.isArray(idOrKey)) {
      resolvedKey = JSON.stringify(idOrKey);
      mesh = this._meshes.get(resolvedKey);
    } else if (typeof idOrKey === "string") {
      if (this._meshes.has(idOrKey)) {
        resolvedKey = idOrKey;
        mesh = this._meshes.get(idOrKey);
      } else {
        const singleKey = JSON.stringify([idOrKey, "single"]);
        if (this._meshes.has(singleKey)) {
          resolvedKey = singleKey;
          mesh = this._meshes.get(singleKey);
        } else {
          for (const [k, m] of this._meshes.entries()) {
            if (m.label === idOrKey) {
              resolvedKey = k;
              mesh = m;
              break;
            }
          }
        }
      }
    }

    if (!mesh) return null;
    const posBuffer = mesh.geometry.getBuffer("aPosition");
    const uvBuffer = mesh.geometry.getBuffer("aUV");
    const indexBuffer = mesh.geometry.indexBuffer;
    return {
      key: resolvedKey,
      meshId: this._meshIds.get(mesh) ?? null,
      mesh,
      texture: mesh.texture,
      alpha: mesh.alpha,
      posBuffer,
      uvBuffer,
      indexBuffer,
      positionData: posBuffer ? posBuffer.data : null,
      uvData: uvBuffer ? uvBuffer.data : null,
      indexData: indexBuffer ? indexBuffer.data : null,
      localTransformIsIdentity:
        mesh.x === 0 &&
        mesh.y === 0 &&
        mesh.rotation === 0 &&
        mesh.scale.x === 1 &&
        mesh.scale.y === 1 &&
        mesh.skew.x === 0 &&
        mesh.skew.y === 0 &&
        mesh.pivot.x === 0 &&
        mesh.pivot.y === 0,
    };
  }

  /**
   * @returns {HTMLCanvasElement | null}
   */
  getCanvas() {
    return this._app ? this._app.canvas : null;
  }

  destroy() {
    this.clearModel();
    if (this._app) {
      this._app.destroy(true, { children: true, texture: true, textureSource: true });
      this._app = null;
      this._rootContainer = null;
    }
  }
}
