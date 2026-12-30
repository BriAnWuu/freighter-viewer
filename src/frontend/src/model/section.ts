// Section view (Phase 3 steps 4 and 4b): clipping planes on the model's own
// materials (renderer local clipping), so the floor grid and the overlays are
// never cut. A section cuts one scope (an assembly and what lies inside it),
// or the whole aircraft; one plane cuts, two make a slice. Cut faces read as
// a flat section colour: the opaque meshes a plane cuts draw their back faces
// in that colour. What is cut away can stay as a faint ghost.
import {
  Box3,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  Plane,
  Vector3,
  type Intersection,
  type Material,
  type Object3D,
} from 'three'
import { fitView, type CameraView } from './camera.ts'
import { nodeIdsAbove, ownMaterials } from './highlight.ts'
import { resolveNodeId } from './nodeId.ts'

/**
 * A stop on a preset's slider, where something worth cutting through is:
 * the middle of a node's drawn bounds on the preset's axis (`slug`), the
 * middle of the wing's root chord (`root`), the range's top end (`end`), or
 * the centreline (`centreline`). `label` follows "At": "At the nose gear".
 */
export interface Landmark {
  label: string
  at:
    { slug: string } | { root: string } | { end: 'max' } | { centreline: true }
}

export type SectionPresetId =
  | 'fuselage-cross'
  | 'fuselage-long'
  | 'wing'
  | 'wing-cross'
  | 'engine'
  | 'engine-cross'

/**
 * What a section's value measures: `station` is metres aft of the nose (the
 * plane is across the fuselage, z = -value, and keeps what is aft of it);
 * `x` is metres left of the centreline (the plane is lengthwise and upright,
 * x = value, and keeps what is right of it, so the cut faces the left-hand
 * views).
 */
export type SectionMeasure = 'station' | 'x'

export interface SectionPreset {
  id: SectionPresetId
  label: string
  measure: SectionMeasure
  /**
   * The node whose drawn bounds give the value's range, by its shared slug
   * (`<aircraft-id>.<slug>`).
   */
  extent: string
  /** Where on that range the preset starts: 0 (low end) to 1 (high end). */
  start: number
  /** The range is from the fuselage's side out, not across the node. */
  outboard?: boolean
  /** The slider's stops, kept if drawn and within the range. */
  landmarks: readonly Landmark[]
  /** A slice's thickness, in metres: fixed per preset. */
  slice: number
}

export const SECTION_PRESETS: readonly SectionPreset[] = [
  {
    id: 'fuselage-cross',
    label: 'Fuselage cross-section',
    measure: 'station',
    extent: 'fuselage',
    start: 0.35,
    slice: 5,
    landmarks: [
      { label: 'the nose gear', at: { slug: 'nose-landing-gear' } },
      { label: 'crew door 1L', at: { slug: 'crew-door-left' } },
      {
        label: 'the main deck cargo door',
        at: { slug: 'main-deck-cargo-door' },
      },
      { label: 'the forward cargo door', at: { slug: 'fwd-cargo-door' } },
      { label: 'the wing box', at: { root: 'wings' } },
      { label: 'the main gear', at: { slug: 'main-landing-gear-left' } },
      { label: 'the aft cargo door', at: { slug: 'aft-cargo-door' } },
      { label: 'the bulk cargo door', at: { slug: 'bulk-cargo-door' } },
    ],
  },
  {
    id: 'fuselage-long',
    label: 'Fuselage lengthwise',
    measure: 'x',
    extent: 'fuselage',
    start: 0.5,
    slice: 1.2,
    landmarks: [{ label: 'the centreline', at: { centreline: true } }],
  },
  // The wings, as the fuselage: lengthwise (an aerofoil, of the left wing)
  // and across (both wings at a station).
  {
    id: 'wing',
    label: 'Wing lengthwise',
    measure: 'x',
    extent: 'wings',
    start: 0.4,
    outboard: true,
    slice: 2.5,
    landmarks: [
      { label: 'the main gear', at: { slug: 'main-landing-gear-left' } },
      { label: 'the engine axis', at: { slug: 'engine-left' } },
      { label: 'the wing tip', at: { end: 'max' } },
    ],
  },
  {
    id: 'wing-cross',
    label: 'Wing cross-section',
    measure: 'station',
    extent: 'wings',
    start: 0.5,
    slice: 2.5,
    landmarks: [
      { label: 'the wing box', at: { root: 'wings' } },
      { label: 'the main gear', at: { slug: 'main-landing-gear-left' } },
    ],
  },
  // The left engine (the side the default views look from), as the
  // fuselage: lengthwise through the nacelle axis, and across.
  {
    id: 'engine',
    label: 'Engine lengthwise',
    measure: 'x',
    extent: 'engine-left',
    start: 0.5,
    slice: 0.5,
    landmarks: [{ label: 'the nacelle axis', at: { slug: 'engine-left' } }],
  },
  {
    id: 'engine-cross',
    label: 'Engine cross-section',
    measure: 'station',
    extent: 'engine-left',
    start: 0.5,
    slice: 0.5,
    landmarks: [],
  },
]

