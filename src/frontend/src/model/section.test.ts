// @vitest-environment node
import {
  Box3,
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Intersection,
  type Object3D,
  type Side,
} from 'three'
import { describe, expect, it } from 'vitest'
import {
  applySection,
  configuredBounds,
  describeSectionValue,
  isKept,
  meshesOf,
  SectionGhosts,
  sectionPlane,
  sectionPlanes,
  sectionPreset,
  sectionRanges,
  sectionScope,
  sectionView,
  snapToStop,
  stepStop,
  stopAt,
  unclipped,
  type SectionClip,
} from './section.ts'

const preset = (id: string) => sectionPreset(id)!
const clipOf = (
  planes: SectionClip['planes'],
  targets: SectionClip['targets'] = null,
): SectionClip => ({ planes, targets })

describe('sectionPlanes', () => {
  it('a cut keeps what is aft of a station', () => {
    const clip = clipOf(sectionPlanes(preset('fuselage-cross'), 20, 'cut'))
    expect(isKept(clip, new Vector3(0, 0, -25))).toBe(true)
    expect(isKept(clip, new Vector3(0, 0, -20))).toBe(true)
    expect(isKept(clip, new Vector3(0, 0, -15))).toBe(false)
  })

  it('a cut keeps what is right of a lengthwise plane', () => {
    const clip = clipOf([sectionPlane(preset('wing'), 10)])
    expect(isKept(clip, new Vector3(9, 0, 0))).toBe(true)
    expect(isKept(clip, new Vector3(-30, 0, 0))).toBe(true)
    expect(isKept(clip, new Vector3(11, 0, 0))).toBe(false)
  })

  it("a slice keeps a slab of the preset's thickness around the value", () => {
    // The fuselage cross-section's slice is 5 m.
    const planes = sectionPlanes(preset('fuselage-cross'), 20, 'slice')
    expect(planes).toHaveLength(2)
    const clip = clipOf(planes)
    const at = (station: number) => isKept(clip, new Vector3(0, 0, -station))
    expect([17.4, 17.6, 20, 22.4, 22.6].map(at)).toEqual([
      false,
      true,
      true,
      true,
      false,
    ])
  })

  it('slices have their fixed thicknesses', () => {
    const thickness = (id: string) => sectionPreset(id)!.slice
    expect(thickness('fuselage-cross')).toBe(5)
    expect(thickness('fuselage-long')).toBe(1.2)
    expect(thickness('wing')).toBe(2.5)
    expect(thickness('wing-cross')).toBe(2.5)
    expect(thickness('engine')).toBe(0.5)
    expect(thickness('engine-cross')).toBe(0.5)
  })

  it('keeps everything with no section, and what it does not cut', () => {
    expect(isKept(null, new Vector3(1e6, 0, 0))).toBe(true)
    const inside = new Group()
    const clip = clipOf([sectionPlane(preset('wing'), 0)], new Set([inside]))
    const far = new Vector3(5, 0, 0)
    expect(isKept(clip, far, inside)).toBe(false)
    expect(isKept(clip, far, new Group())).toBe(true)
  })
})

describe('unclipped', () => {
  it('drops hits on the cut-away side of what the section cuts', () => {
    const cut = new Group()
    const whole = new Group()
    const hit = (z: number, object: Object3D) =>
      ({ point: new Vector3(0, 0, z), object }) as Intersection
    const hits = [hit(-10, cut), hit(-10, whole), hit(-30, cut)]
    const clip = clipOf(
      [sectionPlane(preset('fuselage-cross'), 20)],
      new Set([cut]),
    )
    expect(unclipped(hits, clip)).toEqual([hits[1], hits[2]])
    expect(unclipped(hits, null)).toEqual(hits)
  })
})

