// Preset camera views (CLAUDE.md §3.1), computed from the loaded model so
// they work for any aircraft in the ADR 0005 frame (+X left, +Y up, +Z nose).
import { Box3, Matrix4, Mesh, Spherical, Vector3, type Object3D } from 'three'
import { gltfName, resolveNodeId } from './nodeId.ts'

export type ViewPresetId =
  | 'three-quarter'
  | 'front'
  | 'side'
  | 'top'
  | 'bottom'
  | 'landing-gear'
  | 'main-deck'
  | 'lower-deck'

/** Vertical field of view outside, in degrees; the views are fitted to it. */
export const VIEW_FOV = 40

/** The camera's near plane outside, in metres. */
export const VIEW_NEAR = 0.5

export interface ViewPreset {
  id: ViewPresetId
  label: string
  /** From the target toward the camera; normalised when used. */
  direction: readonly [number, number, number]
  /**
   * Frame only this system and its descendants, by its shared slug (the node
   * is `<aircraft-id>.<slug>`); otherwise the whole visible model.
   */
  focus?: string
  /** Room left around the framed points, as a fraction of the view. */
  margin: number
  /**
   * An interior view: the camera goes inside the space this node's meshes
   * enclose (by shared slug, as `focus`), looking along `-direction`, and
   * stays inside (model/interior.ts). The node itself is not drawn there.
   */
  inside?: string
  /**
   * Nodes (by shared slug) not drawn in this interior view either: outside
   * parts whose ends reach in through the walls.
   */
  hides?: readonly string[]
}

/**
 * The level views look from slightly above, which shows the floor grid. The top
 * view leans a hair toward the tail, and the bottom view toward the nose, so
 * that the nose points up the screen in both.
 */
export const VIEW_PRESETS: readonly ViewPreset[] = [
  {
    id: 'three-quarter',
    label: '3/4',
    direction: [1, 0.55, 1],
    margin: 0.05,
  },
  { id: 'front', label: 'Front', direction: [0, 0.08, 1], margin: 0.08 },
  // From the left (+X): the main deck cargo door side.
  { id: 'side', label: 'Side', direction: [1, 0.08, 0], margin: 0.05 },
  // Wider margins where the view toolbar would cover the model's lower edge.
  { id: 'top', label: 'Top', direction: [0, 1, -0.002], margin: 0.08 },
  { id: 'bottom', label: 'Bottom', direction: [0, -1, 0.002], margin: 0.08 },
  // Low from the rear left: from the front, the wing-mounted engine hides the
  // main gear.
  {
    id: 'landing-gear',
    label: 'Landing gear',
    direction: [1, 0.1, -0.5],
    focus: 'landing-gear',
    margin: 0.15,
  },
  // Inside, from the aft end looking forward: the length of the deck, with
  // the main deck cargo door ahead on the left.
  {
    id: 'main-deck',
    label: 'Main deck',
    direction: [0, 0, -1],
    margin: 0,
    inside: 'main-deck-cargo-compartment',
  },
  {
    id: 'lower-deck',
    label: 'Lower deck',
    direction: [0, 0, -1],
    margin: 0,
    inside: 'lower-deck-cargo-compartments',
    // The wing roots end in flat caps inside the fuselage, beside the
    // forward compartment's aft end, where the centre wing box would be (not
    // modelled).
    hides: ['wings'],
  },
]

export function viewPreset(id: ViewPresetId): ViewPreset {
  const preset = VIEW_PRESETS.find((p) => p.id === id)
  if (!preset) throw new Error(`Unknown view preset: ${id}`)
  return preset
}

export interface CameraView {
  position: Vector3
  target: Vector3
}

/**
 * World-space vertices of the visible meshes under `root`. With `include`,
 * only meshes whose node (ADR 0005 resolution) passes it.
 */
export function visiblePoints(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  include?: (nodeId: string) => boolean,
): Vector3[] {
  root.updateWorldMatrix(true, true)
  const points: Vector3[] = []
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return
    if (include) {
      const id = resolveNodeId(object, isNodeId)
      if (id === null || !include(id)) return
    }
    pushVertices(object, points)
  })
  return points
}

/**
 * World-space vertices of the whole configured model: every mesh whose nodes
 * (each node object above it) are all `isShown`, whatever the user hid or
 * isolated. For what describes the aircraft as a whole, such as the
 * dimensions overlay. Reads the data, not `visible`, so it is right even
 * before the scene's visibility has caught up with an option change.
 */
