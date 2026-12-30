// @vitest-environment node
// The section view on the real model (Phase 3 steps 4 and 4b): a fuselage
// cross-section opens the decks and leaves the wings and engines whole, a
// lengthwise plane cuts a gear leg, clicks on the cut-away side miss, a
// slice keeps only its slab, ghosts stay out of the model, the landmarks
// and the camera's view of the cut, and Zoom to looks at what is left.
import { existsSync, readFileSync } from 'node:fs'
import {
  Box3,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
  type Object3D,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { closeUpView } from './closeUp.ts'
import { gltfName } from './nodeId.ts'
import { isDrawn, pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import {
  applySection,
  configuredBounds,
  isKept,
  meshesOf,
  SectionGhosts,
  sectionPlanes,
  sectionPreset,
  sectionRanges,
  sectionScope,
  sectionView,
  snapToStop,
  unclipped,
  type SectionClip,
  type SectionRanges,
  type SectionStyle,
} from './section.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')
const A = 'a330-200f'
/** Raycasting without an acceleration structure: see pick-coverage.test.ts. */
const TIMEOUT_MS = 30_000

describe.skipIf(!existsSync(bundlePath))('A330-200F sections', () => {
  let gltf: GLTF
  let lookups: AircraftLookups
  let isNodeId: (id: string) => boolean
  let objects: Map<string, Object3D>
  let ranges: SectionRanges
  let configured: (id: string) => boolean

  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    const ids = new Set(bundle.nodes.map((n) => n.id))
    isNodeId = (id) => ids.has(id)
    lookups = buildLookups(
      applyOptions(bundle, defaultSelection(bundle.aircraft)),
    )
    configured = (id: string) => !!lookups.node(id)
    applyNodeVisibility(gltf.scene, isNodeId, configured)
    objects = new Map()
    gltf.scene.traverse((o) => objects.set(gltfName(o), o))
    ranges = sectionRanges(A, (id, within) =>
      configuredBounds(gltf.scene, isNodeId, configured, subtree(id), within),
    )
  })

  afterEach(() => {
    applySection(gltf.scene, null)
    applyNodeVisibility(gltf.scene, isNodeId, configured)
  })

  const subtree = (id: string) => new Set(lookups.subtree(id).map((n) => n.id))

  /** What a section of the node `cutId` cuts (D5), as node IDs. */
  const scopeOf = (cutId: string) =>
    sectionScope(
      gltf.scene,
      isNodeId,
      configured,
      lookups,
      cutId,
      subtree(cutId),
    )

  /**
   * A section of a preset at a value, applied to the model as the viewer
   * does: of the preset's own part or a node (`scope`), drawing only what
   * it cuts.
   */
  function section(
    id: string,
    value: number,
    scope: string | null = null,
    style: SectionStyle = 'cut',
  ): SectionClip {
    const preset = sectionPreset(id)!
    const planes = sectionPlanes(preset, value, style)
    const cutId = scope === null ? `${A}.${preset.extent}` : `${A}.${scope}`
    const ids = scopeOf(cutId)
    applyNodeVisibility(gltf.scene, isNodeId, configured, (n) => ids.has(n))
    const clip: SectionClip = {
      planes,
      targets: meshesOf(gltf.scene, isNodeId, ids),
    }
    applySection(gltf.scene, clip)
    return clip
  }

  const part = (id: string) =>
    objects.get(id)!.children.find((c): c is Mesh => c instanceof Mesh)!
  const partNamed = (name: string) => objects.get(name) as Mesh
  const bounds = (o: Object3D) => new Box3().setFromObject(o, true)
  const isCut = (mesh: Mesh) =>
    'SECTION_CUT' in ((mesh.material as MeshStandardMaterial).defines ?? {})

  /** What a ray picks, with the section's cut-away side left out. */
  function pick(from: Vector3, toward: Vector3, clip: SectionClip | null) {
    const ray = new Raycaster(from, toward.clone().normalize())
    const hits = unclipped(ray.intersectObject(gltf.scene, true), clip)
    const hit = hits.find((h) => isDrawn(h.object))
    return { id: pickNodeId(hits, isNodeId), hit }
  }

  it('measures each preset on the model', () => {
    expect(ranges['fuselage-cross']?.min).toBeCloseTo(0, 1)
    expect(ranges['fuselage-cross']?.max).toBeGreaterThan(55)
    expect(ranges['fuselage-long']?.min).toBeLessThan(-2.5)
    expect(ranges['fuselage-long']?.max).toBeGreaterThan(2.5)
    expect(ranges.wing?.min).toBeGreaterThan(2.5)
    expect(ranges.wing?.max).toBeGreaterThan(29)
    // Across the left engine, whose axis is 9.4 m out.
    expect(ranges.engine?.min).toBeLessThan(9.4)
    expect(ranges.engine?.max).toBeGreaterThan(9.4)
  })

  it(
    'a fuselage cross-section opens the main deck floor and lower deck compartments to view',
    () => {
      // Half way along the forward lower deck compartment.
      const forward = bounds(
        partNamed(`${A}.lower-deck-cargo-compartments/forward`),
      )
      const station = -forward.getCenter(new Vector3()).z
      const clip = section('fuselage-cross', station)
      const plane = clip.planes[0]!
      const floor = part(`${A}.main-deck-floor`)
      const compartments = objects.get(`${A}.lower-deck-cargo-compartments`)!
      expect(isCut(floor)).toBe(true)
      // See-through, so clipped but not coloured: the plane crosses it.
      expect(
        compartments.children.some(
          (c) => c instanceof Mesh && plane.intersectsBox(bounds(c)),
        ),
      ).toBe(true)

      const ahead = new Vector3(0, 0, -1)
      const floorBox = bounds(floor)
      const atFloor = new Vector3(
        0,
        (floorBox.min.y + floorBox.max.y) / 2,
        -station + 40,
      )
      // Without the section, the nose is in the way; with it, the floor is
      // the first thing drawn.
      expect(pick(atFloor, ahead, null).id).not.toBe(`${A}.main-deck-floor`)
      expect(pick(atFloor, ahead, clip).id).toBe(`${A}.main-deck-floor`)

      // Into the forward compartment: nothing drawn before the cut.
      const inHold = forward.getCenter(new Vector3()).setZ(-station + 40)
      const first = pick(inHold, ahead, clip).hit
      expect(first === undefined || first.point.z <= -station + 1e-6).toBe(true)
      expect(pick(inHold, ahead, null).hit!.point.z).toBeGreaterThan(-station)
    },
    TIMEOUT_MS,
  )

  it(
    'a lengthwise plane through a main gear leg cuts its strut and beam',
    () => {
      const strut = part(`${A}.main-landing-gear-left-shock-strut`)
      const x = bounds(strut).getCenter(new Vector3()).x
      expect(x).toBeGreaterThan(ranges.wing!.min)
      // The wing's own section leaves the leg whole; the leg's cuts it.
      section('wing', x)
      expect(isCut(strut)).toBe(false)
      const clip = section('wing', x, 'main-landing-gear-left')
      for (const id of ['shock-strut', 'bogie-beam']) {
        expect(isCut(part(`${A}.main-landing-gear-left-${id}`)), id).toBe(true)
      }
      // From outboard, along the span: the strut's inside, behind the cut.
      const middle = bounds(strut).getCenter(new Vector3())
      const { id, hit } = pick(
        middle.clone().setX(40),
        new Vector3(-1, 0, 0),
        clip,
      )
      expect(id).toBe(`${A}.main-landing-gear-left-shock-strut`)
      expect(hit!.point.x).toBeLessThanOrEqual(x + 1e-6)
    },
    TIMEOUT_MS,
  )

  it(
    'clicks on the cut-away side miss',
    () => {
      const clip = section('fuselage-cross', 20)
      // At the cockpit, from the left: all of it is ahead of the cut.
      const cockpit = bounds(objects.get(`${A}.cockpit-windows`)!).getCenter(
        new Vector3(),
      )
      const from = cockpit.clone().setX(40)
      const left = new Vector3(-1, 0, 0)
      expect(pick(from, left, null).id).not.toBeNull()
      expect(pick(from, left, clip).id).toBeNull()
    },
    TIMEOUT_MS,
  )

  it(
    'Zoom to looks at what the section leaves, and at nothing it cuts away',
    () => {
      const clip = section('fuselage-cross', 20)
      const floor = new Set([`${A}.main-deck-floor`])
      const view = closeUpView(gltf.scene, isNodeId, floor, null, 40, 1.4, clip)
      expect(view).not.toBeNull()
      expect(isKept(clip, view!.target)).toBe(true)
      const cockpit = new Set([`${A}.cockpit-windows`])
      expect(
        closeUpView(gltf.scene, isNodeId, cockpit, null, 40, 1.4, clip),
      ).toBeNull()
      expect(
        closeUpView(gltf.scene, isNodeId, cockpit, null, 40, 1.4, null),
      ).not.toBeNull()
    },
    TIMEOUT_MS,
  )

  it('a fuselage section takes in what is inside the fuselage, and a wing section its control surfaces', () => {
    const fuselage = scopeOf(`${A}.fuselage`)
    for (const slug of [
      'main-deck-floor',
      'main-deck-cargo-compartment',
      'lower-deck-cargo-compartments',
      'main-deck-cargo-door',
      'fwd-cargo-door',
      'crew-door-left',
      'cockpit-windows',
    ]) {
      expect(fuselage.has(`${A}.${slug}`), slug).toBe(true)
    }
    for (const slug of [
      'wings',
      'engine-left-pw4000',
      'nose-landing-gear-shock-strut',
      'nose-landing-gear-dragstay',
      'main-landing-gear-left-shock-strut',
      'vertical-stabilizer',
    ]) {
      expect(fuselage.has(`${A}.${slug}`), slug).toBe(false)
    }
    const wings = scopeOf(`${A}.wings`)
    for (const slug of ['slats', 'flaps', 'spoilers', 'ailerons']) {
      expect(wings.has(`${A}.${slug}`), slug).toBe(true)
    }
    for (const slug of [
      'main-landing-gear-left-lockstay',
      'adf-antennas',
      'engine-left-pw4000',
      'fuselage',
    ]) {
      expect(wings.has(`${A}.${slug}`), slug).toBe(false)
    }
  })

  it(
    'a fuselage cross-section draws only the fuselage and what is in it',
    () => {
      // Through the left engine's nacelle, which is ahead of the wing.
      const engine = part(`${A}.engine-left-pw4000`)
      const box = bounds(engine)
      const station = -box.getCenter(new Vector3()).z
      const clip = section('fuselage-cross', station)
      expect(isCut(part(`${A}.fuselage`))).toBe(true)
      for (const mesh of [engine, part(`${A}.wings`)]) {
        expect(isDrawn(mesh), mesh.name).toBe(false)
        expect(isCut(mesh), mesh.name).toBe(false)
      }
      expect(isDrawn(part(`${A}.main-deck-floor`))).toBe(true)
      expect(isDrawn(part(`${A}.main-landing-gear-left-shock-strut`))).toBe(
        false,
      )
      // From the left, at the front of the nacelle: nothing to pick.
      const front = new Vector3(
        40,
        box.getCenter(new Vector3()).y,
        box.max.z - 0.3,
      )
      expect(pick(front, new Vector3(-1, 0, 0), clip).id).toBeNull()
    },
    TIMEOUT_MS,
  )

  it(
    'the wings and the engine cut across, as the fuselage',
    () => {
      const left = partNamed(`${A}.wings/left`)
      const right = partNamed(`${A}.wings/right`)
      const engine = part(`${A}.engine-left-pw4000`)
      const box = ranges['wing-cross']!.stops[0]!
      expect(box.label).toBe('the wing box')
      section('wing-cross', box.value)
      // Both wings, nothing else.
      expect(isCut(left)).toBe(true)
      expect(isCut(right)).toBe(true)
      expect(isDrawn(part(`${A}.fuselage`))).toBe(false)
      expect(isDrawn(engine)).toBe(false)
      // Across the nacelle, halfway along: from ahead, onto the axis, the
      // engine's inside, aft of the cut.
      const nacelle = bounds(engine)
      const middle = nacelle.getCenter(new Vector3())
      const station = -middle.z
      const clip = section('engine-cross', station)
      expect(isCut(engine)).toBe(true)
      expect(isDrawn(left)).toBe(false)
      const { id, hit } = pick(
        middle.clone().setZ(nacelle.max.z + 20),
        new Vector3(0, 0, -1),
        clip,
      )
      expect(id).toBe(`${A}.engine-left-pw4000`)
      expect(-hit!.point.z).toBeGreaterThanOrEqual(station - 1e-6)
    },
    TIMEOUT_MS,
  )

  it(
    'a slice keeps only its slab',
    () => {
      const floor = bounds(part(`${A}.main-deck-floor`))
      // The cross-section's slice is 5 m: 9.5 to 14.5 m from the nose.
      const station = 12
      const clip = section('fuselage-cross', station, null, 'slice')
      // From the left at the main deck, 1.5 m above the floor.
      const at = (s: number) =>
        pick(
          new Vector3(40, floor.max.y + 1.5, -s),
          new Vector3(-1, 0, 0),
          clip,
        )
      expect(at(station).id).toBe(`${A}.fuselage`)
      // Near the slab's edge: the main deck cargo door, in the fuselage.
      expect(at(station - 2.4).id).not.toBeNull()
      expect(at(station - 3).id).toBeNull()
      expect(at(station + 3).id).toBeNull()
      expect(
        pick(
          new Vector3(40, floor.max.y + 1.5, -station - 3),
          new Vector3(-1, 0, 0),
          null,
        ).id,
      ).not.toBeNull()
    },
    TIMEOUT_MS,
  )

  it('ghosts copy what is cut beside the model, never in it', () => {
    const clip = section('fuselage-cross', 20)
    const meshes = () => {
      let n = 0
      gltf.scene.traverse((o) => {
        if (o instanceof Mesh) n++
      })
      return n
    }
    const before = meshes()
    const ghosts = new SectionGhosts()
    ghosts.sync(clip, gltf.scene, true)
    expect(ghosts.group.children).toHaveLength(clip.targets!.size)
    expect(ghosts.group.parent).toBeNull()
    expect(meshes()).toBe(before)
    for (const ghost of ghosts.group.children) {
      const source = ghost.userData.source as Mesh
      expect(clip.targets!.has(source)).toBe(true)
      expect(ghost.matrixWorld.equals(source.matrixWorld)).toBe(true)
    }
    // A ray through the fuselage hits no ghost.
    const ray = new Raycaster(new Vector3(40, 4, -10), new Vector3(-1, 0, 0))
    expect(ray.intersectObject(ghosts.group, true)).toEqual([])
    ghosts.dispose()
  })

  it('each preset has landmarks within its range, in order, that the slider snaps to', () => {
    for (const [id, range] of Object.entries(ranges)) {
      // Across the nacelle, the fan is not a node: no landmark.
      if (id !== 'engine-cross') {
        expect(range.stops.length, id).toBeGreaterThan(0)
      }
      for (const stop of range.stops) {
        expect(stop.value, stop.label).toBeGreaterThanOrEqual(range.min)
        expect(stop.value, stop.label).toBeLessThanOrEqual(range.max)
        expect(snapToStop(range.stops, stop.value + 0.1)).toBe(stop.value)
      }
    }
    const at = (label: string) =>
      ranges['fuselage-cross']!.stops.find((s) => s.label === label)!.value
    expect(at('the nose gear')).toBeLessThan(at('the wing box'))
    expect(at('the wing box')).toBeLessThan(at('the main gear'))
    expect(at('the main gear')).toBeLessThan(at('the aft cargo door'))
    expect(at('the aft cargo door')).toBeLessThan(at('the bulk cargo door'))
    const wing = ranges.wing!.stops.map((s) => s.label)
    expect(wing).toEqual(['the main gear', 'the engine axis', 'the wing tip'])
  })

  it(
    'the camera faces a cross-section from ahead, framing the cut fuselage',
    () => {
      const clip = section('fuselage-cross', 20)
      const view = sectionView(gltf.scene, clip, 40, 1)!
      const look = view.target.clone().sub(view.position).normalize()
      expect(look.z).toBeLessThan(-0.8)
      // Square on, turned toward the left: nothing in the way to choose
      // another view.
      expect(look.x).toBeLessThan(0)
      expect(look.y).toBeLessThan(0)
      expect(view.position.z).toBeGreaterThan(-20)
      expect(Math.abs(view.target.x)).toBeLessThan(3)
      expect(-view.target.z).toBeGreaterThan(20)
      expect(-view.target.z).toBeLessThan(26)
      // From the left, for a lengthwise cut.
      const long = sectionView(
        gltf.scene,
        section('fuselage-long', 0),
        40,
        1.6,
      )!
      expect(long.target.clone().sub(long.position).normalize().x).toBeLessThan(
        -0.8,
      )
    },
    TIMEOUT_MS,
  )

  it(
    'the camera faces a cut gear leg, with nothing else drawn in the way',
    () => {
      // The wing preset on the left main gear leg, through its strut: the
      // pylon beside it is not drawn.
      const strut = part(`${A}.main-landing-gear-left-shock-strut`)
      const x = bounds(strut).getCenter(new Vector3()).x
      const clip = section('wing', x, 'main-landing-gear-left')
      expect(isDrawn(part(`${A}.pylon-left`))).toBe(false)
      const view = sectionView(gltf.scene, clip, 40, 1)!
      // Most of the strut is in sight: nothing drawn that is not cut is
      // between it and the camera.
      strut.updateWorldMatrix(true, false)
      const position = strut.geometry.getAttribute('position')
      let seen = 0
      let tried = 0
      for (let i = 0; i < position.count; i += 7) {
        const point = new Vector3()
          .fromBufferAttribute(position, i)
          .applyMatrix4(strut.matrixWorld)
        if (!isKept(clip, point, strut)) continue
        tried++
        const toward = point.clone().sub(view.position)
        const ray = new Raycaster(
          view.position,
          toward.clone().normalize(),
          0,
          toward.length() - 0.05,
        )
        const blocked = unclipped(
          ray.intersectObject(gltf.scene, true),
          clip,
        ).some((hit) => isDrawn(hit.object) && !clip.targets!.has(hit.object))
        if (!blocked) seen++
      }
      expect(tried).toBeGreaterThan(10)
      expect(seen / tried).toBeGreaterThan(0.8)
    },
    TIMEOUT_MS,
  )
})