describe('sectionRanges', () => {
  const boxes: Record<string, Box3> = {
    'p.fuselage': new Box3(new Vector3(-3, 0, -60), new Vector3(3, 6, 0)),
    'p.wings': new Box3(new Vector3(-30, 2, -35), new Vector3(30, 5, -15)),
    'p.engine-left': new Box3(new Vector3(8, 1, -22), new Vector3(11, 4, -16)),
    'p.fwd-cargo-door': new Box3(
      new Vector3(2.9, 1, -11),
      new Vector3(3.1, 3, -9),
    ),
    'p.main-landing-gear-left': new Box3(
      new Vector3(4, 0, -31),
      new Vector3(6, 4, -29),
    ),
  }
  const boundsOf = (id: string, within?: (p: Vector3) => boolean) => {
    const box = boxes[id]?.clone() ?? new Box3()
    // The test wing's root chord: z -30 to -20 at the fuselage's side.
    if (within && id === 'p.wings' && within(new Vector3(3, 0, 0))) {
      return new Box3(new Vector3(3, 2, -30), new Vector3(4, 5, -20))
    }
    return box
  }

  it('measures each preset on the model, with its landmarks', () => {
    const ranges = sectionRanges('p', boundsOf)
    expect(ranges['fuselage-cross']).toEqual({
      min: 0,
      max: 60,
      start: 21,
      stops: [
        { label: 'the forward cargo door', value: 10 },
        { label: 'the wing box', value: 25 },
        { label: 'the main gear', value: 30 },
      ],
    })
    expect(ranges['fuselage-long']).toMatchObject({ min: -3, max: 3, start: 0 })
    expect(ranges.wing).toEqual({
      min: 3,
      max: 30,
      start: 13.8,
      stops: [
        { label: 'the main gear', value: 5 },
        { label: 'the engine axis', value: 9.5 },
        { label: 'the wing tip', value: 30 },
      ],
    })
    expect(ranges.engine).toMatchObject({ min: 8, max: 11, start: 9.5 })
    // Across, as the fuselage: stations along the wings and the nacelle.
    expect(ranges['wing-cross']).toEqual({
      min: 15,
      max: 35,
      start: 25,
      stops: [
        { label: 'the wing box', value: 25 },
        { label: 'the main gear', value: 30 },
      ],
    })
    expect(ranges['engine-cross']).toEqual({
      min: 16,
      max: 22,
      start: 19,
      stops: [],
    })
  })

  it('spans a chosen node for every preset, keeping its landmarks within', () => {
    const ranges = sectionRanges('p', boundsOf, 'p.engine-left')
    expect(ranges['fuselage-cross']).toMatchObject({
      min: 16,
      max: 22,
      start: 19,
    })
    expect(ranges['fuselage-cross']!.stops).toEqual([])
    expect(ranges.wing).toMatchObject({ min: 8, max: 11 })
    expect(ranges.wing!.stops).toEqual([
      { label: 'the engine axis', value: 9.5 },
    ])
  })

  it('leaves out a preset whose part is not in the model', () => {
    const ranges = sectionRanges('p', (id, within) =>
      id === 'p.engine-left' ? new Box3() : boundsOf(id, within),
    )
    expect(ranges.engine).toBeUndefined()
    expect(ranges.wing!.stops.map((s) => s.label)).toEqual([
      'the main gear',
      'the wing tip',
    ])
  })
})

describe('landmark stops', () => {
  const stops = [
    { label: 'a', value: 10 },
    { label: 'b', value: 20 },
  ]
  it('snaps within a quarter metre, to the nearer stop', () => {
    expect(snapToStop(stops, 10.2)).toBe(10)
    expect(snapToStop(stops, 10.3)).toBe(10.3)
    expect(snapToStop(stops, 19.9)).toBe(20)
  })
  it('steps to the next stop either way, and names the one it is on', () => {
    expect(stepStop(stops, 10, 1)?.label).toBe('b')
    expect(stepStop(stops, 10, -1)).toBeUndefined()
    expect(stepStop(stops, 15, -1)?.label).toBe('a')
    expect(stepStop(stops, 20, 1)).toBeUndefined()
    expect(stopAt(stops, 20.001)?.label).toBe('b')
    expect(stopAt(stops, 20.1)).toBeUndefined()
  })
})

describe('describeSectionValue', () => {
  it('reads a station or a side', () => {
    expect(describeSectionValue('station', 20.04)).toBe('20.0 m from the nose')
    expect(describeSectionValue('x', 0.01)).toBe('on the centreline')
    expect(describeSectionValue('x', 9.42)).toBe('9.4 m left of the centreline')
    expect(describeSectionValue('x', -1.5)).toBe(
      '1.5 m right of the centreline',
    )
  })
})

