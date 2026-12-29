// @vitest-environment node
// Exploded view (Phase 3 step 3): worked-out and authored offsets (D1), a
// single factor, and exact restore at 0.
import { readFileSync } from 'node:fs'
import { Box3, BoxGeometry, Group, Mesh, Vector3, type Object3D } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  SPREAD,
  applyExplosion,
  authoredOffset,
  explodeOffset,
  planExplosion,
} from './explode.ts'
import { gltfName } from './nodeId.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const box = (min: [number, number, number], max: [number, number, number]) =>
  new Box3(new Vector3(...min), new Vector3(...max))

describe('explodeOffset', () => {
  const parent = box([-1, -1, -10], [1, 1, 10])

  it('leaves an object centred on its parent in place', () => {
    expect(explodeOffset(box([-0.5, -0.5, -1], [0.5, 0.5, 1]), parent)).toEqual(
      new Vector3(),
    )
  })

  it('moves an object at the parent bounds by the reach to them', () => {
    const offset = explodeOffset(
      box([0.8, -0.2, -0.2], [1.2, 0.2, 0.2]),
      parent,
    )
    expect(offset.x).toBeCloseTo(SPREAD * 1)
    expect(offset.y).toBeCloseTo(0)
    expect(offset.z).toBeCloseTo(0)
  })

  it('pushes off a long parent sideways, not along its length', () => {
    // At the side, half way to the end: a plain direction from the centre
    // would point five times as far along z as out.
    const offset = explodeOffset(box([0.9, -0.1, 4.9], [1.1, 0.1, 5.1]), parent)
    expect(offset.x).toBeGreaterThan(offset.z)
    expect(offset.x).toBeGreaterThan(0)
  })

  it('moves objects further out further', () => {
    const near = explodeOffset(box([0.2, -0.1, -0.1], [0.4, 0.1, 0.1]), parent)
    const far = explodeOffset(box([0.6, -0.1, -0.1], [0.8, 0.1, 0.1]), parent)
    expect(far.x).toBeCloseTo(near.x * (0.7 / 0.3))
  })
})

describe('authoredOffset', () => {
  const withExtras = (explode: unknown) => {
    const o = new Group()
    o.userData.explode = explode
    return o
  }

  it('reads three numbers from the extras', () => {
    expect(authoredOffset(withExtras([0, -2, 0.5]))).toEqual(
      new Vector3(0, -2, 0.5),
    )
  })

  it.each([undefined, [0, 1], [0, 'a', 1], [0, Number.NaN, 1], { x: 1 }])(
    'ignores %j',
    (explode) => {
      expect(authoredOffset(withExtras(explode))).toBeNull()
    },
  )
})

/** A node object with one unit-cube part at `at`, in its parent's frame. */
function node(id: string, at: [number, number, number], size = 1): Group {
  const object = new Group()
  object.name = id
  object.position.set(...at)
  const part = new Mesh(new BoxGeometry(size, size, size))
  part.name = `${id}/part`
  object.add(part)
  return object
}

const isNodeId = (id: string) => !id.includes('/') && id !== ''
const all = () => true

/** A body with a part on its side, and a leg holding two parts. */
function scene() {
  const root = new Group()
  const body = node('body', [0, 0, 0], 4)
  const side = node('side', [1.5, 0, 0], 0.5)
  body.add(side)
  const leg = new Group()
  leg.name = 'leg'
  leg.position.set(0, -6, 0)
  const strut = node('strut', [0, 0, 0])
  const wheel = node('wheel', [0, 0, 0])
  wheel.userData.explode = [0, -3, 0]
  leg.add(strut, wheel)
  root.add(body, leg)
  return { root, body, side, leg, strut, wheel }
}

const matrices = (root: Object3D) => {
  root.updateWorldMatrix(true, true)
  const out: number[][] = []
  root.traverse((o) => out.push([...o.matrixWorld.elements]))
  return out
}

