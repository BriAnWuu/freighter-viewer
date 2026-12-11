import type { Intersection, Object3D } from 'three'
import { resolveNodeId } from './nodeId.ts'

/**
 * Pointer travel, in CSS pixels, beyond which a press-and-release is a drag
 * (orbit or pan), not a click, and leaves the selection alone.
 */
export const CLICK_SLOP = 5

/** True if the object and every ancestor are visible, i.e. it is drawn. */
export function isDrawn(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) {
    if (!o.visible) return false
  }
  return true
}

/**
 * The node under the pointer: the nearest drawn hit, resolved to its node
 * (ADR 0005). three's raycaster also hits hidden objects, such as the engine
 * variant the options leave out, which sits where the shown one is.
 */
export function pickNodeId(
  intersections: readonly Intersection[],
  isNodeId: (id: string) => boolean,
): string | null {
  const hit = intersections.find((i) => isDrawn(i.object))
  return hit ? resolveNodeId(hit.object, isNodeId) : null
}
