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
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { viewPreset, type ViewPresetId } from './camera.ts'
import {
  clampToRoom,
  INTERIOR_NEAR,
  interiorRoom,
  interiorView,
  keepInside,
  LOOK_AHEAD,
  spacePoints,
  walk,
  type Room,
} from './interior.ts'
import { pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

/** The corners of a box-shaped space. */
const corners = (
  min: [number, number, number],
  max: [number, number, number],
) =>
  [0, 1].flatMap((i) =>
    [0, 1].flatMap((j) =>
      [0, 1].map(
        (k) =>
          new Vector3(
            i ? max[0] : min[0],
            j ? max[1] : min[1],
            k ? max[2] : min[2],
          ),
      ),
    ),
  )

/** A space that narrows aft: 4 m wide at z = 0, 2 m wide at z = -50. */
function tapered(): Vector3[] {
  const points: Vector3[] = []
  for (let z = 0; z >= -50; z -= 5) {
    const half = 2 - (-z / 50) * 1
    points.push(...corners([-half, 0, z], [half, 2, z]))
  }
  return points
}

describe('interiorRoom', () => {
  it('keeps to the middle of the width, the lower part of the height and almost the whole length', () => {
    const room = interiorRoom(corners([-2, 0, -50], [2, 2, 0]))!
    expect(room.minZ).toBe(-49)
    expect(room.maxZ).toBe(-1)
    const p = clampToRoom(room, new Vector3(5, 5, 5))
    expect(p.toArray()).toEqual([1.2, 1.4, -1])
    const q = clampToRoom(room, new Vector3(-5, -5, -60))
    expect(q.toArray()).toEqual([-1.2, 0.4, -49])
  })

  it('narrows where the space does', () => {
    const room = interiorRoom(tapered())!
    const wide = clampToRoom(room, new Vector3(9, 1, -2))
    const narrow = clampToRoom(room, new Vector3(9, 1, -48))
    expect(wide.x).toBeGreaterThan(1)
    expect(narrow.x).toBeLessThan(0.65)
  })

  it('has no room in no space', () => {
    expect(interiorRoom([])).toBeNull()
  })
})

describe('interiorView', () => {
  const room = interiorRoom(corners([-1, 0, -40], [1, 2, -10]))!

  it('stands at the back of the room, looking along it', () => {
    const view = interiorView(room)
    expect(view.position.x).toBeCloseTo(0)
    expect(view.position.y).toBeCloseTo(0.4 + 0.75)
    expect(view.position.z).toBeCloseTo(-39.4)
    expect(view.target.z - view.position.z).toBeCloseTo(LOOK_AHEAD)
  })

  it('looks the other way from the other end', () => {
    const view = interiorView(room, true)
    expect(view.position.z).toBeCloseTo(-10.6)
    expect(view.target.z - view.position.z).toBeCloseTo(-LOOK_AHEAD)
  })
})

describe('keepInside', () => {
  const room = interiorRoom(corners([-2, 0, -10], [2, 2, 0]))!

  it('leaves a camera in the room alone', () => {
    const position = new Vector3(0, 1, -5)
    const target = new Vector3(0, 1, -4.9)
    expect(keepInside(room, position, target)).toBe(false)
    expect(position.toArray()).toEqual([0, 1, -5])
  })

  it('brings the target back to the wall, and the camera with it', () => {
    const position = new Vector3(3, 1, -5)
    const target = new Vector3(3.1, 1, -5)
    expect(keepInside(room, position, target)).toBe(true)
    expect(target.x).toBeCloseTo(1.2)
    expect(position.x).toBeCloseTo(1.1)
  })
})

describe('walk', () => {
  const room = interiorRoom(corners([-2, 0, -10], [2, 2, 0]))!

  it('moves level along the look direction, even looking down', () => {
    const position = new Vector3(0, 1, -8)
    const target = new Vector3(0, 0.95, -7.95)
    walk(room, position, target, 3)
    expect(position.y).toBe(1)
    expect(position.z).toBeCloseTo(-5)
    expect(target.z).toBeCloseTo(-4.95)
  })

  it('backs up with a negative distance and stops at the end wall', () => {
    const position = new Vector3(0, 1, -8)
    const target = new Vector3(0, 1, -7.9)
    walk(room, position, target, -20)
    expect(target.z).toBeCloseTo(-9.8)
    expect(position.z).toBeCloseTo(-9.9)
  })
})

describe('spacePoints', () => {
  const node = (name: string, at: number, visible = true): Object3D => {
    const group = new Group()
    group.name = name
    const mesh = new Mesh(new BoxGeometry(2, 2, 2))
    mesh.name = `${name}/part`
    mesh.position.x = at
    mesh.visible = visible
    group.add(mesh)
    return group
  }

  it('collects the vertices of the given nodes, drawn or not', () => {
    const root = new Group()
    root.add(node('a', 0, false), node('b', 10))
    const isNodeId = (id: string) => id === 'a' || id === 'b'
    const xs = spacePoints(root, isNodeId, new Set(['a'])).map((p) => p.x)
    expect(xs.length).toBeGreaterThan(0)
    expect(Math.min(...xs)).toBe(-1)
    expect(Math.max(...xs)).toBe(1)
  })
})

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('A330-200F interior views', () => {
  let gltf: GLTF
  let ids: Set<string>
  let lookups: AircraftLookups
  const isNodeId = (id: string) => ids.has(id)
  const subtree = (slug: string) =>
    lookups.subtree(`a330-200f.${slug}`).map((n) => n.id)

  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    lookups = buildLookups(
      applyOptions(bundle, defaultSelection(bundle.aircraft)),
    )
    ids = new Set(bundle.nodes.map((n) => n.id))
  })

  /** The room and view of an interior preset, drawn as the viewer draws it. */
  function enter(id: ViewPresetId) {
    const preset = viewPreset(id)
    const around = new Set(
      [preset.inside!, ...(preset.hides ?? [])].flatMap(subtree),
    )
    applyNodeVisibility(
      gltf.scene,
      isNodeId,
      (n) => lookups.node(n) !== undefined,
      (n) => !around.has(n),
    )
    const room = interiorRoom(
      spacePoints(gltf.scene, isNodeId, new Set(subtree(preset.inside!))),
    )!
    return { room, view: interiorView(room) }
  }

  /** The node first hit from `from` along `direction`, and how far away. */
  function look(from: Vector3, direction: Vector3) {
    const raycaster = new Raycaster(from, direction.clone().normalize())
    const hits = raycaster.intersectObject(gltf.scene, true).filter((h) => {
      for (let o: Object3D | null = h.object; o; o = o.parent) {
        if (!o.visible) return false
      }
      return true
    })
    return { id: pickNodeId(hits, isNodeId), distance: hits[0]?.distance }
  }

  /** Points across the room every metre of its length, at its edges. */
  function across(room: Room): Vector3[] {
    const points: Vector3[] = []
    for (let z = room.minZ; z <= room.maxZ; z += 1) {
      for (const x of [-99, 0, 99])
        for (const y of [-99, 99])
          points.push(clampToRoom(room, new Vector3(x, y, z)))
    }
    return points
  }

  const SIDES = [
    new Vector3(1, 0, 0),
    new Vector3(-1, 0, 0),
    new Vector3(0, 1, 0),
    new Vector3(0, -1, 0),
    new Vector3(0, 0, 1),
    new Vector3(0, 0, -1),
  ]
  /** The camera's near plane inside, with room to spare. */
  const NEAR = 2 * INTERIOR_NEAR

  it.each(['main-deck', 'lower-deck'] as const)(
    'the %s view stands in the deck, looking forward along it',
    (id) => {
      const { room, view } = enter(id)
      expect(clampToRoom(room, view.position.clone())).toEqual(view.position)
      expect(view.target.z).toBeGreaterThan(view.position.z)
      // From the aft end, the deck's length is ahead.
      expect(view.position.z).toBe(room.minZ)
      expect(room.maxZ - room.minZ).toBeGreaterThan(30)
    },
  )

  it.each(['main-deck', 'lower-deck'] as const)(
    'everywhere in the %s room is walled in, clear of the near plane',
    (id) => {
      const { room } = enter(id)
      for (const point of across(room)) {
        for (const side of SIDES) {
          const { id: hit, distance } = look(point, side)
          // Something drawn of the aircraft's own (the skin, a floor, a
          // door) on every side, so the camera never sees out.
          expect(hit, `${point.toArray()} ${side.toArray()}`).not.toBeNull()
          expect(
            distance!,
            `${point.toArray()} ${side.toArray()} ${hit}`,
          ).toBeGreaterThan(NEAR)
        }
      }
    },
  )

  it('the main deck view looks down at its floor and out at the cargo door', () => {
    const { room, view } = enter('main-deck')
    expect(look(view.position, new Vector3(0, -1, 0)).id).toBe(
      'a330-200f.main-deck-floor',
    )
    // The door is on the left (+X), at the deck's forward end.
    const door = new Vector3(2.5, 6, -9.92)
    const from = new Vector3(0, door.y, Math.min(door.z, room.maxZ))
    expect(look(from, new Vector3(1, 0, 0)).id).toBe(
      'a330-200f.main-deck-cargo-door',
    )
  })

  it('the lower deck view looks down at its floor, past wing roots it does not draw', () => {
    const { room, view } = enter('lower-deck')
    expect(look(view.position, new Vector3(0, -1, 0)).id).toBe(
      'a330-200f.lower-deck-floor',
    )
    // Drawn, the wing roots would show inside, which is why the view hides them.
    const wings = new Set(subtree('wings'))
    applyNodeVisibility(
      gltf.scene,
      isNodeId,
      (n) => lookups.node(n) !== undefined,
      (n) => !subtree('lower-deck-cargo-compartments').includes(n),
    )
    const seen = across(room).some((point) =>
      SIDES.some((side) => wings.has(look(point, side).id ?? '')),
    )
    expect(seen).toBe(true)
  })
})
