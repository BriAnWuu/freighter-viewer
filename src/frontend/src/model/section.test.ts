// @vitest-environment node
import {
  Box3,
  BoxGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Intersection,
  type Side,
} from 'three'
import { describe, expect, it } from 'vitest'
import {
  applySection,
  configuredBounds,
  describeSectionValue,
  isKept,
  sectionPlane,
  sectionPreset,
  sectionRanges,
  unclipped,
} from './section.ts'

const preset = (id: string) => sectionPreset(id)!

describe('sectionPlane', () => {
  it('keeps what is aft of a station', () => {
    const plane = sectionPlane(preset('fuselage-cross'), 20)
    expect(isKept(plane, new Vector3(0, 0, -25))).toBe(true)
    expect(isKept(plane, new Vector3(0, 0, -20))).toBe(true)
    expect(isKept(plane, new Vector3(0, 0, -15))).toBe(false)
  })

  it('keeps what is right of a lengthwise plane', () => {
    const plane = sectionPlane(preset('wing'), 10)
    expect(isKept(plane, new Vector3(9, 0, 0))).toBe(true)
    expect(isKept(plane, new Vector3(-30, 0, 0))).toBe(true)
    expect(isKept(plane, new Vector3(11, 0, 0))).toBe(false)
  })

  it('keeps everything with no section', () => {
    expect(isKept(null, new Vector3(1e6, 0, 0))).toBe(true)
  })
})

describe('unclipped', () => {
  it('drops hits on the cut-away side', () => {
    const hit = (z: number) => ({ point: new Vector3(0, 0, z) }) as Intersection
    const hits = [hit(-10), hit(-30)]
    const plane = sectionPlane(preset('fuselage-cross'), 20)
    expect(unclipped(hits, plane)).toEqual([hits[1]])
    expect(unclipped(hits, null)).toEqual(hits)
  })
})

describe('sectionRanges', () => {
  const boxes: Record<string, Box3> = {
    'p.fuselage': new Box3(new Vector3(-3, 0, -60), new Vector3(3, 6, 0)),
    'p.wings': new Box3(new Vector3(-30, 2, -35), new Vector3(30, 5, -15)),
    'p.engine-left': new Box3(new Vector3(8, 1, -22), new Vector3(11, 4, -16)),
  }
  const boundsOf = (id: string) => boxes[id]?.clone() ?? new Box3()

  it('measures each preset on the model', () => {
    expect(sectionRanges('p', boundsOf)).toEqual({
      'fuselage-cross': { min: 0, max: 60, start: 21 },
      'fuselage-long': { min: -3, max: 3, start: 0 },
      wing: { min: 3, max: 30, start: 13.8 },
      engine: { min: 8, max: 11, start: 9.5 },
    })
  })

  it('leaves out a preset whose part is not in the model', () => {
    const ranges = sectionRanges('p', (id) =>
      id === 'p.engine-left' ? new Box3() : boundsOf(id),
    )
    expect(ranges.engine).toBeUndefined()
    expect(ranges.wing).toBeDefined()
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

/** Two node objects, each with one 2 m cube part, at x = 0 and x = 10. */
function scene() {
  const root = new Group()
  const make = (id: string, x: number, side: Side = FrontSide) => {
    const object = new Group()
    object.name = id
    object.position.set(x, 0, 0)
    const mesh = new Mesh(
      new BoxGeometry(2, 2, 2),
      new MeshStandardMaterial({ side }),
    )
    mesh.name = `${id}/part`
    object.add(mesh)
    root.add(object)
    return mesh
  }
  return { root, near: make('near', 0), far: make('far', 10, DoubleSide) }
}

const defines = (mesh: Mesh) =>
  (mesh.material as MeshStandardMaterial).defines ?? {}

describe('applySection', () => {
  it('clips every material, and draws the cut faces of only what it cuts', () => {
    const { root, near, far } = scene()
    applySection(root, sectionPlane(preset('wing'), 0.5))
    for (const mesh of [near, far]) {
      expect(
        (mesh.material as MeshStandardMaterial).clippingPlanes,
      ).toHaveLength(1)
    }
    expect((near.material as MeshStandardMaterial).side).toBe(DoubleSide)
    expect('SECTION_CUT' in defines(near)).toBe(true)
    expect('SECTION_CUT' in defines(far)).toBe(false)
  })

  it('follows a part that moves, and undoes it all with no section', () => {
    const { root, near, far } = scene()
    const plane = sectionPlane(preset('wing'), 0.5)
    applySection(root, plane)
    near.parent!.position.x = 20
    far.parent!.position.x = 0
    applySection(root, plane)
    expect('SECTION_CUT' in defines(near)).toBe(false)
    expect('SECTION_CUT' in defines(far)).toBe(true)
    applySection(root, null)
    for (const mesh of [near, far]) {
      const material = mesh.material as MeshStandardMaterial
      expect(material.clippingPlanes).toBeNull()
      expect('SECTION_CUT' in defines(mesh)).toBe(false)
    }
    expect((near.material as MeshStandardMaterial).side).toBe(FrontSide)
    expect((far.material as MeshStandardMaterial).side).toBe(DoubleSide)
  })
})

describe('configuredBounds', () => {
  it('covers the configured nodes, hidden or not', () => {
    const { root, near, far } = scene()
    near.parent!.visible = false
    const isNodeId = (id: string) => !id.includes('/')
    const box = configuredBounds(
      root,
      isNodeId,
      (id) => id !== 'far',
      new Set(['near', 'far']),
    )
    expect(box.min.x).toBe(-1)
    expect(box.max.x).toBe(1)
    void far
  })
})
