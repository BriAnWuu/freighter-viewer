// Exploded view (Phase 3 step 3, decision D1): node objects move apart along
// offsets worked out at run time from the drawn model, or authored per object
// where the worked-out direction is wrong. Object positions move, never
// geometry, so picking, highlight and bounds follow the moved objects.
import { Box3, Matrix3, Vector3, type Object3D } from 'three'
import { gltfName } from './nodeId.ts'

/**
 * How far an object at its parent's bounds moves at factor 1, as a share of
 * the parent's reach from its centre toward the object (see `explodeOffset`).
 */
export const SPREAD = 1

/** One object an explosion moves: where it rests, and its offset at factor 1. */
export interface ExplodeStep {
  readonly object: Object3D
  /** The object's position at rest, in its parent's frame. */
  readonly home: Vector3
  /** The offset at factor 1, in its parent's frame. */
  readonly offset: Vector3
}

export type Explosion = readonly ExplodeStep[]

/**
 * An authored offset (D1 b): the glTF extras `explode` of a node object, read
 * by GLTFLoader into `userData.explode`: `[x, y, z]` in metres at factor 1, in
 * the model's frame (ADR 0005). Null when the object has none, or it is not
 * three finite numbers.
 */
export function authoredOffset(object: Object3D): Vector3 | null {
  const value: unknown = object.userData.explode
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    return null
  }
  return new Vector3(...(value as [number, number, number]))
}

/**
 * The worked-out offset at factor 1 (D1 a), in the model's frame, of an
 * object whose drawn meshes span `box`, exploding away from `parent` (the
 * drawn bounds of what it moves away from).
 *
 * The object's centre is measured from the parent's, on each axis in units of
 * the parent's half size, so a long fuselage pushes its windows out sideways
 * rather than along its length. The direction is that measure's; the distance
 * is `SPREAD` times the parent's reach in that direction (from its centre to
 * its bounds), scaled by how far out the object is: none at the centre, the
 * whole reach at the bounds. Objects spread in proportion, and one centred on
 * its parent does not move.
 */
export function explodeOffset(box: Box3, parent: Box3): Vector3 {
  const centre = parent.getCenter(new Vector3())
  const half = parent.getSize(new Vector3()).multiplyScalar(0.5)
  const away = box.getCenter(new Vector3()).sub(centre)
  const direction = new Vector3(
    half.x > 0 ? away.x / half.x : 0,
    half.y > 0 ? away.y / half.y : 0,
    half.z > 0 ? away.z / half.z : 0,
  )
  const out = direction.length()
  if (out < 1e-6) return new Vector3()
  direction.divideScalar(out)
  const reach = Math.min(
    ...(['x', 'y', 'z'] as const)
      .filter((axis) => Math.abs(direction[axis]) > 1e-9)
      .map((axis) => half[axis] / Math.abs(direction[axis])),
  )
  return direction.multiplyScalar(SPREAD * out * reach)
}

/** The bounds of an object's visible meshes, itself and all below it. */
export function drawnBounds(object: Object3D): Box3 {
  const box = new Box3()
  object.traverseVisible((o) => {
    if ('isMesh' in o && o.isMesh) box.expandByObject(o, true)
  })
  return box
}

/**
 * Plans an explosion of the node objects whose IDs are in scope (`inScope`),
 * from the model at rest: call it with every object at home (apply factor 0
 * to the last explosion first).
 *
 * Each object in scope with something drawn moves away from the nearest node
 * object above it that is also in scope, or, with none, from the drawn
 * bounds of everything in scope together, so the scope's own object stays
 * put. Offsets are relative to the parent object, so nested objects move with
 * their parent and then apart from it: a gear leg moves away from the
 * aircraft, and its parts away from the leg.
 */
export function planExplosion(
  root: Object3D,
  isNodeId: (id: string) => boolean,
  inScope: (id: string) => boolean,
): Explosion {
  root.updateWorldMatrix(true, true)
  const objects: { object: Object3D; box: Box3; above: Object3D | null }[] = []
  const visit = (object: Object3D, above: Object3D | null) => {
    if (!object.visible) return
    let next = above
    const id = gltfName(object)
    if (isNodeId(id) && inScope(id)) {
      const box = drawnBounds(object)
      if (!box.isEmpty()) objects.push({ object, box, above })
      next = object
    }
    for (const child of object.children) visit(child, next)
  }
  visit(root, null)

  const all = new Box3()
  for (const { box } of objects) all.union(box)
  const boxes = new Map(objects.map(({ object, box }) => [object, box]))

  const steps: ExplodeStep[] = []
  for (const { object, box, above } of objects) {
    const world =
      authoredOffset(object) ??
      explodeOffset(box, above ? boxes.get(above)! : all)
    if (world.lengthSq() === 0) continue
    steps.push({
      object,
      home: object.position.clone(),
      offset: toParentFrame(object, world),
    })
  }
  return steps
}

/**
 * Moves each object of an explosion to its home plus its offset times
 * `factor` (0 to 1). Factor 0 puts every object back exactly where it was.
 */
export function applyExplosion(explosion: Explosion, factor: number): void {
  const f = Math.min(1, Math.max(0, factor))
  for (const { object, home, offset } of explosion) {
    if (f === 0) object.position.copy(home)
    else object.position.copy(home).addScaledVector(offset, f)
    object.updateMatrix()
  }
}

/** A direction in the model's frame, in the frame of the object's parent. */
function toParentFrame(object: Object3D, world: Vector3): Vector3 {
  if (!object.parent) return world.clone()
  const toLocal = new Matrix3()
    .setFromMatrix4(object.parent.matrixWorld)
    .invert()
  return world.clone().applyMatrix3(toLocal)
}
