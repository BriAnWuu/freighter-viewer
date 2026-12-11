import type { Object3D } from 'three'

/**
 * The glTF name an object was exported with (ADR 0005 §1).
 *
 * GLTFLoader strips `.`, `/` and other characters from `object.name`
 * (`a330-200f.slats` becomes `a330-200fslats`) and keeps the original in
 * `userData.name`. Never look a node up by `object.name` alone.
 */
export function gltfName(object: Object3D): string {
  const original: unknown = object.userData.name
  return typeof original === 'string' ? original : object.name
}

/**
 * The node a hit object belongs to: the nearest object, itself included,
 * whose glTF name is a node ID (ADR 0005 §2). Part meshes are named
 * `<node-id>/<part>`, which is never an ID, so they resolve to their parent.
 * Returns null for an object with no node above it.
 */
export function resolveNodeId(
  object: Object3D | null,
  isNodeId: (id: string) => boolean,
): string | null {
  for (let o = object; o; o = o.parent) {
    const name = gltfName(o)
    if (isNodeId(name)) return name
  }
  return null
}