describe('planExplosion and applyExplosion', () => {
  it('moves parts away from the node object above them', () => {
    const { root, side } = scene()
    const plan = planExplosion(
      root,
      isNodeId,
      (id) => id === 'body' || id === 'side',
    )
    expect(plan.map((s) => s.object)).toEqual([side])
    applyExplosion(plan, 1)
    // Straight out from the body's centre: as far again as it is from it.
    expect(side.position.x).toBeCloseTo(1.5 + SPREAD * 1.5)
    expect(side.position.y).toBeCloseTo(0)
  })

  it('uses an authored offset in place of the worked-out one', () => {
    const { root, wheel, strut } = scene()
    const plan = planExplosion(
      root,
      isNodeId,
      (id) => id.startsWith('leg') || id === 'strut' || id === 'wheel',
    )
    applyExplosion(plan, 0.5)
    expect(wheel.position.toArray()).toEqual([0, -1.5, 0])
    // The strut shares the wheel's centre: worked out, it stays.
    expect(strut.position.toArray()).toEqual([0, 0, 0])
  })

  it('moves nested objects with their parent, then apart from it', () => {
    const { root, leg, wheel } = scene()
    const plan = planExplosion(root, isNodeId, all)
    applyExplosion(plan, 1)
    root.updateWorldMatrix(true, true)
    expect(leg.position.y).toBeLessThan(-6)
    const world = wheel.getWorldPosition(new Vector3())
    expect(world.y).toBeCloseTo(leg.position.y - 3)
  })

  it('gives offsets in the parent frame', () => {
    const { root, leg, wheel } = scene()
    leg.scale.set(2, 2, 2)
    const plan = planExplosion(root, isNodeId, (id) => id === 'wheel')
    applyExplosion(plan, 1)
    root.updateWorldMatrix(true, true)
    expect(wheel.getWorldPosition(new Vector3()).y).toBeCloseTo(-6 - 3)
  })

  it('leaves out objects out of scope, hidden, or with nothing drawn', () => {
    const { root, side, strut, wheel } = scene()
    side.visible = false
    strut.children[0]!.visible = false
    const plan = planExplosion(root, isNodeId, (id) => id !== 'wheel')
    expect(plan.map((s) => gltfName(s.object))).not.toContain('side')
    expect(plan.map((s) => gltfName(s.object))).not.toContain('strut')
    expect(plan.map((s) => s.object)).not.toContain(wheel)
  })

  it('restores every matrix exactly at factor 0, and clamps the factor', () => {
    const { root, wheel } = scene()
    const before = matrices(root)
    const plan = planExplosion(root, isNodeId, all)
    applyExplosion(plan, 0.37)
    expect(matrices(root)).not.toEqual(before)
    applyExplosion(plan, 0)
    expect(matrices(root)).toEqual(before)
    applyExplosion(plan, 7)
    const full = wheel.position.clone()
    applyExplosion(plan, 1)
    expect(wheel.position).toEqual(full)
  })
})

describe('A330-200F authored offsets', () => {
  let gltf: GLTF
  beforeAll(async () => {
    gltf = await loadGlb(repoPath('assets/3d-models/a330-200f/a330-200f.glb'))
  })

  it('carries every offset of layout.json into the model', () => {
    const layout = JSON.parse(
      readFileSync(repoPath('assets/3d-models/a330-200f/layout.json'), 'utf8'),
    ) as { objects: { id: string; explode?: number[] }[] }
    const authored = layout.objects.filter((o) => o.explode)
    expect(authored.length).toBe(14)
    const objects = new Map<string, Object3D>()
    gltf.scene.traverse((o) => objects.set(gltfName(o), o))
    for (const { id, explode } of authored) {
      expect(authoredOffset(objects.get(id)!)?.toArray(), id).toEqual(explode)
    }
    const others = [...objects.values()].filter(
      (o) => !authored.some((a) => a.id === gltfName(o)),
    )
    expect(others.filter((o) => authoredOffset(o) !== null)).toEqual([])
  })
})
