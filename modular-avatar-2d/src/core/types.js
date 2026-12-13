/**
 * @fileoverview Core data contract types for modular-avatar-2d (Phase 2 / Schema v1.0.0).
 * All types are part-agnostic and shared across Input, Compute, Render, and Loader layers.
 */

/**
 * 2D affine matrix in Y-down, pixel-unit space:
 * | a  c  tx |
 * | b  d  ty |
 * | 0  0   1 |
 *
 * @typedef {Object} Mat2D
 * @property {number} a
 * @property {number} b
 * @property {number} c
 * @property {number} d
 * @property {number} tx
 * @property {number} ty
 */

/**
 * @typedef {Object} ViewportPreset
 * @property {[number, number]} center
 * @property {number} viewHeight
 */

/**
 * @typedef {Object} FloatParameterDef
 * @property {string} id
 * @property {"float"} type
 * @property {number} min
 * @property {number} max
 * @property {number} default
 */

/**
 * @typedef {Object} EnumParameterDef
 * @property {string} id
 * @property {"enum"} type
 * @property {string[]} values
 * @property {string} default
 */

/**
 * @typedef {FloatParameterDef | EnumParameterDef} ParameterDef
 */

/**
 * @typedef {Object} AssetDef
 * @property {string} path
 */

/**
 * @typedef {Object} NodeTransform
 * @property {[number, number]} position
 * @property {number} rotation
 * @property {[number, number]} scale
 * @property {number} opacity
 */

/**
 * @typedef {Object} SingleRenderDef
 * @property {"single"} mode
 * @property {string} asset
 */

/**
 * @typedef {"linear" | "easeInCubic" | "easeOutCubic" | "easeInOutCubic" | "easeOutBack"} EasingName
 */

/**
 * @typedef {Object} TransitionLegDef
 * @property {number} [durationMs]
 * @property {EasingName} [easing]
 * @property {[number, number]} [fromOffset]
 * @property {[number, number]} [toOffset]
 * @property {number} [fromOpacity]
 * @property {number} [toOpacity]
 */

/**
 * @typedef {{ type: "instant" } | { type?: "easing", enter?: TransitionLegDef, exit?: TransitionLegDef }} SlotTransitionDef
 */

/**
 * @typedef {Object} SlotRenderDef
 * @property {"slot"} mode
 * @property {string} defaultSlot
 * @property {Record<string, string | null>} slots
 * @property {SlotTransitionDef} [transition]
 */

/**
 * @typedef {Object} NodeMeshDef
 * @property {number} cols
 * @property {number} rows
 * @property {[number, number, number, number]} [bounds]
 */

/**
 * @typedef {Object} NodeDef
 * @property {string} id
 * @property {string | null} parent
 * @property {number} zIndex
 * @property {NodeTransform} transform
 * @property {[number, number]} pivot
 * @property {SingleRenderDef | SlotRenderDef | null} render
 * @property {NodeMeshDef} [mesh]
 */

/**
 * @typedef {Object} BindingMap
 * @property {number} inMin
 * @property {number} inMax
 * @property {number} outMin
 * @property {number} outMax
 */

/**
 * @typedef {Object} BindingCase
 * @property {number} max
 * @property {string} value
 */

/**
 * @typedef {Object} BindingDef
 * @property {string} param
 * @property {string} target
 * @property {"position.x" | "position.y" | "rotation" | "scale.x" | "scale.y" | "opacity" | "mesh.perspectiveX" | "mesh.perspectiveY" | "mesh.swayX" | "mesh.swayY" | "slot"} property
 * @property {"set" | "add" | "multiply"} mode
 * @property {BindingMap} [map]
 * @property {BindingCase[]} [cases]
 * @property {boolean} [directMap]
 */

/**
 * @typedef {Object} SpringParams
 * @property {number} stiffness
 * @property {number} damping
 * @property {number} mass
 * @property {number} inputScale
 * @property {number} maxOutput
 */

/**
 * @typedef {Object} PhysicsDef
 * @property {string} id
 * @property {string} target
 * @property {"rotation" | "position.x" | "position.y" | "mesh.swayX" | "mesh.swayY"} property
 * @property {"parentVelocity"} source
 * @property {SpringParams} params
 */

/**
 * @typedef {Object} SineWaveControllerDef
 * @property {"sineWave"} type
 * @property {string} param
 * @property {number} periodSec
 * @property {number} min
 * @property {number} max
 * @property {number} [phaseDeg]
 */

/**
 * @typedef {Object} RandomPulseControllerDef
 * @property {"randomPulse"} type
 * @property {string} param
 * @property {number} minIntervalSec
 * @property {number} maxIntervalSec
 * @property {number} durationSec
 * @property {number} [seed]
 * @property {number} [base]
 * @property {number} [peak]
 */

