// Plain functions over a loaded model's scene graph, kept out of the React
// components so they can be tested without WebGL.
import { Box3, type Object3D } from 'three'
import { gltfName } from './nodeId.ts'

/** Where `pnpm assets` puts an aircraft's model (`public/models/<id>.glb`). */
export function modelUrl(aircraftId: string): string {
  return `${import.meta.env.BASE_URL}models/${aircraftId}.glb`
}

/**
 * Shows the objects of nodes in the current configuration and hides the rest
 * (ADR 0002: e.g. the engine variant that is not selected), then draws the
 * parts of only those nodes the user wants drawn (`isDrawn`: hide and
 * isolate).
 *
 * A node's own parts (`<node-id>/<part>`, ADR 0005) are hidden rather than
 * its object, because node objects nest: the nose-gear fairing sits inside
 * the fuselage's object, and isolating it must not hide it with the
 * fuselage. A node object that is itself a mesh has no separate parts, so it
 * is hidden whole, with any node nested in it.
 */
export function applyNodeVisibility(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  isShown: (id: string) => boolean,
  isDrawn: (id: string) => boolean = () => true,
): void {
  root.traverse((object) => {
    const id = gltfName(object)
    if (!isNodeId(id)) return
    const drawn = isDrawn(id)
    object.visible = isShown(id) && (drawn || !isMesh(object))
    for (const child of object.children) {
      if (!isNodeId(gltfName(child))) child.visible = drawn
    }
  })
}

const isMesh = (object: Object3D) => 'isMesh' in object && object.isMesh

/** Bounds of the visible meshes only, so a hidden engine variant is ignored. */
export function visibleBounds(root: Object3D): Box3 {
  root.updateWorldMatrix(true, true)
  const box = new Box3()
  root.traverseVisible((object) => {
    if ('isMesh' in object && object.isMesh) box.expandByObject(object, true)
  })
  return box
}