/** Node objects, each with one cube part (`size` metres) at `at`. */
function scene() {
  const root = new Group()
  const make = (
    id: string,
    at: [number, number, number],
    size = 2,
    side: Side = FrontSide,
  ) => {
    const object = new Group()
    object.name = id
    object.position.set(...at)
    const mesh = new Mesh(
      new BoxGeometry(size, size, size),
      new MeshStandardMaterial({ side }),
    )
    mesh.name = `${id}/part`
    object.add(mesh)
    root.add(object)
    return mesh
  }
  return {
    root,
    near: make('near', [0, 0, 0]),
    far: make('far', [10, 0, 0], 2, DoubleSide),
    make,
  }
}

const isNodeId = (id: string) => !id.includes('/')
const material = (mesh: Mesh) => mesh.material as MeshStandardMaterial
const isCut = (mesh: Mesh) => 'SECTION_CUT' in (material(mesh).defines ?? {})

describe('applySection', () => {
  it('clips the whole model, and draws the cut faces of only what it cuts', () => {
    const { root, near, far } = scene()
    applySection(root, clipOf([sectionPlane(preset('wing'), 0.5)]))
    for (const mesh of [near, far]) {
      expect(material(mesh).clippingPlanes).toHaveLength(1)
    }
    expect(material(near).side).toBe(DoubleSide)
    expect(isCut(near)).toBe(true)
    expect(isCut(far)).toBe(false)
  })

  it('clips only its targets', () => {
    const { root, near, far } = scene()
    const planes = [sectionPlane(preset('wing'), 10.5)]
    applySection(root, clipOf(planes, new Set([near])))
    expect(material(near).clippingPlanes).toBe(planes)
    expect(material(far).clippingPlanes).toBeNull()
    expect(isCut(far)).toBe(false)
  })

  it('colours a slice on both of its planes', () => {
    const { root, near, far } = scene()
    applySection(root, clipOf(sectionPlanes(preset('engine'), 0, 'slice')))
    expect(material(near).clippingPlanes).toHaveLength(2)
    expect(isCut(near)).toBe(true)
    expect(isCut(far)).toBe(false)
  })

  it('follows a part that moves, and undoes it all with no section', () => {
    const { root, near, far } = scene()
    const clip = clipOf([sectionPlane(preset('wing'), 0.5)])
    applySection(root, clip)
    near.parent!.position.x = 20
    far.parent!.position.x = 0
    applySection(root, clip)
    expect(isCut(near)).toBe(false)
    expect(isCut(far)).toBe(true)
    applySection(root, null)
    for (const mesh of [near, far]) {
      expect(material(mesh).clippingPlanes).toBeNull()
      expect(isCut(mesh)).toBe(false)
    }
    expect(material(near).side).toBe(FrontSide)
    expect(material(far).side).toBe(DoubleSide)
  })
})

describe('configuredBounds', () => {
  it('covers the configured nodes, hidden or not', () => {
    const { root, near } = scene()
    near.parent!.visible = false
    const box = configuredBounds(
      root,
      isNodeId,
      (id) => id !== 'far',
      new Set(['near', 'far']),
    )
    expect(box.min.x).toBe(-1)
    expect(box.max.x).toBe(1)
  })

  it('takes only the points asked for', () => {
    const { root } = scene()
    const box = configuredBounds(
      root,
      isNodeId,
      () => true,
      new Set(['near', 'far']),
      (p) => p.x > 5,
    )
    expect(box.min.x).toBe(9)
  })
})