export function sectionPreset(id: string): SectionPreset | undefined {
  return SECTION_PRESETS.find((p) => p.id === id)
}

export interface SectionStop {
  label: string
  value: number
}

export interface SectionRange {
  min: number
  max: number
  /** Where the preset starts. */
  start: number
  /** The landmarks within the range, low to high. */
  stops: SectionStop[]
}

/** How a section cuts: one plane, or a slab between two. */
export type SectionStyle = 'cut' | 'slice'

/** How close to a landmark the slider snaps to it, in metres. */
export const SNAP = 0.25

export type SectionRanges = Partial<Record<SectionPresetId, SectionRange>>

/** A plane position in words: a station, or a distance off the centreline. */
export function describeSectionValue(
  measure: SectionMeasure,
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
 * Gives a node's drawn bounds (with everything under it; see
 * `configuredBounds`), only of the points `within` passes if given.
 */
export type BoundsOf = (
  nodeId: string,
  within?: (point: Vector3) => boolean,
) => Box3

/** Where a box's middle is, as a preset measures it. */
function middleOf(preset: SectionPreset, box: Box3): number {
  const centre = box.getCenter(new Vector3())
  return preset.measure === 'station' ? -centre.z : centre.x
}

/**
 * The value range of each preset on this model, from the bounds of its node
 * (`extent`, with everything under it): stations along the fuselage, the
 * fuselage's width, the left wing from the fuselage's side to the tip,
 * across the left engine. With a `scopeId`, every preset spans that node's
 * bounds instead, from its middle. A preset whose node has nothing drawn in the
 * configuration is left out. Each range carries its landmarks.
 */
export function sectionRanges(
  aircraftId: string,
  boundsOf: BoundsOf,
  scopeId: string | null = null,
): SectionRanges {
  const fuselage = boundsOf(`${aircraftId}.fuselage`)
  const out: SectionRanges = {}
  for (const preset of SECTION_PRESETS) {
    const box = boundsOf(scopeId ?? `${aircraftId}.${preset.extent}`)
    if (box.isEmpty()) continue
    let min: number
    let max: number
    if (preset.measure === 'station') {
      min = -box.max.z
      max = -box.min.z
    } else if (preset.outboard && scopeId === null) {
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
      // A chosen node starts in its middle.
      start: round(min + (max - min) * (scopeId === null ? preset.start : 0.5)),
      stops: sectionStops(
        aircraftId,
        preset,
        min,
        max,
        boundsOf,
        fuselage,
        scopeId !== null,
      ),
    }
  }
  return out
}

/** A preset's landmarks that are drawn and within `min`..`max`, in order. */
function sectionStops(
  aircraftId: string,
  preset: SectionPreset,
  min: number,
  max: number,
  boundsOf: BoundsOf,
  fuselage: Box3,
  scoped: boolean,
): SectionStop[] {
  const stops: SectionStop[] = []
  for (const { label, at } of preset.landmarks) {
    let value: number | null = null
    if ('end' in at) value = scoped ? null : max
    else if ('centreline' in at) value = 0
    else if ('slug' in at) {
      const box = boundsOf(`${aircraftId}.${at.slug}`)
      if (!box.isEmpty()) value = middleOf(preset, box)
    } else if (!fuselage.isEmpty()) {
      // The root chord: the part of the node at the fuselage's side.
      const side = fuselage.max.x + 1
      const box = boundsOf(
        `${aircraftId}.${at.root}`,
        (p) => Math.abs(p.x) <= side,
      )
      if (!box.isEmpty()) value = middleOf(preset, box)
    }
    if (value === null) continue
    value = round(value)
    if (value >= min && value <= max) stops.push({ label, value })
  }
  return stops.sort((a, b) => a.value - b.value)
}

/** The landmark at `value` (to the centimetre), if any. */
export function stopAt(
  stops: readonly SectionStop[],
  value: number,
): SectionStop | undefined {
  return stops.find((s) => Math.abs(s.value - value) < 0.005)
}

