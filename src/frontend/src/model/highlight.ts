// Hover and selection highlight: an emissive tint on each mesh's own copy of
// its material. The GLB shares five materials across all meshes, so tinting
// the originals would light up every part that shares one. The filter's
// dimming works on the same copies.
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
      copy.userData.baseOpacity = copy.opacity
      copy.userData.baseTransparent = copy.transparent
      copy.userData.baseDepthWrite = copy.depthWrite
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

/** Opacity of a part outside the filter: faint, but the outline still reads. */
export const DIM_OPACITY = 0.15

/**
 * Fades the meshes of nodes outside the filter, so the aircraft keeps its
 * shape while the matches stand out. A mesh belongs to its nearest node
 * (`nodeIdsAbove`), so dimming the fuselage leaves the windows nested in it
 * alone. Dimmed meshes stop writing depth, so what is behind them shows.
 * `isDimmed` returning false everywhere restores every material.
 */
export function applyDimming(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  isDimmed: (id: string) => boolean,
): void {
  root.traverse((object) => {
    if (!(object instanceof Mesh) || !object.userData.ownMaterial) return
    const owner = nodeIdsAbove(object, isNodeId)[0]
    const dimmed = owner !== undefined && isDimmed(owner)
    const materials: Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material]
    for (const material of materials) {
      const base = material.userData
      const transparent = dimmed || (base.baseTransparent as boolean)
      if (material.transparent !== transparent) {
        material.transparent = transparent
        material.needsUpdate = true
      }
      material.opacity = dimmed ? DIM_OPACITY : (base.baseOpacity as number)
      material.depthWrite = dimmed ? false : (base.baseDepthWrite as boolean)
    }
    object.userData.dimmed = dimmed
  })
}
