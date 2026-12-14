// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle, Specification } from '../data/schema.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import { viewPreset, visiblePoints, type ViewPresetId } from './camera.ts'
import { dimensionLines, isReadable, readMeasures } from './dimensions.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const spec = (
  key: string,
  value: Specification['value'],
  unit: string | null = 'm',
): Specification => ({
  confidence: 'manufacturer',
  citations: [],
  basis: null,
  key,
  when: {},
  label: key,
  value,
  unit,
  condition: null,
  notes: null,
})

/** A bundle with all five dimensions, one of them in millimetres. */
function bundle(): AircraftBundle {
  const b = makeBundle()
  b.aircraft.specifications = [
    spec('overall-length', 50),
    spec('wingspan', 40),
    spec('overall-height', 15),
    spec('wheelbase', 20),
    spec('main-gear-track', 10_000, 'mm'),
  ]
  b.nodes.push(
    makeNode('test-plane.nose-landing-gear', 'test-plane.landing-gear', {
      specifications: [spec('nose-to-gear', 6)],
    }),
  )
  return b
}

const points = [
  new Vector3(0, 5, 0),
  new Vector3(0, 7, -49), // a mesh a metre short of the data
  new Vector3(19, 6, -30),
  new Vector3(-19, 6, -30),
  new Vector3(0, 14.5, -47),
]

describe('dimensionLines', () => {
  it('measures what the data says, not what the mesh spans', () => {
    const lines = dimensionLines(readMeasures(buildLookups(bundle())), points)
    expect(lines.map((l) => [l.id, l.from.distanceTo(l.to)])).toEqual([
      ['length', 50],
      ['wingspan', 40],
      ['height', 15],
      ['wheelbase', 20],
      ['track', 10],
    ])
  })

  it('places the gear lines from the nose gear position', () => {
    const lines = dimensionLines(readMeasures(buildLookups(bundle())), points)
    const wheelbase = lines.find((l) => l.id === 'wheelbase')!
    expect([wheelbase.from.z, wheelbase.to.z]).toEqual([-6, -26])
  })

  it('draws nothing without a model', () => {
    expect(dimensionLines(readMeasures(buildLookups(bundle())), [])).toEqual([])
  })
})

describe('readMeasures', () => {
  const idsOf = (b: AircraftBundle) =>
    Object.keys(readMeasures(buildLookups(b)).specs)

  it('leaves out missing specifications and values that are not lengths', () => {
    const b = bundle()
    b.aircraft.specifications = [
      spec('overall-length', '50 to 52'),
      spec('wingspan', 40, 'kg'),
      spec('overall-height', 15),
    ]
    expect(idsOf(b)).toEqual(['height'])
  })

  it('leaves out the gear lines when the nose gear position is unknown', () => {
    const b = bundle()
    b.nodes.pop()
    expect(idsOf(b)).toEqual(['length', 'wingspan', 'height'])
  })

  it('leaves out the track without a wheelbase to place it', () => {
    const b = bundle()
    b.aircraft.specifications = b.aircraft.specifications.filter(
      (s) => s.key !== 'wheelbase',
    )
    expect(idsOf(b)).not.toContain('track')
  })
})

describe('isReadable', () => {
  it.each<[ViewPresetId, string[]]>([
    ['three-quarter', ['length', 'wingspan', 'height', 'wheelbase', 'track']],
    ['front', ['wingspan', 'height', 'track']],
    ['side', ['length', 'height', 'wheelbase']],
    ['top', ['length', 'wingspan', 'wheelbase', 'track']],
  ])('%s shows the lines not seen end-on', (id, expected) => {
    const toCamera = new Vector3(...viewPreset(id).direction)
    const lines = dimensionLines(readMeasures(buildLookups(bundle())), points)
    expect(
      lines.filter((l) => isReadable(l, toCamera)).map((l) => l.id),
    ).toEqual(expected)
  })
})

const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('A330-200F dimensions', () => {
  it('draws all five, each as long as its specification', async () => {
    const data = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
    const lookups = buildLookups(
      applyOptions(data, defaultSelection(data.aircraft)),
    )
    const gltf = await loadGlb(
      repoPath('assets/3d-models/a330-200f/a330-200f.glb'),
    )
    const lines = dimensionLines(
      readMeasures(lookups),
      visiblePoints(gltf.scene, (id) => lookups.node(id) !== undefined),
    )
    expect(lines).toHaveLength(5)
    for (const line of lines) {
      expect(line.from.distanceTo(line.to)).toBeCloseTo(
        line.spec.value as number,
      )
    }
  })
})
