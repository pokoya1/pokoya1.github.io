/**
 * @fileoverview Model JSON loader, strict schema validator, and one-time image asset preloader.
 * All asset paths are resolved relative to the model.json URL (same-origin relative paths only).
 */

import {
  ModelValidationError,
  deepCloneJson,
  validateLoadedMeshBounds,
  validateLoadedSlotDimensions,
  validateModelSchema,
} from "../core/schemaValidator.js";

/**
 * Load an image element once and resolve with natural dimensions.
 * @param {string} url
 * @param {string} assetId
 * @returns {Promise<import("../core/types.js").LoadedAsset>}
 */
function loadImageAsset(url, assetId) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      if (!width || !height) {
        reject(
          new ModelValidationError([
            {
              path: `$.assets.${assetId}.path`,
              message: `loaded image has invalid dimensions (${width}x${height}) from '${url}'`,
            },
          ])
        );
        return;
      }
      resolve({ id: assetId, url, width, height, image: img });
    };
    img.onerror = () => {
      reject(
        new ModelValidationError([
          {
            path: `$.assets.${assetId}.path`,
            message: `failed to load image asset '${assetId}' from '${url}'`,
          },
        ])
      );
    };
    img.src = url;
  });
}

/**
 * Collect all non-null asset IDs referenced by any node in the model.
 * Null slot entries are intentionally skipped and never loaded.
 *
 * @param {import("../core/types.js").ModelData} model
 * @returns {Set<string>}
 */
function collectReferencedAssetIds(model) {
  /** @type {Set<string>} */
  const ids = new Set();
  for (const node of model.nodes) {
    if (!node.render) continue;
    if (node.render.mode === "single") {
      ids.add(node.render.asset);
    } else if (node.render.mode === "slot") {
      for (const assetId of Object.values(node.render.slots)) {
        if (assetId !== null) {
          ids.add(assetId);
        }
      }
    }
  }
  return ids;
}

/**
 * Validate raw model JSON object and preload all referenced image assets relative to `modelUrl`.
 * Rejects on any schema violation, image load failure, or slot dimension mismatch.
 *
 * @param {unknown} rawData
 * @param {string} modelUrl Absolute URL of model.json (used as base for asset path resolution)
 * @returns {Promise<{
 *   model: import("../core/types.js").ModelData,
 *   originalModel: import("../core/types.js").ModelData,
 *   modelUrl: string,
 *   assets: Map<string, import("../core/types.js").LoadedAsset>,
 *   assetDimensions: Map<string, { width: number, height: number }>
 * }>}
 */
export async function loadModelFromData(rawData, modelUrl) {
  // Validate the unmodified author JSON first
  validateModelSchema(rawData, modelUrl);

  // Preserve an immutable deep copy of the validated author JSON separately from runtime data
  const originalModel = /** @type {import("../core/types.js").ModelData} */ (deepCloneJson(rawData));
  const model = /** @type {import("../core/types.js").ModelData} */ (deepCloneJson(rawData));
  const referencedIds = collectReferencedAssetIds(model);

  /** @type {Promise<import("../core/types.js").LoadedAsset>[]} */
  const loadTasks = [];
  for (const assetId of referencedIds) {
    const assetDef = model.assets[assetId];
    const resolvedUrl = new URL(assetDef.path, modelUrl).href;
    loadTasks.push(loadImageAsset(resolvedUrl, assetId));
  }

  const loadedList = await Promise.all(loadTasks);

  /** @type {Map<string, import("../core/types.js").LoadedAsset>} */
  const assets = new Map();
  /** @type {Map<string, { width: number, height: number }>} */
  const assetDimensions = new Map();

  for (const loaded of loadedList) {
    assets.set(loaded.id, loaded);
    assetDimensions.set(loaded.id, { width: loaded.width, height: loaded.height });
  }

  // Post-load contract: all non-null slot images on the same node must share identical dimensions
  validateLoadedSlotDimensions(model, assets);

  // Post-load contract: mesh.bounds must lie strictly within loaded image bounds [0..W, 0..H]
  validateLoadedMeshBounds(model, assets);

  return { model, originalModel, modelUrl, assets, assetDimensions };
}

/**
 * Fetch, validate, and preload a model from a relative URL.
 *
 * @param {string} relativeModelUrl Relative path to model.json (e.g., "./assets/stage0-dummy/model.json")
 * @returns {Promise<{
 *   model: import("../core/types.js").ModelData,
 *   modelUrl: string,
 *   assets: Map<string, import("../core/types.js").LoadedAsset>,
 *   assetDimensions: Map<string, { width: number, height: number }>
 * }>}
 */
export async function loadModelFromUrl(relativeModelUrl) {
  if (typeof relativeModelUrl !== "string" || relativeModelUrl.length === 0) {
    throw new ModelValidationError([{ path: "$", message: "model URL must be a non-empty string" }]);
  }
  if (relativeModelUrl.startsWith("/")) {
    throw new ModelValidationError([
      { path: "$", message: `model URL '${relativeModelUrl}' must be a relative path (no leading '/')` },
    ]);
  }

  const modelUrl = new URL(relativeModelUrl, window.location.href).href;
  const response = await fetch(modelUrl);
  if (!response.ok) {
    throw new ModelValidationError([
      {
        path: "$",
        message: `failed to fetch model.json (${response.status} ${response.statusText}) from '${modelUrl}'`,
      },
    ]);
  }

  let rawData;
  try {
    rawData = await response.json();
  } catch (err) {
    throw new ModelValidationError([
      {
        path: "$",
        message: `invalid JSON syntax in '${modelUrl}': ${err instanceof Error ? err.message : String(err)}`,
      },
    ]);
  }

  return loadModelFromData(rawData, modelUrl);
}