/** `value`, or the landmark within `SNAP` of it. */
export function snapToStop(stops: readonly SectionStop[], value: number) {
  let best = value
  let gap = SNAP
  for (const stop of stops) {
    const d = Math.abs(stop.value - value)
    if (d <= gap) {
      best = stop.value
      gap = d
    }
  }
  return best
}

/** The next landmark above (`1`) or below (`-1`) `value`, if any. */
export function stepStop(
  stops: readonly SectionStop[],
  value: number,
  direction: 1 | -1,
): SectionStop | undefined {
  const beyond = stops.filter((s) => (s.value - value) * direction > 0.005)
  return direction > 0 ? beyond[0] : beyond[beyond.length - 1]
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
  within?: (point: Vector3) => boolean,
): Box3 {
  root.updateWorldMatrix(true, true)
  const box = new Box3()
  const point = new Vector3()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const nodes = nodeIdsAbove(object, isNodeId)
    if (nodes.length === 0 || !nodes.every(isConfigured)) return
    if (!ids.has(nodes[0]!)) return
    if (!within) {
      box.expandByObject(object, true)
      return
    }
    const position = object.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld)
      if (within(point)) box.expandByPoint(point)
    }
  })
  return box
}

/** How far along the span a part is compared with the scope, in metres. */
const NEAR_SPAN = 2

/** The part of the node tree `sectionScope` reads. */
export interface NodeTree {
  ancestors(id: string): readonly { id: string; kind: string }[]
}

/**
 * What a section scoped to the node `cutId` cuts (D5 b): its subtree, and
 * every other drawn assembly that lies inside it. An assembly is judged
 * whole (a node with its ancestors up to, not including, a system or
 * anything holding the scope), so a gear leg is in or out together. It lies
 * inside if its bounds, within `tolerance` metres, fit in the bounds of the
 * scope near it, within `NEAR_SPAN` of it across the span (x): the whole
 * box of each scope mesh that spans that window, and the vertices in it of
 * each that does not. So the fuselage takes in its floors,
 * cargo spaces, doors, windows, probes and antennas, and the wing its slats,
 * flaps, spoilers and ailerons, but not what is on the fuselage between the
 * wings; neither takes the engines or gear legs, which hang out of them.
 * Read from the configured model where it is now.
 */
export function sectionScope(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  isConfigured: (id: string) => boolean,
  tree: NodeTree,
  cutId: string,
  ids: ReadonlySet<string>,
  tolerance = 0.1,
): Set<string> {
  root.updateWorldMatrix(true, true)
  const holding = new Set([cutId, ...tree.ancestors(cutId).map((a) => a.id)])
  const groupOf = (id: string) => {
    let group = id
    for (const a of tree.ancestors(id)) {
      if (a.kind === 'system' || holding.has(a.id)) break
      group = a.id
    }
    return group
  }
  const groups = new Map<string, { box: Box3; members: Set<string> }>()
  const scopeMeshes: { box: Box3; vertices: Vector3[] }[] = []
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const nodes = nodeIdsAbove(object, isNodeId)
    if (nodes.length === 0 || !nodes.every(isConfigured)) return
    const id = nodes[0]!
    if (ids.has(id)) {
      scopeMeshes.push({
        box: new Box3().setFromObject(object, true),
        vertices: worldVertices(object),
      })
      return
    }
    const key = groupOf(id)
    if (!groups.has(key)) {
      groups.set(key, { box: new Box3(), members: new Set() })
    }
    const group = groups.get(key)!
    group.box.expandByObject(object, true)
    group.members.add(id)
  })
  const scope = new Set(ids)
  const near = new Box3()
  for (const { box, members } of groups.values()) {
    near.makeEmpty()
    const low = box.min.x - NEAR_SPAN
    const high = box.max.x + NEAR_SPAN
    for (const mesh of scopeMeshes) {
      if (mesh.box.min.x <= low && mesh.box.max.x >= high) {
        near.union(mesh.box)
        continue
      }
      for (const v of mesh.vertices) {
        if (v.x >= low && v.x <= high) near.expandByPoint(v)
      }
    }
    if (!near.isEmpty() && near.expandByScalar(tolerance).containsBox(box))
      for (const id of members) scope.add(id)
  }
  return scope
}

function worldVertices(mesh: Mesh): Vector3[] {
  const position = mesh.geometry.getAttribute('position')
  const out: Vector3[] = []
  for (let i = 0; i < position.count; i++) {
    out.push(
      new Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(mesh.matrixWorld),
    )
  }
  return out
}

