// Opening doors (Phase 3 step 5): a node object that carries how it opens in
// its glTF extras turns about its hinge. The door's origin is on the hinge
// line (ADR 0005), so turning the object turns the door about the hinge;
// geometry never moves, so picking, highlight and bounds follow the door.
import { Quaternion, Vector3, type Object3D } from 'three'
import { gltfName } from './nodeId.ts'

/** How a door opens: a turn of `angle` radians about `axis`, through its origin. */
export interface DoorMotion {
  /** Unit axis in the frame of the object's parent (the model's, at the top). */
  readonly axis: Vector3
  readonly angle: number
}

/**
 * The glTF extras `opens` of a node object, read by GLTFLoader into
 * `userData.opens`: `{ axis: [x, y, z], angle: degrees }`, the hinge axis in
 * the model's frame (ADR 0005) and the opening angle, turning by the right
 * hand rule. Null when the object has none or it is malformed.
 */
export function doorMotion(object: Object3D): DoorMotion | null {
  const value: unknown = object.userData.opens
  if (typeof value !== 'object' || value === null) return null
  const { axis, angle } = value as { axis?: unknown; angle?: unknown }
  if (
    !Array.isArray(axis) ||
    axis.length !== 3 ||
    !axis.every((v) => typeof v === 'number' && Number.isFinite(v)) ||
    typeof angle !== 'number' ||
    !Number.isFinite(angle)
  ) {
    return null
  }
  const unit = new Vector3(...(axis as [number, number, number]))
  if (unit.lengthSq() === 0) return null
  return { axis: unit.normalize(), angle: (angle * Math.PI) / 180 }
}

/** One door: its object, how it opens, and how it sits when closed. */
export interface Door {
  readonly id: string
  readonly object: Object3D
  readonly motion: DoorMotion
  readonly closed: Quaternion
}

/** How each door object sat when first found: closed. */
const closedPoses = new WeakMap<Object3D, Quaternion>()

/**
 * The doors of a model: each node object with a valid `opens`. Each one's
 * closed pose is how it sat the first time it was found, so finding the
 * doors again while they are open does not take the open pose for closed.
 */
export function findDoors(
  root: Object3D,
  isNodeId: (id: string) => boolean,
): Door[] {
  const doors: Door[] = []
  root.traverse((object) => {
    const id = gltfName(object)
    if (!isNodeId(id)) return
    const motion = doorMotion(object)
    if (motion) {
      let closed = closedPoses.get(object)
      if (!closed) {
        closed = object.quaternion.clone()
        closedPoses.set(object, closed)
      }
      doors.push({ id, object, motion, closed })
    }
  })
  return doors
}

/**
 * Turns each door `open` of the way (0 closed, 1 fully open) about its hinge.
 * At 0 each door is exactly as it was found.
 */
export function applyDoors(doors: readonly Door[], open: number): void {
  const k = Math.min(1, Math.max(0, open))
  const turn = new Quaternion()
  for (const { object, motion, closed } of doors) {
    turn.setFromAxisAngle(motion.axis, motion.angle * k)
    object.quaternion.copy(closed).premultiply(turn)
  }
}
