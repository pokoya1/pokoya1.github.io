/**
 * @fileoverview Parent-child scene graph construction, topological ordering,
 * and affine matrix / opacity propagation.
 */

import { clamp, composeLocalMat2D, multiplyMat2D } from "../core/math2d.js";
import { MIN_SCALE } from "../core/types.js";

export class SceneGraph {
  /**
   * @param {import("../core/types.js").NodeDef[]} nodes
   */
  constructor(nodes) {
    /** @type {Map<string, import("../core/types.js").NodeDef>} */
    this._nodeById = new Map();
    /** @type {Map<string, string[]>} */
    this._childrenById = new Map();
    /** @type {string[]} */
    this._roots = [];

    for (const node of nodes) {
      this._nodeById.set(node.id, node);
      this._childrenById.set(node.id, []);
    }

    for (const node of nodes) {
      if (node.parent === null) {
        this._roots.push(node.id);
      } else {
        const siblings = this._childrenById.get(node.parent);
        if (!siblings) {
          throw new Error(`SceneGraph: unknown parent '${node.parent}' for node '${node.id}'`);
        }
        siblings.push(node.id);
      }
    }

    /** @type {import("../core/types.js").NodeDef[]} */
    this.orderedNodes = this._buildTopologicalOrder();
  }

  /**
   * Build deterministic topological order (parents strictly before children).
   * @returns {import("../core/types.js").NodeDef[]}
   */
  _buildTopologicalOrder() {
    /** @type {import("../core/types.js").NodeDef[]} */
    const ordered = [];
    /** @type {string[]} */
    const queue = [...this._roots];

    let head = 0;
    while (head < queue.length) {
      const id = queue[head++];
      const node = this._nodeById.get(id);
      if (!node) continue;
      ordered.push(node);
      const children = this._childrenById.get(id) || [];
      for (const childId of children) {
        queue.push(childId);
      }
    }

    if (ordered.length !== this._nodeById.size) {
      throw new Error("SceneGraph: cycle or unreachable node detected during topological sort");
    }

    return ordered;
  }

  /**
   * @param {string} id
   * @returns {import("../core/types.js").NodeDef | undefined}
   */
  getNode(id) {
    return this._nodeById.get(id);
  }

  /**
   * Compute a single node's local matrix, world matrix, and inherited world opacity.
   *
   * @param {{ posX: number, posY: number, rotation: number, scaleX: number, scaleY: number, opacity: number }} localState
   * @param {{ x: number, y: number }} pivotPx
   * @param {import("../core/types.js").Mat2D | null} parentWorldMatrix
   * @param {number} parentWorldOpacity
   * @returns {{ localMatrix: import("../core/types.js").Mat2D, worldMatrix: import("../core/types.js").Mat2D, worldOpacity: number }}
   */
  computeNodeWorld(localState, pivotPx, parentWorldMatrix, parentWorldOpacity) {
    const sx = Math.max(localState.scaleX, MIN_SCALE);
    const sy = Math.max(localState.scaleY, MIN_SCALE);
    const localOpacity = clamp(localState.opacity, 0, 1);

    const localMatrix = composeLocalMat2D(
      localState.posX,
      localState.posY,
      localState.rotation,
      sx,
      sy,
      pivotPx.x,
      pivotPx.y
    );

    const worldMatrix = parentWorldMatrix
      ? multiplyMat2D(parentWorldMatrix, localMatrix)
      : localMatrix;

    const worldOpacity = parentWorldOpacity * localOpacity;

    return { localMatrix, worldMatrix, worldOpacity };
  }
}
