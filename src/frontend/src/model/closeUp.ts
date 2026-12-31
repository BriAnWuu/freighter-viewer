import { Box3, Mesh, Raycaster, Vector3, type Object3D } from 'three'
import { fitView, type CameraView } from './camera.ts'
import { resolveNodeId } from './nodeId.ts'
import { pickNodeId } from './pick.ts'
import { isKept, unclipped, type SectionClip } from './section.ts'

type Direction = readonly [number, number, number]

/**
 * The smallest box a close-up frames, in metres along each axis: enough of
 * the aircraft around a small part (a probe, a light) to show where it is.
 */
export const CLOSE_UP_SIZE = 8

/**
 * Directions a close-up may look from, after the current one: three-quarter
 * views from both sides, front and back, above and below; both sides; above,
 * below and ahead. Earlier ones are preferred, so a blade antenna under
 * the fuselage is seen at an angle, not edge-on from straight below.
 */
export const CLOSE_UP_DIRECTIONS: readonly Direction[] = [
  [1, 0.55, 1],
  [-1, 0.55, 1],
  [1, 0.55, -1],
  [-1, 0.55, -1],
  [1, -0.55, 1],
  [-1, -0.55, 1],
  [1, 0.08, 0],
  [-1, 0.08, 0],
  [0, 1, -0.002],
  [0, -1, 0.002],
  [0, 0.08, 1],
]

/** Points tried per direction, spread over the part's vertices. */
const SAMPLES = 40

/** Room left around the framed box, as a fraction of the view. */
const MARGIN = 0.1

/**
 * How much of a part (the drawn meshes of `ids`) is in sight from each
 * direction: the share of its sampled points that a ray along the direction
 * reaches before anything else drawn. Empty if nothing of the part is drawn.
 * With a `section`, what it cuts away is not drawn: neither the part's
 * points there nor what would block the rays.
 */
export function partVisibility(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  ids: ReadonlySet<string>,
  directions: readonly Direction[],
  section: SectionClip | null = null,
): { points: Vector3[]; seen: number[] } {
  root.updateWorldMatrix(true, true)
  const points: Vector3[] = []
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return
    const id = resolveNodeId(object, isNodeId)
    if (id === null || !ids.has(id)) return
    const position = object.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      const point = new Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(object.matrixWorld)
      if (isKept(section, point, object)) points.push(point)
    }
  })
  if (points.length === 0) return { points, seen: [] }

  const step = Math.max(1, Math.floor(points.length / SAMPLES))
  const raycaster = new Raycaster()
  const seen = directions.map((direction) => {
    const toward = new Vector3(...direction).normalize()
    let hits = 0
    let tried = 0
    for (let i = 0; i < points.length; i += step) {
      tried++
      // Aim a hair inside the point, so a ray grazing an edge still counts.
      const target = points[i]!.clone().addScaledVector(toward, -0.01)
      raycaster.set(
        target.clone().addScaledVector(toward, 200),
        toward.clone().negate(),
      )
      const id = pickNodeId(
        unclipped(raycaster.intersectObject(root, true), section),
        isNodeId,
      )
      if (id !== null && ids.has(id)) hits++
    }
    return hits / tried
  })
  return { points, seen }
}

/**
 * A close view of a part (the drawn meshes of the nodes in `ids`), from a
 * direction it can be seen from. "Good enough" is at least half as much of
 * the part in sight as from the best of `CLOSE_UP_DIRECTIONS`: the current
 * direction is kept if it is good enough, otherwise the first good-enough
 * one of the list is used. (A thin part seen edge-on can show more sampled
 * points than seen at an angle, so the best share alone is not the best
 * view.) The view frames at least `CLOSE_UP_SIZE` metres around the part.
 * A part no direction can see (enclosed by the skin) is still framed, from
 * the current direction or the first. Null when nothing of the part is drawn
 * (for example, another part is isolated, or the `section` cuts all of it
 * away).
 */
export function closeUpView(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  ids: ReadonlySet<string>,
  current: Direction | null,
  fovDeg: number,
  aspect: number,
  section: SectionClip | null = null,
): CameraView | null {
  const directions = current
    ? [current, ...CLOSE_UP_DIRECTIONS]
    : CLOSE_UP_DIRECTIONS
  const { points, seen } = partVisibility(
    root,
    isNodeId,
    ids,
    directions,
    section,
  )
  if (points.length === 0) return null

  const first = current ? 1 : 0
  const enough = Math.max(...seen.slice(first)) / 2
  const good = (i: number) => seen[i]! > 0 && seen[i]! >= enough
  const found =
    current && good(0) ? 0 : seen.findIndex((_, i) => i >= first && good(i))
  // Seen from nowhere (a part enclosed by the skin, such as a system part in
  // the fuselage): keep the current direction, or take the first.
  const direction = directions[Math.max(found, 0)]!

  const box = new Box3().setFromPoints(points)
  const centre = box.getCenter(new Vector3())
  const half = box
    .getSize(new Vector3())
    .max(new Vector3(CLOSE_UP_SIZE, CLOSE_UP_SIZE, CLOSE_UP_SIZE))
    .multiplyScalar(0.5)
  const corners = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) =>
      [-1, 1].map((z) =>
        centre.clone().add(new Vector3(x * half.x, y * half.y, z * half.z)),
      ),
    ),
  )
  return fitView(corners, direction, fovDeg, aspect, MARGIN)
}
