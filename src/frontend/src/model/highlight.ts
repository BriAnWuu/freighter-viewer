// Hover and selection highlight: an emissive tint on each mesh's own copy of
// its material. The GLB shares five materials across all meshes, so tinting
// the originals would light up every part that shares one.
import { Color, Mesh, type Material, type Object3D } from 'three'
import { gltfName } from './nodeId.ts'

export type HighlightLevel = 'none' | 'hovered' | 'selected'

const TINT = new Color('#1f6feb')
const INTENSITY: Record<HighlightLevel, number> = {
  none: 0,
  hovered: 0.25,
  selected: 0.55,
}

interface Emissive extends Material {
  emissive: Color
  emissiveIntensity: number
}

function hasEmissive(material: Material): material is Emissive {
  return 'emissive' in material && material.emissive instanceof Color
}

/** Gives every mesh its own material, once, remembering the original emissive. */
export function ownMaterials(root: Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh) || object.userData.ownMaterial) return
    const own = (m: Material) => {
      const copy = m.clone()
      if (hasEmissive(copy)) {
        copy.userData.baseEmissive = copy.emissive.clone()
        copy.userData.baseIntensity = copy.emissiveIntensity
      }
      return copy
    }
    object.material = Array.isArray(object.material)
      ? object.material.map(own)
      : own(object.material)
    object.userData.ownMaterial = true
  })
}

/** Every node ID on the object's path to the root, nearest first. */
export function nodeIdsAbove(
  object: Object3D,
  isNodeId: (id: string) => boolean,
): string[] {
  const out: string[] = []
  for (let o: Object3D | null = object; o; o = o.parent) {
    const name = gltfName(o)
    if (isNodeId(name)) out.push(name)
  }
  return out
}

/**
 * Tints each mesh by the strongest level of any node above it. Pass the
 * selected and hovered nodes with their descendants (`lookups.subtree`), so
 * selecting a system lights its assemblies, and selecting the fuselage
 * lights the fairing nested under it.
 */
export function applyHighlight(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  selected: ReadonlySet<string>,
  hovered: ReadonlySet<string>,
): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh) || !object.userData.ownMaterial) return
    const ids = nodeIdsAbove(object, isNodeId)
    const level: HighlightLevel = ids.some((id) => selected.has(id))
      ? 'selected'
      : ids.some((id) => hovered.has(id))
        ? 'hovered'
        : 'none'
    const materials: Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material]
    for (const material of materials) {
      if (!hasEmissive(material)) continue
      if (level === 'none') {
        material.emissive.copy(material.userData.baseEmissive as Color)
        material.emissiveIntensity = material.userData.baseIntensity as number
      } else {
        material.emissive.copy(TINT)
        material.emissiveIntensity = INTENSITY[level]
      }
    }
    object.userData.highlight = level
  })
}
