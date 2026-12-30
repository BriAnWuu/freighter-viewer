// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import {
  BoxGeometry,
  Group,
  Mesh,
  Raycaster,
  Vector3,
  type Object3D,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { applyDoors, doorMotion, findDoors, type Door } from './doors.ts'
import { resolveNodeId } from './nodeId.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

/** A door hinged along its top edge at y = 2, hanging 2 m down, in +X. */
function door(opens: unknown = { axis: [0, 0, 1], angle: 90 }) {
  const root = new Group()
  const node = new Group()
  node.name = 'd'
  node.position.set(1, 2, 0)
  node.userData.opens = opens
  const panel = new Mesh(new BoxGeometry(0.1, 2, 1))
  panel.name = 'd/panel'
  panel.position.set(0, -1, 0)
  node.add(panel)
  root.add(node)
  return { root, node, panel }
}

const world = (object: Object3D, local: Vector3) => {
  object.updateWorldMatrix(true, false)
  return local.clone().applyMatrix4(object.matrixWorld)
}

describe('doorMotion', () => {
  it('reads the axis and the angle, in radians', () => {
    const motion = doorMotion(door({ axis: [0, 0, -2], angle: 45 }).node)!
    expect(motion.axis.toArray()).toEqual([0, 0, -1])
    expect(motion.angle).toBeCloseTo(Math.PI / 4)
  })

  it('has none without extras', () => {
    const { node } = door()
    delete node.userData.opens
    expect(doorMotion(node)).toBeNull()
  })

  it.each([
    null,
    'open',
    { axis: [0, 0, 1] },
    { axis: [0, 1], angle: 10 },
    { axis: [0, 0, 0], angle: 10 },
    { axis: [0, 'z', 1], angle: 10 },
    { axis: [0, 0, 1], angle: Infinity },
  ])('has none for %j', (opens) => {
    expect(doorMotion(door(opens).node)).toBeNull()
  })
})

describe('applyDoors', () => {
  it('turns a door about its hinge: the hinge stays, the free edge swings out', () => {
    const { root, node, panel } = door()
    const doors = findDoors(root, (id) => id === 'd')
    expect(doors.map((d) => d.id)).toEqual(['d'])
    const hingeEnd = world(node, new Vector3(0, 0, 0.5))
    applyDoors(doors, 1)
    expect(
      world(node, new Vector3(0, 0, 0.5)).distanceTo(hingeEnd),
    ).toBeLessThan(1e-9)
    // The free edge, 2 m below the hinge, is now 2 m out from it (+90° about +Z
    // takes -Y to +X).
    const edge = world(panel, new Vector3(0, -1, 0))
    expect(edge.x).toBeCloseTo(3)
    expect(edge.y).toBeCloseTo(2)
  })

  it('goes part way, and back exactly', () => {
    const { root, node } = door()
    const doors = findDoors(root, () => true)
    const closed = node.quaternion.clone()
    applyDoors(doors, 0.5)
    expect(node.quaternion.angleTo(closed)).toBeCloseTo(Math.PI / 4)
    applyDoors(doors, 2)
    expect(node.quaternion.angleTo(closed)).toBeCloseTo(Math.PI / 2)
    applyDoors(doors, 0)
    expect(node.quaternion.equals(closed)).toBe(true)
  })

  it('keeps the closed pose when the doors are found again while open', () => {
    const { root, node } = door()
    const closed = node.quaternion.clone()
    applyDoors(
      findDoors(root, () => true),
      1,
    )
    applyDoors(
      findDoors(root, () => true),
      0,
    )
    expect(node.quaternion.equals(closed)).toBe(true)
  })
})

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('A330-200F doors', () => {
  let gltf: GLTF
  let ids: Set<string>
  let doors: Door[]
  const isNodeId = (id: string) => ids.has(id)

  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    const lookups = buildLookups(
      applyOptions(bundle, defaultSelection(bundle.aircraft)),
    )
    ids = new Set(bundle.nodes.map((n) => n.id))
    applyNodeVisibility(gltf.scene, isNodeId, (n) => !!lookups.node(n))
    doors = findDoors(gltf.scene, isNodeId)
  })

  /** World-space vertices of a door's panel. */
  function panel(d: Door): Vector3[] {
    d.object.updateWorldMatrix(true, true)
    const points: Vector3[] = []
    d.object.traverse((o) => {
      if (!(o instanceof Mesh)) return
      const position = o.geometry.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        points.push(
          new Vector3()
            .fromBufferAttribute(position, i)
            .applyMatrix4(o.matrixWorld),
        )
      }
    })
    return points
  }

  it('opens the main deck, forward and aft cargo doors, not the bulk door', () => {
    expect(doors.map((d) => d.id).sort()).toEqual([
      'a330-200f.aft-cargo-door',
      'a330-200f.fwd-cargo-door',
      'a330-200f.main-deck-cargo-door',
    ])
  })

  it('keeps each hinge line where it is while the door turns', () => {
    for (const d of doors) {
      const ends = [-1, 1].map((k) => new Vector3(0, 0, k))
      const before = ends.map((e) => world(d.object, e))
      for (const k of [0.3, 0.7, 1]) {
        applyDoors(doors, k)
        ends.forEach((e, i) =>
          expect(world(d.object, e).distanceTo(before[i]!), d.id).toBeLessThan(
            1e-6,
          ),
        )
      }
      applyDoors(doors, 0)
    }
  })

  it('swings each door up and out, its free edge higher and farther from the centreline', () => {
    for (const d of doors) {
      const low = (points: Vector3[]) =>
        points.reduce((a, b) => (b.y < a.y ? b : a))
      const closed = low(panel(d))
      applyDoors(doors, 1)
      const open = panel(d)
      const lowest = low(open)
      const outmost = Math.max(...open.map((p) => Math.abs(p.x)))
      applyDoors(doors, 0)
      expect(lowest.y, d.id).toBeGreaterThan(closed.y + 0.5)
      expect(outmost, d.id).toBeGreaterThan(Math.abs(closed.x) + 1)
    }
  })

  it('opens onto the hole cut behind each door', () => {
    // A ray from outside at the middle of each door's clear opening: the door
    // when closed; through the hole, past the skin, when open.
    const raycaster = new Raycaster()
    for (const d of doors) {
      const hinge = world(d.object, new Vector3())
      const side = Math.sign(hinge.x)
      const middle = new Vector3(0, hinge.y - 0.8, hinge.z)
      raycaster.set(middle.clone().setX(side * 50), new Vector3(-side, 0, 0))
      const first = () => {
        gltf.scene.updateWorldMatrix(true, true)
        return raycaster
          .intersectObject(gltf.scene, true)
          .find((h) => h.object.visible)!
      }
      expect(resolveNodeId(first().object, isNodeId), d.id).toBe(d.id)
      applyDoors(doors, 1)
      const through = first()
      applyDoors(doors, 0)
      expect(resolveNodeId(through.object, isNodeId), d.id).not.toBe(d.id)
      // Well inside the skin (about 2.8 m from the centreline there).
      expect(Math.abs(through.point.x), d.id).toBeLessThan(2.5)
    }
  })
})
