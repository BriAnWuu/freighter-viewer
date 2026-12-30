// Section view (Phase 3 step 4): one clipping plane on the model's own
// materials (renderer local clipping), so the floor grid and the overlays are
// never cut. Cut faces read as a flat section colour: while a section is on,
// opaque materials draw their back faces too, in that colour.
import {
  Box3,
  Color,
  DoubleSide,
  Mesh,
  Plane,
  Vector3,
  type Intersection,
  type Material,
  type Object3D,
} from 'three'
import { nodeIdsAbove, ownMaterials } from './highlight.ts'

export type SectionPresetId =
  'fuselage-cross' | 'fuselage-long' | 'wing' | 'engine'

export interface SectionPreset {
  id: SectionPresetId
  label: string
  /**
   * What the value measures: `station` is metres aft of the nose (the plane
   * is across the fuselage, z = -value, and keeps what is aft of it); `x` is
   * metres left of the centreline (the plane is lengthwise and upright,
   * x = value, and keeps what is right of it, so the cut faces the left-hand
   * views).
   */
  measure: 'station' | 'x'
  /**
   * The node whose drawn bounds give the value's range, by its shared slug
   * (`<aircraft-id>.<slug>`).
   */
  extent: string
  /** Where on that range the preset starts: 0 (low end) to 1 (high end). */
  start: number
  /** The range is from the fuselage's side out, not across the node. */
  outboard?: boolean
}

export const SECTION_PRESETS: readonly SectionPreset[] = [
  {
    id: 'fuselage-cross',
    label: 'Fuselage cross-section',
    measure: 'station',
    extent: 'fuselage',
    start: 0.35,
  },
  {
    id: 'fuselage-long',
    label: 'Fuselage lengthwise',
    measure: 'x',
    extent: 'fuselage',
    start: 0.5,
  },
  {
    id: 'wing',
    label: 'Wing',
    measure: 'x',
    extent: 'wings',
    start: 0.4,
    outboard: true,
  },
  // The left engine (the side the default views look from): through the
  // nacelle axis.
  {
    id: 'engine',
    label: 'Engine',
    measure: 'x',
    extent: 'engine-left',
    start: 0.5,
  },
]

export function sectionPreset(id: string): SectionPreset | undefined {
  return SECTION_PRESETS.find((p) => p.id === id)
}

export interface SectionRange {
  min: number
  max: number
  /** Where the preset starts. */
  start: number
}

export type SectionRanges = Partial<Record<SectionPresetId, SectionRange>>

/** A plane position in words: a station, or a distance off the centreline. */
export function describeSectionValue(
  measure: 'station' | 'x',
  value: number,
): string {
  const m = Math.abs(value).toFixed(1)
  if (measure === 'station') return `${m} m from the nose`
  if (Math.abs(value) < 0.05) return 'on the centreline'
  return `${m} m ${value > 0 ? 'left' : 'right'} of the centreline`
}

/** Values are kept to centimetres, in the URL and on the slider. */
const round = (v: number) => Math.round(v * 100) / 100 + 0

/**
 * The value range of each preset on this model, from the bounds of its node
 * (`extent`, with everything under it): stations along the fuselage, the
 * fuselage's width, the left wing from the fuselage's side to the tip,
 * across the left engine. A preset whose node has nothing drawn in the
 * configuration is left out. `boundsOf` gives a node's bounds (see
 * `configuredBounds`).
 */
export function sectionRanges(
  aircraftId: string,
  boundsOf: (nodeId: string) => Box3,
): SectionRanges {
  const fuselage = boundsOf(`${aircraftId}.fuselage`)
  const out: SectionRanges = {}
  for (const preset of SECTION_PRESETS) {
    const box = boundsOf(`${aircraftId}.${preset.extent}`)
    if (box.isEmpty()) continue
    let min: number
    let max: number
    if (preset.measure === 'station') {
      min = -box.max.z
      max = -box.min.z
    } else if (preset.outboard) {
      if (fuselage.isEmpty()) continue
      min = fuselage.max.x
      max = box.max.x
    } else {
      min = box.min.x
      max = box.max.x
    }
    min = round(min)
    max = round(max)
    out[preset.id] = {
      min,
      max,
      start: round(min + (max - min) * preset.start),
    }
  }
  return out
}