export function modelPoints(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  isShown: (nodeId: string) => boolean,
): Vector3[] {
  root.updateWorldMatrix(true, true)
  const points: Vector3[] = []
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    for (let o: Object3D | null = object; o; o = o.parent) {
      const name = gltfName(o)
      if (isNodeId(name) && !isShown(name)) return
    }
    pushVertices(object, points)
  })
  return points
}

function pushVertices(mesh: Mesh, out: Vector3[]): void {
  const position = mesh.geometry.getAttribute('position')
  for (let i = 0; i < position.count; i++) {
    out.push(
      new Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(mesh.matrixWorld),
    )
  }
}

/**
 * The closest camera, looking along `-direction` with +Y up, that keeps every
 * point inside a view of vertical field `fovDeg` and width/height `aspect`.
 * The target is the centre of the points' bounding box. Returns null for no
 * points.
 */
export function fitView(
  points: readonly Vector3[],
  direction: readonly [number, number, number],
  fovDeg: number,
  aspect: number,
  margin = 0.05,
): CameraView | null {
  if (points.length === 0) return null
  const target = new Box3().setFromPoints([...points]).getCenter(new Vector3())
  const back = new Vector3(...direction).normalize()
  // Camera axes: the same lookAt three uses, so the fit matches the render.
  const basis = new Matrix4().lookAt(back, new Vector3(), new Vector3(0, 1, 0))
  const right = new Vector3().setFromMatrixColumn(basis, 0)
  const up = new Vector3().setFromMatrixColumn(basis, 1)

  const tanV = Math.tan((fovDeg * Math.PI) / 360) * (1 - 2 * margin)
  const tanH = tanV * aspect
  let distance = 0
  const offset = new Vector3()
  for (const point of points) {
    offset.subVectors(point, target)
    // A point nearer the camera (positive along `back`) needs more room.
    const toward = offset.dot(back)
    distance = Math.max(
      distance,
      Math.abs(offset.dot(right)) / tanH + toward,
      Math.abs(offset.dot(up)) / tanV + toward,
    )
  }
  return {
    position: target.clone().addScaledVector(back, distance),
    target,
  }
}

/**
 * The view a fraction `k` (0 to 1) of the way between two: the camera swings
 * around the target the short way, rather than cutting straight across, which
 * from top to bottom would take it through the aircraft.
 */
export function viewBetween(
  from: CameraView,
  to: CameraView,
  k: number,
): CameraView {
  const offset = (view: CameraView) =>
    new Spherical().setFromVector3(view.position.clone().sub(view.target))
  const a = offset(from)
  const b = offset(to)
  let turn = b.theta - a.theta
  if (turn > Math.PI) turn -= 2 * Math.PI
  if (turn < -Math.PI) turn += 2 * Math.PI
  const target = from.target.clone().lerp(to.target, k)
  const position = new Vector3()
    .setFromSphericalCoords(
      a.radius + (b.radius - a.radius) * k,
      a.phi + (b.phi - a.phi) * k,
      a.theta + turn * k,
    )
    .add(target)
  return { position, target }
}

/** More room when the overlay is on, for the labels centred on its lines. */
const EXTRA_MARGIN = 0.06

/**
 * A preset's view of the model: the whole visible model, or the visible
 * meshes of the preset's focus node and its descendants. Null when there is
 * nothing to frame (e.g. the focus node is not in the data), and for an
 * interior view. `extra` points
 * (the dimensions overlay) are kept in view with the whole model.
 */
export function presetView(
  preset: ViewPreset,
  root: Object3D,
  isNodeId: (id: string) => boolean,
  focusIds: ((slug: string) => ReadonlySet<string>) | null,
  fovDeg: number,
  aspect: number,
  extra: readonly Vector3[] = [],
): CameraView | null {
  // Interior views are placed inside a space instead (model/interior.ts).
  if (preset.inside) return null
  const ids = preset.focus && focusIds ? focusIds(preset.focus) : null
  if (preset.focus && (!ids || ids.size === 0)) return null
  const points = visiblePoints(
    root,
    isNodeId,
    ids ? (id) => ids.has(id) : undefined,
  )
  // Overlay points belong to the whole aircraft, not to a close-up.
  const withExtra = !ids && extra.length > 0
  return fitView(
    withExtra ? [...points, ...extra] : points,
    preset.direction,
    fovDeg,
    aspect,
    preset.margin + (withExtra ? EXTRA_MARGIN : 0),
  )
}