/**
 * @typedef {SineWaveControllerDef | RandomPulseControllerDef} ControllerDef
 */

/**
 * @typedef {Object} ModelData
 * @property {string} schemaVersion
 * @property {{ name?: string, designUnit?: string }} [meta]
 * @property {{ default: string, presets: Record<string, ViewportPreset> }} viewports
 * @property {ParameterDef[]} parameters
 * @property {Record<string, AssetDef>} assets
 * @property {NodeDef[]} nodes
 * @property {BindingDef[]} bindings
 * @property {PhysicsDef[]} physics
 * @property {ControllerDef[]} controllers
 */

/**
 * @typedef {Object} LoadedAsset
 * @property {string} id
 * @property {string} url
 * @property {number} width
 * @property {number} height
 * @property {HTMLImageElement | ImageBitmap | null} image
 */

/**
 * @typedef {Object} RenderMeshData
 * @property {number} cols
 * @property {number} rows
 * @property {[number, number, number, number]} bounds
 * @property {boolean} hasDeformMesh
 * @property {number} vertexCount
 * @property {number} triangleCount
 * @property {Float32Array} uvs
 * @property {Uint32Array} indices
 * @property {Float32Array} deformedLocalVertices
 * @property {Float32Array} worldVertices
 * @property {{ perspectiveX: number, perspectiveY: number, swayX: number, swayY: number }} appliedParams
 */

/**
 * @typedef {Object} RenderItemTransitionState
 * @property {"steady" | "entering" | "exiting"} state
 * @property {[number, number]} offset
 * @property {number} g
 * @property {number} exitSeq
 */

/**
 * @typedef {Object} RenderItem
 * @property {string} key
 * @property {[string, "single"] | [string, "slot", string]} keyTuple
 * @property {string} nodeId
 * @property {number} zIndex
 * @property {string} assetId
 * @property {string | null} slotName
 * @property {number} width
 * @property {number} height
 * @property {Mat2D} worldMatrix
 * @property {number} opacity
 * @property {RenderMeshData} mesh
 * @property {RenderItemTransitionState} transition
 */

/**
 * @typedef {Object} ValidationIssue
 * @property {string} path
 * @property {string} message
 */

export const SUPPORTED_SCHEMA_VERSION = "1.0.0";

export const ALLOWED_TRANSFORM_PROPERTIES = Object.freeze([
  "position.x",
  "position.y",
  "rotation",
  "scale.x",
  "scale.y",
  "opacity",
]);

export const ALLOWED_MESH_PROPERTIES = Object.freeze([
  "mesh.perspectiveX",
  "mesh.perspectiveY",
  "mesh.swayX",
  "mesh.swayY",
]);

export const ALLOWED_NUMERIC_PROPERTIES = Object.freeze([
  ...ALLOWED_TRANSFORM_PROPERTIES,
  ...ALLOWED_MESH_PROPERTIES,
]);

export const ALLOWED_BINDING_PROPERTIES = Object.freeze([
  ...ALLOWED_NUMERIC_PROPERTIES,
  "slot",
]);

export const ALLOWED_PHYSICS_PROPERTIES = Object.freeze([
  "rotation",
  "position.x",
  "position.y",
  "mesh.swayX",
  "mesh.swayY",
]);

export const ALLOWED_MESH_PHYSICS_PROPERTIES = Object.freeze([
  "mesh.swayX",
  "mesh.swayY",
]);

export const ALLOWED_CONTROLLER_TYPES = Object.freeze([
  "sineWave",
  "randomPulse",
]);

export const ALLOWED_TRANSITION_TYPES = Object.freeze([
  "instant",
  "easing",
]);

export const ALLOWED_EASING_NAMES = Object.freeze([
  "linear",
  "easeInCubic",
  "easeOutCubic",
  "easeInOutCubic",
  "easeOutBack",
]);

export const MIN_SCALE = 0.01;
export const FIXED_PHYSICS_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;
export const MAX_PHYSICS_SUBSTEPS = 6;
export const MAX_MESH_GRID_DIVISIONS = 32;
export const MAX_MESH_PERSPECTIVE = 0.3;
export const MESH_SWAY_SAFETY_FACTOR = 0.35;
export const MIN_CONTROLLER_TIME_SEC = FIXED_PHYSICS_DT;
export const UINT32_MAX = 0xffffffff;
export const MAX_TRANSITION_DURATION_MS = 10000;
export const MAX_TRANSITION_OFFSET_PX = 4096;
export const TRANSITION_OFFSET_SAFETY_LIMIT_PX = 8192;