/** The meshes whose node (the nearest above them) is in `ids`. */
export function meshesOf(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  ids: ReadonlySet<string>,
): Set<Mesh> {
  const meshes = new Set<Mesh>()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const id = resolveNodeId(object, isNodeId)
    if (id !== null && ids.has(id)) meshes.add(object)
  })
  return meshes
}

/** The plane for a preset at a value: what it keeps is on its positive side. */
export function sectionPlane(preset: SectionPreset, value: number): Plane {
  switch (preset.measure) {
    case 'station': // Keep z <= -value: -z - value >= 0.
      return new Plane(new Vector3(0, 0, -1), -value)
    case 'x': // Keep x <= value: -x + value >= 0.
      return new Plane(new Vector3(-1, 0, 0), value)
  }
}

/**
 * The planes of a section, each keeping what is on its positive side: one
 * for a cut; for a slice, two bounding a slab the preset's `slice` thick,
 * centred on `value`.
 */
export function sectionPlanes(
  preset: SectionPreset,
  value: number,
  style: SectionStyle,
): Plane[] {
  if (style === 'cut') return [sectionPlane(preset, value)]
  const half = preset.slice / 2
  // Each faces the slab's middle.
  const middle = sectionPlane(preset, value).coplanarPoint(new Vector3())
  return [value - half, value + half].map((v) => {
    const plane = sectionPlane(preset, v)
    return plane.distanceToPoint(middle) < 0 ? plane.negate() : plane
  })
}

/** A section on the model: its planes, and the meshes they cut. */
export interface SectionClip {
  planes: readonly Plane[]
  /** The meshes cut, or null for every mesh (the whole aircraft). */
  targets: ReadonlySet<Object3D> | null
}

/** Whether the section cuts this object (always, with no targets given). */
export function isTarget(clip: SectionClip, object?: Object3D): boolean {
  return clip.targets === null || !object || clip.targets.has(object)
}

/**
 * Whether a point of `object` is kept (drawn) by the section, or there is
 * none. Without `object`, whether the section's planes keep it.
 */
export function isKept(
  clip: SectionClip | null,
  point: Vector3,
  object?: Object3D,
): boolean {
  if (clip === null || !isTarget(clip, object)) return true
  return clip.planes.every((plane) => plane.distanceToPoint(point) >= -1e-6)
}

/**
 * The hits that are drawn: three's raycaster ignores clipping, so a hit on
 * the cut-away side would be picked through the gap.
 */
export function unclipped<T extends Intersection>(
  intersections: readonly T[],
  clip: SectionClip | null,
): readonly T[] {
  return clip === null
    ? intersections
    : intersections.filter((hit) => isKept(clip, hit.point, hit.object))
}

/** The flat colour of cut faces. */
export const SECTION_COLOR = new Color('#c0392b')

/**
 * Clips the materials (each mesh's own, see highlight.ts `ownMaterials`) of
 * the section's target meshes with its planes; every other mesh is left
 * whole, and with no section, all are. The opaque meshes a plane cuts draw
 * their back faces, which only show through the cut, in `SECTION_COLOR`;
 * the rest do not, so no back face shows through the small gaps between
 * parts. See-through materials (the cargo spaces) are clipped but not
 * coloured. Run it again when objects move (the exploded view). Needs the
 * renderer's `localClippingEnabled`.
 */
