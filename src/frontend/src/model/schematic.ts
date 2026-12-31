// Schematic parts (Phase 3 step 6): system components the model draws as
// symbols, at positions estimated from the AC's service tables, rather than
// modelled from drawings. The build marks their objects with
// `userData.schematic` (glTF extras), so the viewer can say so.
import type { Object3D } from 'three'
import { gltfName } from './nodeId.ts'

/** The node IDs whose objects the model marks as schematic. */
export function findSchematic(
  root: Object3D,
  isNodeId: (id: string) => boolean,
): Set<string> {
  const ids = new Set<string>()
  root.traverse((object) => {
    const name = gltfName(object)
    if (object.userData.schematic === true && isNodeId(name)) ids.add(name)
  })
  return ids
}
