// Exploded view (Phase 3 step 3, decision D1): node objects move apart along
// offsets worked out at run time from the drawn model, or authored per object
// where the worked-out direction is wrong. Object positions move, never
// geometry, so picking, highlight and bounds follow the moved objects.
import { Box3, Matrix3, Vector3, type Object3D } from 'three'
import { gltfName } from './nodeId.ts'

/**
 * How far an object moves at factor 1, as a share of its distance from its
 * parent's core (see `explodeOffset`).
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
 * The object moves straight out from the parent's core: the parent's bounds
 * shrunk on every axis by its smallest half size, which leaves the centre
 * line of a long fuselage, the mid-plane of a flat panel, or the centre of a
 * cube. So the fuselage pushes its windows out sideways rather than along its
 * length. The distance is `SPREAD` times the object's centre's distance from
 * the core: objects spread in proportion, and one on the core does not move.
 */
export function explodeOffset(box: Box3, parent: Box3): Vector3 {
  const half = parent.getSize(new Vector3()).multiplyScalar(0.5)
  const shrink = Math.min(half.x, half.y, half.z)
  const core = new Box3(
    parent.min.clone().addScalar(shrink),
    parent.max.clone().subScalar(shrink),
  )
  const centre = box.getCenter(new Vector3())
  const away = centre.clone().sub(core.clampPoint(centre, new Vector3()))
  if (away.length() < 1e-6) return new Vector3()
  return away.multiplyScalar(SPREAD)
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
 * object above it that is also in scope. Objects with none above them move
 * away from an anchor, which stays put: the one of them whose bounds hold the
 * centres of at least half of the others (the scope's own object; the
 * fuselage, for the whole aircraft). With no such object they spread from
 * the centre of everything in scope together (a group of doors). Offsets are relative to the
 * parent object, so nested objects move with their parent and then apart
 * from it: a gear leg moves away from the fuselage, and its parts away from
 * the leg. An authored offset replaces the worked-out one, except on the
 * anchor. An object with parts on both sides of the centreline also splits
 * into its two sides (see `sideSteps`), the anchor included.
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

  const boxes = new Map(objects.map(({ object, box }) => [object, box]))
  const top = objects.filter(({ above }) => above === null)
  const anchor = anchorOf(top)
  const all = new Box3()
  for (const { box } of top) all.union(box)
  const middle = all.isEmpty() ? new Vector3() : all.getCenter(new Vector3())
  const base = anchor
    ? boxes.get(anchor)!
    : new Box3(middle.clone(), middle.clone())

  const steps: ExplodeStep[] = []
  for (const { object, box, above } of objects) {
    if (object === anchor) continue
    const world =
      authoredOffset(object) ??
      explodeOffset(box, above ? boxes.get(above)! : base)
    if (world.lengthSq() === 0) continue
    steps.push({
      object,
      home: object.position.clone(),
      offset: toParentFrame(object, world),
    })
  }
  for (const { object } of objects) {
    steps.push(...sideSteps(object, isNodeId))
  }
  return steps
}

/**
 * Parts closer to the centreline than this, in metres, belong to neither
 * side (a fin, an antenna on the crown).
 */
const ON_CENTRELINE = 0.05

/**
 * Splits a node object whose parts lie on both sides of the aircraft's
 * centreline (x = 0, ADR 0005): the wings, the horizontal stabilizer, a row
 * of windows. Each side's parts move out as one, so a wing keeps its winglet,
 * by `SPREAD` times the distance of the side's centre from the centreline.
 * Parts on the centreline, and objects on one side only, stay together.
 */
function sideSteps(
  object: Object3D,
  isNodeId: (id: string) => boolean,
): ExplodeStep[] {
  const sides = new Map<number, { parts: Object3D[]; box: Box3 }>()
  for (const part of object.children) {
    if (!part.visible || isNodeId(gltfName(part))) continue
    const box = drawnBounds(part)
    if (box.isEmpty()) continue
    const x = box.getCenter(new Vector3()).x
    if (Math.abs(x) <= ON_CENTRELINE) continue
    const side = Math.sign(x)
    const group = sides.get(side) ?? { parts: [], box: new Box3() }
    group.parts.push(part)
    group.box.union(box)
    sides.set(side, group)
  }
  if (sides.size < 2) return []
  const steps: ExplodeStep[] = []
  for (const { parts, box } of sides.values()) {
    const world = new Vector3(SPREAD * box.getCenter(new Vector3()).x, 0, 0)
    for (const part of parts) {
      steps.push({
        object: part,
        home: part.position.clone(),
        offset: toParentFrame(part, world),
      })
    }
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

/**
 * The object whose bounds hold the centres of the most others, if that is at
 * least half of them; the first such, if several tie.
 */
function anchorOf(
  objects: readonly { object: Object3D; box: Box3 }[],
): Object3D | null {
  let best: Object3D | null = null
  let most = -1
  for (const { object, box } of objects) {
    const held = objects.filter(
      (o) =>
        o.object !== object &&
        box.containsPoint(o.box.getCenter(new Vector3())),
    ).length
    if (held > most) {
      best = object
      most = held
    }
  }
  return best && most * 2 >= objects.length - 1 ? best : null
}

/** A direction in the model's frame, in the frame of the object's parent. */
function toParentFrame(object: Object3D, world: Vector3): Vector3 {
  if (!object.parent) return world.clone()
  const toLocal = new Matrix3()
    .setFromMatrix4(object.parent.matrixWorld)
    .invert()
  return world.clone().applyMatrix3(toLocal)
}

/**
 * `value` moved toward `target` by at most `step`, landing on it exactly, for
 * animating the factor.
 */
export function stepToward(
  value: number,
  target: number,
  step: number,
): number {
  if (Math.abs(target - value) <= step) return target
  return value + Math.sign(target - value) * step
}