export function applySection(root: Object3D, clip: SectionClip | null): void {
  ownMaterials(root)
  if (clip) root.updateWorldMatrix(true, true)
  const box = new Box3()
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    const materials: Material[] = Array.isArray(object.material)
      ? object.material
      : [object.material]
    for (const material of materials) prepare(material)
    const planes =
      clip && isTarget(clip, object) ? (clip.planes as Plane[]) : null
    let cut = false
    if (planes) {
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      box.copy(object.geometry.boundingBox!).applyMatrix4(object.matrixWorld)
      cut = planes.some((plane) => plane.intersectsBox(box))
    }
    for (const material of materials) {
      const base = material.userData
      if (material.clippingPlanes !== planes) {
        material.clippingPlanes = planes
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

/** The look of what a section cuts away: faint, flat and see-through. */
export const GHOST_COLOR = new Color('#7d8a97')
const GHOST_OPACITY = 0.1

/**
 * Ghosts of the meshes a section cuts: a group to add beside the model (not
 * in it, so picking, bounds, the explosion and the mesh checks never see
 * it), whose meshes share the model's geometry and one faint material.
 * `sync` makes one ghost per target and shows only what the section cuts
 * away; `follow` copies each source's place and visibility, every frame.
 */
export class SectionGhosts {
  readonly group = new Group()
  readonly material = new MeshBasicMaterial({
    color: GHOST_COLOR,
    transparent: true,
    opacity: GHOST_OPACITY,
    depthWrite: false,
  })
  private targets: ReadonlySet<Object3D> | null = null

  constructor() {
    this.group.name = 'section-ghosts'
  }

  /** The ghosts for `clip` (none for null, or when `shown` is false). */
  sync(clip: SectionClip | null, root: Object3D, shown: boolean): void {
    const targets = clip && shown ? (clip.targets ?? allMeshes(root)) : null
    if (targets !== this.targets) {
      this.group.clear()
      for (const source of targets ?? []) {
        if (!(source instanceof Mesh)) continue
        const ghost = new Mesh(source.geometry, this.material)
        ghost.matrixAutoUpdate = false
        ghost.matrixWorldAutoUpdate = false
        ghost.raycast = () => {}
        ghost.userData.source = source
        this.group.add(ghost)
      }
      this.targets = targets
    }
    // What the section cuts away: outside any of its planes.
    const planes = clip ? clip.planes.map((p) => p.clone().negate()) : []
    this.material.clippingPlanes = planes
    this.material.clipIntersection = planes.length > 1
    this.follow()
  }

  /** Puts each ghost where its source is, and hides it with its source. */
  follow(): void {
    for (const ghost of this.group.children) {
      const source = ghost.userData.source as Object3D
      ghost.matrixWorld.copy(source.matrixWorld)
      ghost.visible = isShown(source)
    }
  }

  dispose(): void {
    this.group.clear()
    this.material.dispose()
  }
}

function allMeshes(root: Object3D): Set<Object3D> {
  const meshes = new Set<Object3D>()
  root.traverse((o) => {
    if (o instanceof Mesh) meshes.add(o)
  })
  return meshes
}

/** Whether an object and everything above it is visible. */
function isShown(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) {
    if (!o.visible) return false
  }
  return true
}

/** How far the view of a cut turns from square on, each way, in degrees. */
export const FACE_ANGLE = 20

/**
 * A view of a section's cut face, from the side it cuts away: looking along
 * the first plane's normal, turned `FACE_ANGLE` two ways so depth reads: up
 * and toward the left of the aircraft for a cross-section, up and toward
 * the nose for a lengthwise cut. It frames the drawn points of what the
 * section cuts beyond the (first) plane, near it: within half the cut
 * face's size, and at least a slice's thickness (a slab may hold no
 * vertices of a sparse mesh, such as the nacelle's). Only what is cut is drawn
 * while a section is on, so nothing else is in the way. Null when nothing
 * kept is drawn.
 */
export function sectionView(
  root: Object3D,
  clip: SectionClip,
  fovDeg: number,
  aspect: number,
): CameraView | null {
  const plane = clip.planes[0]
  if (!plane) return null
  root.updateWorldMatrix(true, true)
  const kept: { point: Vector3; depth: number }[] = []
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh) || !isTarget(clip, object)) return
    const position = object.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      const point = new Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(object.matrixWorld)
      if (plane.distanceToPoint(point) >= 0) {
        kept.push({ point, depth: plane.distanceToPoint(point) })
      }
    }
  })
  let near = kept
  if (kept.length > 0) {
    // The cut face's size, from the points just behind it (measured from
    // the nearest kept point, as a sparse mesh may have none at the plane).
    const first = Math.min(...kept.map((k) => k.depth))
    const size = new Box3()
      .setFromPoints(
        kept.filter((k) => k.depth <= first + 0.5).map((k) => k.point),
      )
      .getSize(new Vector3())
      .length()
    const slab = clip.planes[1]
      ? Math.abs(
          clip.planes[1].distanceToPoint(plane.coplanarPoint(new Vector3())),
        )
      : 0
    const depth = first + Math.max(1, size / 2, slab)
    near = kept.filter((k) => k.depth <= depth)
  }
  if (near.length === 0) return null

  const n = plane.normal
  const [a, b] =
    Math.abs(n.z) > 0.5
      ? [new Vector3(0, 1, 0), new Vector3(1, 0, 0)]
      : [new Vector3(0, 1, 0), new Vector3(0, 0, 1)]
  const tilt = Math.tan((FACE_ANGLE * Math.PI) / 180)
  const back = n
    .clone()
    .negate()
    .addScaledVector(a, tilt)
    .addScaledVector(b, tilt)
  return fitView(
    near.map((k) => k.point),
    [back.x, back.y, back.z],
    fovDeg,
    aspect,
    0.2,
  )
}