/**
 * The bounds of the meshes of the nodes in `ids` in the configured model
 * (each node object above a mesh `isConfigured`), whatever the user hid or
 * isolated, so a section's range does not change with them.
 */
export function configuredBounds(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  isConfigured: (id: string) => boolean,
  ids: ReadonlySet<string>,
): Box3 {
  root.updateWorldMatrix(true, true)
  const box = new Box3()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const nodes = nodeIdsAbove(object, isNodeId)
    if (nodes.length === 0 || !nodes.every(isConfigured)) return
    if (ids.has(nodes[0]!)) box.expandByObject(object, true)
  })
  return box
}

/** The plane for a preset at a value: what it keeps is on its positive side. */
export function sectionPlane(preset: SectionPreset, value: number): Plane {
  return preset.measure === 'station'
    ? // Keep z <= -value: -z - value >= 0.
      new Plane(new Vector3(0, 0, -1), -value)
    : // Keep x <= value: -x + value >= 0.
      new Plane(new Vector3(-1, 0, 0), value)
}

/** Whether a point is kept (drawn) by the section, or there is none. */
export function isKept(plane: Plane | null, point: Vector3): boolean {
  return plane === null || plane.distanceToPoint(point) >= -1e-6
}

/**
 * The hits that are drawn: three's raycaster ignores clipping, so a hit on
 * the cut-away side would be picked through the gap.
 */
export function unclipped<T extends Intersection>(
  intersections: readonly T[],
  plane: Plane | null,
): readonly T[] {
  return plane === null
    ? intersections
    : intersections.filter((hit) => isKept(plane, hit.point))
}

/** The flat colour of cut faces. */
export const SECTION_COLOR = new Color('#c0392b')

/**
 * Clips the model's materials (each mesh's own, see highlight.ts
 * `ownMaterials`) with `plane`, or none. The opaque meshes the plane cuts
 * draw both sides, and a back face, which only shows through the cut, is
 * drawn in `SECTION_COLOR`; the rest stay one-sided, so no back face shows
 * through the small gaps between parts. See-through materials (the cargo
 * spaces) are clipped but stay one-sided. Run it again when objects move
 * (the exploded view). Needs the renderer's `localClippingEnabled`.
 */
export function applySection(root: Object3D, plane: Plane | null): void {
  ownMaterials(root)
  if (plane) root.updateWorldMatrix(true, true)
  const box = new Box3()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const materials: Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material]
    for (const material of materials) prepare(material)
    let cut = false
    if (plane) {
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      box.copy(object.geometry.boundingBox!).applyMatrix4(object.matrixWorld)
      cut = plane.intersectsBox(box)
    }
    for (const material of materials) {
      const base = material.userData
      if (material.clippingPlanes?.[0] !== plane) {
        material.clippingPlanes = plane ? [plane] : null
      }
      const shown = cut && !(base.baseTransparent ?? material.transparent)
      const side = shown
        ? DoubleSide
        : (base.sectionBaseSide as Material['side'])
      const defines = ((material as WithDefines).defines ??= {})
      if (material.side !== side || CUT in defines !== shown) {
        material.side = side
        if (shown) defines[CUT] = ''
        else delete defines[CUT]
        material.needsUpdate = true
      }
    }
  })
}

/**
 * The shader define that turns on the cut-face colour. The model's
 * materials are double-sided already (Blender's export), so back faces show
 * at silhouettes; only a cut mesh's are coloured.
 */
const CUT = 'SECTION_CUT'

type WithDefines = Material & { defines?: Record<string, unknown> }

/** Remembers the side and adds the back-face colour to the shader, once. */
function prepare(material: Material) {
  if (material.userData.sectionBaseSide !== undefined) return
  material.userData.sectionBaseSide = material.side
  const color = SECTION_COLOR
  const glsl = `vec3(${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)})`
  const previous = material.onBeforeCompile.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace(
      /}\s*$/,
      `  #ifdef ${CUT}\n  if (!gl_FrontFacing) gl_FragColor = vec4(${glsl}, 1.0);\n  #endif\n}`,
    )
  }
  material.customProgramCacheKey = () => 'section-back-faces'
  material.needsUpdate = true
}
