// @vitest-environment node
// The section view on the real model (Phase 3 step 4): a fuselage
// cross-section opens the decks, a lengthwise plane cuts a gear leg, clicks
// on the cut-away side miss, and Zoom to looks at what is left.
import { existsSync, readFileSync } from 'node:fs'
import {
  Box3,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
  type Object3D,
  type Plane,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { closeUpView } from './closeUp.ts'
import { gltfName } from './nodeId.ts'
import { pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import {
  applySection,
  configuredBounds,
  isKept,
  sectionPlane,
  sectionPreset,
  sectionRanges,
  unclipped,
  type SectionRanges,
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
    const configured = (id: string) => !!lookups.node(id)
    applyNodeVisibility(gltf.scene, isNodeId, configured)
    objects = new Map()
    gltf.scene.traverse((o) => objects.set(gltfName(o), o))
    ranges = sectionRanges(A, (id) =>
      configuredBounds(
        gltf.scene,
        isNodeId,
        configured,
        new Set(lookups.subtree(id).map((n) => n.id)),
      ),
    )
  })

  afterEach(() => applySection(gltf.scene, null))

  /** The plane of a preset at a value, applied to the model. */
  function section(id: string, value: number): Plane {
    const plane = sectionPlane(sectionPreset(id)!, value)
    applySection(gltf.scene, plane)
    return plane
  }

  const part = (id: string) =>
    objects.get(id)!.children.find((c): c is Mesh => c instanceof Mesh)!
  const partNamed = (name: string) => objects.get(name) as Mesh
  const bounds = (o: Object3D) => new Box3().setFromObject(o, true)
  const isCut = (mesh: Mesh) =>
    'SECTION_CUT' in ((mesh.material as MeshStandardMaterial).defines ?? {})

  /** What a ray picks, with the section's cut-away side left out. */
  function pick(from: Vector3, toward: Vector3, plane: Plane | null) {
    const ray = new Raycaster(from, toward.clone().normalize())
    const hits = unclipped(ray.intersectObject(gltf.scene, true), plane)
    return { id: pickNodeId(hits, isNodeId), hit: hits[0] }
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
      const plane = section('fuselage-cross', station)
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
      expect(pick(atFloor, ahead, plane).id).toBe(`${A}.main-deck-floor`)

      // Into the forward compartment: nothing drawn before the cut.
      const inHold = forward.getCenter(new Vector3()).setZ(-station + 40)
      const first = pick(inHold, ahead, plane).hit
      expect(first === undefined || first.point.z <= -station + 1e-6).toBe(true)
      expect(pick(inHold, ahead, null).hit!.point.z).toBeGreaterThan(-station)
    },
    TIMEOUT_MS,
  )

  it(
    'a lengthwise plane through a main gear leg cuts its strut, wheels and beam',
    () => {
      const strut = part(`${A}.main-landing-gear-left-shock-strut`)
      const x = bounds(strut).getCenter(new Vector3()).x
      expect(x).toBeGreaterThan(ranges.wing!.min)
      const plane = section('wing', x)
      for (const id of ['shock-strut', 'bogie-beam']) {
        expect(isCut(part(`${A}.main-landing-gear-left-${id}`)), id).toBe(true)
      }
      // From outboard, along the span: the strut's inside, behind the cut.
      const middle = bounds(strut).getCenter(new Vector3())
      const { id, hit } = pick(
        middle.clone().setX(40),
        new Vector3(-1, 0, 0),
        plane,
      )
      expect(id).toBe(`${A}.main-landing-gear-left-shock-strut`)
      expect(hit!.point.x).toBeLessThanOrEqual(x + 1e-6)
    },
    TIMEOUT_MS,
  )

  it(
    'clicks on the cut-away side miss',
    () => {
      const plane = section('fuselage-cross', 20)
      // At the cockpit, from the left: all of it is ahead of the cut.
      const cockpit = bounds(objects.get(`${A}.cockpit-windows`)!).getCenter(
        new Vector3(),
      )
      const from = cockpit.clone().setX(40)
      const left = new Vector3(-1, 0, 0)
      expect(pick(from, left, null).id).not.toBeNull()
      expect(pick(from, left, plane).id).toBeNull()
    },
    TIMEOUT_MS,
  )

  it(
    'Zoom to looks at what the section leaves, and at nothing it cuts away',
    () => {
      const plane = section('fuselage-cross', 20)
      const floor = new Set([`${A}.main-deck-floor`])
      const view = closeUpView(
        gltf.scene,
        isNodeId,
        floor,
        null,
        40,
        1.4,
        plane,
      )
      expect(view).not.toBeNull()
      expect(isKept(plane, view!.target)).toBe(true)
      const cockpit = new Set([`${A}.cockpit-windows`])
      expect(
        closeUpView(gltf.scene, isNodeId, cockpit, null, 40, 1.4, plane),
      ).toBeNull()
      expect(
        closeUpView(gltf.scene, isNodeId, cockpit, null, 40, 1.4, null),
      ).not.toBeNull()
    },
    TIMEOUT_MS,
  )
})
