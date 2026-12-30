// Interior views (Phase 3 step 5): the camera inside a deck, looking along
// it, and kept inside while the user looks around and moves.
import { Mesh, Vector3, type Object3D } from 'three'
import type { CameraView } from './camera.ts'
import { gltfName } from './nodeId.ts'

/**
 * How far ahead of the camera its target is, in metres. Orbit controls turn
 * the camera about its target, so a target this close makes orbiting a look
 * around from where the camera stands.
 */
export const LOOK_AHEAD = 0.1

/** Vertical field of view inside, in degrees: wider than outside, as in a room. */
export const INTERIOR_FOV = 65

/**
 * The camera's near plane inside, in metres: closer than outside, so a wall
 * the camera stands near is not cut open.
 */
export const INTERIOR_NEAR = 0.1

/**
 * Where the camera may be inside a space: for each slice of its length, the
 * middle 60 % of the space's width there and from a fifth to 70 % of its
 * height, and all but 2 % at each end of its length. Slices follow the space
 * as it narrows to the tail or its floor rises; the margins keep the camera
 * off the walls where the fuselage curves in (at the crown and the bilge) and
 * clear of the near plane.
 */
export interface Room {
  /** Fore-and-aft extent the camera may be in (world z). */
  minZ: number
  maxZ: number
  /** Where the first slice starts (world z), and each one's length. */
  startZ: number
  step: number
  /** Allowed x and y in each slice, from `startZ` forward. */
  slices: readonly Slice[]
}

interface Slice {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

/** Length of a room slice, in metres. */
const SLICE = 0.5

/** The room inside a space, from its mesh vertices; null with none. */
export function interiorRoom(points: readonly Vector3[]): Room | null {
  if (points.length === 0) return null
  let lowZ = Infinity
  let highZ = -Infinity
  for (const p of points) {
    lowZ = Math.min(lowZ, p.z)
    highZ = Math.max(highZ, p.z)
  }
  const count = Math.max(1, Math.ceil((highZ - lowZ) / SLICE))
  const raw: (Slice | null)[] = Array.from({ length: count }, () => null)
  for (const p of points) {
    const i = Math.min(count - 1, Math.floor((p.z - lowZ) / SLICE))
    const slice = raw[i]
    raw[i] = slice
      ? {
          minX: Math.min(slice.minX, p.x),
          maxX: Math.max(slice.maxX, p.x),
          minY: Math.min(slice.minY, p.y),
          maxY: Math.max(slice.maxY, p.y),
        }
      : { minX: p.x, maxX: p.x, minY: p.y, maxY: p.y }
  }
  // A slice with no vertices (a gap between compartments, or a long stretch
  // between sections) takes the narrowest of its nearest neighbours.
  const nearest = (i: number, step: -1 | 1): Slice | null => {
    for (let j = i; j >= 0 && j < count; j += step) {
      if (raw[j]) return raw[j]
    }
    return null
  }
  const filled = raw.map(
    (slice, i) => slice ?? narrowest(nearest(i, -1), nearest(i, 1)),
  )
  // Each slice is also kept within its neighbours, so the camera keeps off
  // a wall that narrows within a slice.
  const slices = filled.map((slice, i) => {
    let s = slice!
    for (const j of [i - 1, i + 1]) {
      const other = filled[j]
      if (other) s = narrowest(s, other)!
    }
    const width = s.maxX - s.minX
    const height = s.maxY - s.minY
    return {
      minX: s.minX + 0.2 * width,
      maxX: s.maxX - 0.2 * width,
      minY: s.minY + 0.2 * height,
      maxY: s.minY + 0.7 * height,
    }
  })
  const inset = 0.02 * (highZ - lowZ)
  return {
    minZ: lowZ + inset,
    maxZ: highZ - inset,
    startZ: lowZ,
    step: SLICE,
    slices,
  }
}

function narrowest(a: Slice | null, b: Slice | null): Slice | null {
  if (!a || !b) return a ?? b
  return {
    minX: Math.max(a.minX, b.minX),
    maxX: Math.min(a.maxX, b.maxX),
    minY: Math.max(a.minY, b.minY),
    maxY: Math.min(a.maxY, b.maxY),
  }
}

/** The allowed x and y at `z` (clamped to the room's length). */
function sliceAt(room: Room, z: number): Slice {
  const i = Math.floor((z - room.startZ) / room.step)
  return room.slices[Math.min(room.slices.length - 1, Math.max(0, i))]!
}

/** Moves a point into the room, the shortest way. */
export function clampToRoom(room: Room, point: Vector3): Vector3 {
  point.z = Math.min(room.maxZ, Math.max(room.minZ, point.z))
  const s = sliceAt(room, point.z)
  point.x = Math.min(s.maxX, Math.max(s.minX, point.x))
  point.y = Math.min(s.maxY, Math.max(s.minY, point.y))
  return point
}

/**
 * World-space vertices of the meshes of these nodes, whether drawn or not:
 * an interior view does not draw the space it is in.
 */
export function spacePoints(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  ids: ReadonlySet<string>,
): Vector3[] {
  root.updateWorldMatrix(true, true)
  const points: Vector3[] = []
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return
    for (let o: Object3D | null = object; o; o = o.parent) {
      const name = gltfName(o)
      if (!isNodeId(name)) continue
      if (!ids.has(name)) return
      const position = object.geometry.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        points.push(
          new Vector3()
            .fromBufferAttribute(position, i)
            .applyMatrix4(object.matrixWorld),
        )
      }
      return
    }
  })
  return points
}

/**
 * The view from the back of the room, looking forward (+z) along it, or aft
 * with `aft`, in the middle of its width at three quarters of the height the
 * camera may take there: the far end of the space in view.
 */
export function interiorView(room: Room, aft = false): CameraView {
  const z = aft ? room.maxZ : room.minZ
  const s = sliceAt(room, z)
  const position = new Vector3(
    (s.minX + s.maxX) / 2,
    s.minY + 0.75 * (s.maxY - s.minY),
    z,
  )
  return {
    position,
    target: position.clone().setZ(z + (aft ? -LOOK_AHEAD : LOOK_AHEAD)),
  }
}

/**
 * Keeps a camera in the room: moves its target into the room, and the camera
 * with it, so the camera stays within `LOOK_AHEAD` of it. Returns whether
 * anything moved.
 */
export function keepInside(
  room: Room,
  position: Vector3,
  target: Vector3,
): boolean {
  const shift = clampToRoom(room, target.clone()).sub(target)
  if (shift.lengthSq() === 0) return false
  target.add(shift)
  position.add(shift)
  return true
}

/**
 * Moves a camera and its target `distance` metres along the level part of
 * its look direction, as a walk along the deck, then keeps both in the room.
 */
export function walk(
  room: Room,
  position: Vector3,
  target: Vector3,
  distance: number,
): void {
  const ahead = target.clone().sub(position).setY(0)
  if (ahead.lengthSq() === 0) return
  ahead.setLength(distance)
  position.add(ahead)
  target.add(ahead)
  keepInside(room, position, target)
}