describe('sectionScope', () => {
  // A 10 m hull, a box inside it, a leg whose strut is inside but whose
  // wheel hangs out, and a box beside it.
  function hull() {
    const { root, make } = scene()
    root.clear()
    make('hull', [0, 0, 0], 10)
    make('cargo', [0, 0, 2], 3)
    make('strut', [2, -3, 0], 1)
    make('wheel', [2, -7, 0], 1)
    make('beside', [20, 0, 0], 2)
    const parents: Record<string, { id: string; kind: string }[]> = {
      cargo: [{ id: 'handling', kind: 'system' }],
      strut: [
        { id: 'leg', kind: 'assembly' },
        { id: 'gear', kind: 'system' },
      ],
      wheel: [
        { id: 'leg', kind: 'assembly' },
        { id: 'gear', kind: 'system' },
      ],
    }
    return { root, tree: { ancestors: (id: string) => parents[id] ?? [] } }
  }

  it('takes in what lies inside, whole assemblies only', () => {
    const { root, tree } = hull()
    const scope = sectionScope(
      root,
      isNodeId,
      () => true,
      tree,
      'hull',
      new Set(['hull']),
    )
    expect([...scope].sort()).toEqual(['cargo', 'hull'])
  })

  it('finds the meshes of a scope', () => {
    const { root } = hull()
    const meshes = meshesOf(root, isNodeId, new Set(['cargo']))
    expect([...meshes].map((m) => m.name)).toEqual(['cargo/part'])
  })
})

describe('SectionGhosts', () => {
  it('ghosts what is cut, cut-away side only, following its source', () => {
    const { root, near, far } = scene()
    const ghosts = new SectionGhosts()
    const planes = sectionPlanes(preset('engine'), 0, 'slice')
    ghosts.sync(clipOf(planes, new Set([near])), root, true)
    expect(ghosts.group.children).toHaveLength(1)
    const ghost = ghosts.group.children[0] as Mesh
    expect(ghost.geometry).toBe(near.geometry)
    // Drawn only outside the slab: clipped where it is inside both.
    expect(ghosts.material.clippingPlanes).toHaveLength(2)
    expect(ghosts.material.clipIntersection).toBe(true)
    expect(
      ghosts.material.clippingPlanes!.map((p) =>
        p.distanceToPoint(new Vector3()),
      ),
    ).toEqual([-0.25, -0.25])

    // Never picked.
    const hits: Intersection[] = []
    ghost.raycast(undefined as never, hits)
    expect(hits).toEqual([])

    near.parent!.position.x = 4
    root.updateWorldMatrix(true, true)
    near.parent!.visible = false
    ghosts.follow()
    expect(ghost.matrixWorld.elements[12]).toBe(4)
    expect(ghost.visible).toBe(false)

    ghosts.sync(clipOf(planes, null), root, true)
    expect(ghosts.group.children).toHaveLength(2)
    ghosts.sync(clipOf(planes, null), root, false)
    expect(ghosts.group.children).toHaveLength(0)
    void far
  })
})

describe('sectionView', () => {
  it('looks at the cut face from the side it cuts away', () => {
    const { root } = scene()
    root.clear()
    // A 20 m long, 4 m wide box along z.
    const body = new Mesh(new BoxGeometry(4, 4, 20, 1, 1, 20))
    body.position.z = -10
    root.add(body)
    const clip = clipOf(sectionPlanes(preset('fuselage-cross'), 5, 'cut'))
    const view = sectionView(root, clip, 40, 1.5)!
    const look = view.target.clone().sub(view.position).normalize()
    // Mostly aft (into the kept side), a little down and to the right.
    expect(look.z).toBeLessThan(-0.8)
    expect(look.y).toBeLessThan(0)
    expect(look.x).toBeLessThan(0)
    expect(view.position.z).toBeGreaterThan(-5)
    // It frames the face, not the whole 15 m that is kept.
    expect(view.target.z).toBeGreaterThan(-8)
    expect(
      sectionView(
        root,
        clipOf([sectionPlane(preset('fuselage-cross'), 50)]),
        40,
        1.5,
      ),
    ).toBeNull()
  })

  it('frames a slice of a mesh with no vertices in its slab', () => {
    const { root } = scene()
    root.clear()
    // A 4 m nacelle along z, with vertices only at its ends.
    const nacelle = new Mesh(new CylinderGeometry(1, 1, 4, 24, 1, true))
    nacelle.rotation.x = Math.PI / 2
    nacelle.position.z = -20
    root.add(nacelle)
    const clip = clipOf(sectionPlanes(preset('engine-cross'), 20, 'slice'))
    const view = sectionView(root, clip, 40, 1.5)
    expect(view).not.toBeNull()
    // From ahead of the slab, close enough to fill the view.
    expect(view!.position.z).toBeGreaterThan(-19.75)
    expect(view!.position.distanceTo(view!.target)).toBeLessThan(15)
  })
})
