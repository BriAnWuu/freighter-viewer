// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  PerspectiveCamera,
  Vector3,
  type Object3D,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import {
  fitView,
  presetView,
  VIEW_PRESETS,
  viewPreset,
  visiblePoints,
  type CameraView,
} from './camera.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

/** Where each point lands on screen (-1 to 1 on both axes when in view). */
function project(
  view: CameraView,
  points: Vector3[],
  fov: number,
  aspect: number,
) {
  const camera = new PerspectiveCamera(fov, aspect, 0.1, 5000)
  camera.position.copy(view.position)
  camera.lookAt(view.target)
  camera.updateMatrixWorld()
  return points.map((p) => p.clone().project(camera))
}

const extent = (ndc: Vector3[]) => ({
  x: Math.max(...ndc.map((p) => Math.abs(p.x))),
  y: Math.max(...ndc.map((p) => Math.abs(p.y))),
})

const corners = [-1, 1].flatMap((x) =>
  [-1, 1].flatMap((y) =>
    [-1, 1].map((z) => new Vector3(x * 30, y * 8, z * 30)),
  ),
)

describe('fitView', () => {
  it('returns null with nothing to frame', () => {
    expect(fitView([], [1, 0, 0], 40, 1.5)).toBeNull()
  })

  it('looks at the centre from the given direction', () => {
    const view = fitView(corners, [1, 0.5, 0], 40, 1.5)!
    expect(view.target.toArray()).toEqual([0, 0, 0])
    const offset = view.position.clone().sub(view.target).normalize()
    expect(offset.x).toBeCloseTo(2 / Math.sqrt(5))
    expect(offset.y).toBeCloseTo(1 / Math.sqrt(5))
  })

  it.each([
    ['wide', 2],
    ['tall', 0.6],
  ])('fills a %s view up to the margin, no further', (_, aspect) => {
    const margin = 0.1
    const view = fitView(corners, [1, 0.3, 0.7], 40, aspect, margin)!
    const { x, y } = extent(project(view, corners, 40, aspect))
    // The tighter axis touches the margin; nothing goes past it.
    expect(Math.max(x, y)).toBeLessThanOrEqual(1 - 2 * margin + 1e-9)
    expect(Math.max(x, y)).toBeGreaterThan(0.75)
  })
})

describe('visiblePoints', () => {
  const triangle = () =>
    new BufferGeometry().setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3),
    )

  function model(): Object3D {
    const root = new Group()
    const a = new Group()
    a.userData.name = 'a'
    a.position.set(10, 0, 0)
    a.add(new Mesh(triangle()))
    const b = new Group()
    b.userData.name = 'b'
    b.add(new Mesh(triangle()))
    const hidden = new Mesh(triangle())
    hidden.visible = false
    root.add(a, b, hidden)
    return root
  }
  const isNodeId = (id: string) => id === 'a' || id === 'b'

  it('collects visible vertices in world space', () => {
    const points = visiblePoints(model(), isNodeId)
    expect(points).toHaveLength(6)
    expect(Math.max(...points.map((p) => p.x))).toBe(11)
  })

  it('keeps only the meshes of the included nodes', () => {
    const points = visiblePoints(model(), isNodeId, (id) => id === 'a')
    expect(points.map((p) => p.x).sort()).toEqual([10, 10, 11])
  })
})

describe('VIEW_PRESETS', () => {
  it('has the five views', () => {
    expect(VIEW_PRESETS.map((p) => p.id)).toEqual([
      'three-quarter',
      'front',
      'side',
      'top',
      'landing-gear',
    ])
  })

  it('keeps every view above the orbit limit of 0.495π', () => {
    for (const { direction } of VIEW_PRESETS) {
      const d = new Vector3(...direction).normalize()
      const polar = Math.acos(d.y)
      expect(polar).toBeLessThan(Math.PI * 0.495)
    }
  })

  it('throws for an unknown preset', () => {
    expect(() => viewPreset('nope' as never)).toThrow(/Unknown view preset/)
  })
})

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('A330-200F preset views', () => {
  let gltf: GLTF
  let ids: Set<string>
  let focusIds: (slug: string) => ReadonlySet<string>
  const fov = 40
  const aspect = 1400 / 850

  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    const lookups = buildLookups(
      applyOptions(bundle, defaultSelection(bundle.aircraft)),
    )
    ids = new Set(bundle.nodes.map((n) => n.id))
    applyNodeVisibility(
      gltf.scene,
      (id) => ids.has(id),
      (id) => lookups.node(id) !== undefined,
    )
    focusIds = (slug) =>
      new Set(lookups.subtree(`a330-200f.${slug}`).map((n) => n.id))
  })

  const viewOf = (id: (typeof VIEW_PRESETS)[number]['id']) =>
    presetView(
      viewPreset(id),
      gltf.scene,
      (n) => ids.has(n),
      focusIds,
      fov,
      aspect,
    )!

  it.each(VIEW_PRESETS.map((p) => p.id))(
    '%s keeps its subject in view',
    (id) => {
      const preset = viewPreset(id)
      const view = viewOf(id)
      const subject = visiblePoints(
        gltf.scene,
        (n) => ids.has(n),
        preset.focus ? (n) => focusIds(preset.focus!).has(n) : undefined,
      )
      const { x, y } = extent(project(view, subject, fov, aspect))
      // Out to the preset's margin: inside the view, and not short of it.
      const edge = 1 - 2 * preset.margin
      expect(Math.max(x, y)).toBeLessThanOrEqual(edge + 1e-6)
      expect(Math.max(x, y)).toBeGreaterThan(edge - 0.01)
    },
  )

  it('sees the side from the left, the top from above, the front from ahead', () => {
    const offset = (id: Parameters<typeof viewOf>[0]) => {
      const v = viewOf(id)
      return v.position.clone().sub(v.target)
    }
    expect(offset('side').x).toBeGreaterThan(0) // +X is the aircraft's left
    expect(offset('top').y).toBeGreaterThan(0)
    expect(offset('front').z).toBeGreaterThan(0) // +Z is toward the nose
  })

  it('frames the landing gear closer, low and under the fuselage', () => {
    const gear = viewOf('landing-gear')
    const whole = viewOf('three-quarter')
    expect(gear.position.distanceTo(gear.target)).toBeLessThan(
      whole.position.distanceTo(whole.target),
    )
    // Gear centre: between the nose gear (6.67 m) and the main gear (28.85 m)
    // aft of the nose, near the ground.
    expect(gear.target.z).toBeLessThan(-6)
    expect(gear.target.z).toBeGreaterThan(-31)
    expect(gear.target.y).toBeLessThan(3)
  })

  it('makes room for overlay points, except in a close-up', () => {
    const far = [new Vector3(0, 40, 0)]
    const withExtra = (id: 'side' | 'landing-gear') =>
      presetView(
        viewPreset(id),
        gltf.scene,
        (n) => ids.has(n),
        focusIds,
        fov,
        aspect,
        far,
      )!
    const side = withExtra('side')
    const { x, y } = extent(project(side, far, fov, aspect))
    expect(Math.max(x, y)).toBeLessThan(1)
    expect(side.position.x).toBeGreaterThan(viewOf('side').position.x)
    expect(withExtra('landing-gear')).toEqual(viewOf('landing-gear'))
  })

  it('has no landing gear view without landing gear data', () => {
    expect(
      presetView(
        viewPreset('landing-gear'),
        gltf.scene,
        (n) => ids.has(n),
        () => new Set(),
        fov,
        aspect,
      ),
    ).toBeNull()
  })
})
