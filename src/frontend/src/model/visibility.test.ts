// @vitest-environment node
// Picking and the preset views follow what the user hid or isolated
// (Phase 2, step 1), and picking prefers the filter's matches (step 3), on
// the real A330-200F model.
import { existsSync, readFileSync } from 'node:fs'
import { Box3, Mesh, PerspectiveCamera, Raycaster, Vector3 } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import {
  drawnIds,
  NOTHING_HIDDEN,
  type Visibility,
} from '../state/visibility.ts'
import { NO_FILTER, filterView } from '../state/filter.ts'
import { modelPoints, presetView, viewPreset } from './camera.ts'
import { gltfName } from './nodeId.ts'
import { pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')
const FUSELAGE = 'a330-200f.fuselage'
const FAIRING = 'a330-200f.nose-gear-fairing'

describe.skipIf(!existsSync(bundlePath))('A330-200F hide and isolate', () => {
  let gltf: GLTF
  let lookups: AircraftLookups
  let isNodeId: (id: string) => boolean
  const camera = new PerspectiveCamera(40, 16 / 9)

  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    lookups = buildLookups(
      applyOptions(bundle, defaultSelection(bundle.aircraft)),
    )
    const ids = new Set(bundle.nodes.map((n) => n.id))
    isNodeId = (id) => ids.has(id)
  })

  function show(visibility: Visibility) {
    const drawn = drawnIds(lookups, visibility)
    applyNodeVisibility(
      gltf.scene,
      isNodeId,
      (id) => lookups.node(id) !== undefined,
      (id) => drawn.has(id),
    )
    gltf.scene.updateWorldMatrix(true, true)
  }
  const hiding = (...ids: string[]) => ({
    ...NOTHING_HIDDEN,
    hiddenIds: new Set(ids),
  })
  const isolating = (id: string) => ({ ...NOTHING_HIDDEN, isolatedId: id })

  /** The bounds of one node's own part meshes. */
  function boundsOf(id: string): Box3 {
    const box = new Box3()
    gltf.scene.traverse((o) => {
      if (o instanceof Mesh && gltfName(o).startsWith(`${id}/`)) {
        box.expandByObject(o)
      }
    })
    return box
  }

  /** What a click straight down at (x, z) selects. */
  function pickFromAbove(
    x: number,
    z: number,
    prefer?: (id: string) => boolean,
  ): string | null {
    const raycaster = new Raycaster(
      new Vector3(x, 100, z),
      new Vector3(0, -1, 0),
    )
    return pickNodeId(
      raycaster.intersectObject(gltf.scene, true),
      isNodeId,
      prefer,
    )
  }

  describe('picking', () => {
    it('clicks through a hidden fuselage, never selecting it or its parts', () => {
      show(NOTHING_HIDDEN)
      const fairing = boundsOf(FAIRING).getCenter(new Vector3())
      expect(pickFromAbove(fairing.x, fairing.z)).toBe(FUSELAGE)

      show(hiding(FUSELAGE))
      const fuselageTree = new Set(lookups.subtree(FUSELAGE).map((n) => n.id))
      const picked = pickFromAbove(fairing.x, fairing.z)
      expect(picked === null || !fuselageTree.has(picked)).toBe(true)
    })

    it('reaches an isolated part inside the fuselage, and nothing else', () => {
      show(isolating(FAIRING))
      const fairing = boundsOf(FAIRING).getCenter(new Vector3())
      expect(pickFromAbove(fairing.x, fairing.z)).toBe(FAIRING)
      const wing = boundsOf('a330-200f.wings').getCenter(new Vector3())
      expect(pickFromAbove(wing.x, wing.z)).toBeNull()
    })
  })

  describe('picking under a filter', () => {
    it('reaches the landing gear through the wing when filtering ATA 32', () => {
      show(NOTHING_HIDDEN)
      // The leg is an empty; aim at its strut, which the wing covers. The pick
      // lands on one of the leg's parts.
      const strut = boundsOf('a330-200f.main-landing-gear-left-shock-strut')
      const { x, z } = strut.getCenter(new Vector3())
      const leftGearPart = /^a330-200f\.main-landing-gear-left-/
      expect(pickFromAbove(x, z)).not.toMatch(leftGearPart)
      const ata32 = filterView(lookups, {
        ...NO_FILTER,
        ata: new Set(['32']),
      }).matches
      expect(pickFromAbove(x, z, (id) => ata32.has(id))).toMatch(leftGearPart)
    })
  })

  describe('preset views', () => {
    const view = (id: Parameters<typeof viewPreset>[0]) =>
      presetView(
        viewPreset(id),
        gltf.scene,
        isNodeId,
        (slug) =>
          new Set(lookups.subtree(`a330-200f.${slug}`).map((n) => n.id)),
        camera.fov,
        camera.aspect,
      )
    const distance = (v: NonNullable<ReturnType<typeof view>>) =>
      v.position.distanceTo(v.target)

    it('frame only the isolated part', () => {
      show(NOTHING_HIDDEN)
      const whole = view('three-quarter')!
      show(isolating(FAIRING))
      const close = view('three-quarter')!
      const centre = boundsOf(FAIRING).getCenter(new Vector3())
      expect(close.target.distanceTo(centre)).toBeLessThan(0.01)
      expect(distance(close)).toBeLessThan(distance(whole) / 5)
    })

    it('have nothing to frame for a hidden focus system', () => {
      show(hiding('a330-200f.landing-gear'))
      expect(view('landing-gear')).toBeNull()
      expect(view('three-quarter')).not.toBeNull()
    })

    it('leave the whole model to the dimensions overlay, whatever is hidden', () => {
      show(NOTHING_HIDDEN)
      const all = modelPoints(gltf.scene, isNodeId, (id) => !!lookups.node(id))
      show(isolating(FAIRING))
      const still = modelPoints(
        gltf.scene,
        isNodeId,
        (id) => !!lookups.node(id),
      )
      expect(still.length).toBe(all.length)
      const size = new Box3().setFromPoints(still).getSize(new Vector3())
      expect(size.z).toBeCloseTo(58.82, 1)
    })
  })
})
