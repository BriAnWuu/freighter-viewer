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
 *
 * With `prefer` (the filter's matches), the nearest drawn hit on a preferred
 * node wins over nearer ones, so a click reaches the landing gear through a
 * dimmed wing. With no preferred node under the pointer, the nearest drawn
 * hit is picked, dimmed or not.
 */
export function pickNodeId(
  intersections: readonly Intersection[],
  isNodeId: (id: string) => boolean,
  prefer?: (id: string) => boolean,
): string | null {
  const drawn = intersections.filter((i) => isDrawn(i.object))
  if (prefer) {
    for (const hit of drawn) {
      const id = resolveNodeId(hit.object, isNodeId)
      if (id !== null && prefer(id)) return id
    }
  }
  return drawn.length > 0 ? resolveNodeId(drawn[0].object, isNodeId) : null
}
