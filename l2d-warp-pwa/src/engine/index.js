/**
 * l2d-warp-pwa — Phase 2C Engine Public Exports
 * 【契約C】EngineAPI & MotionParams エントリーポイント
 */

export { WarpEngine } from './WarpEngine.js';
export {
  DEFAULT_MOTION_PARAMS,
  MOTION_PRESET_IDS,
  PARAM_RANGES,
  PRESET_PROFILES,
  SAFE_DEFORM_LIMITS,
  mergeMotionParams,
  isValidPresetId,
} from './constants.js';
export { MotionController } from './motionController.js';
export { SwayPhysicsSystem } from './physics.js';
export { deformMeshVertices, extractUniqueWireframeEdges } from './meshDeformer.js';
export { validateRiggedMeshData, REQUIRED_WEIGHT_CHANNELS } from './rigValidator.js';
export { loadPixi, DEFAULT_PIXI_CDN_URL } from './pixiLoader.js';
