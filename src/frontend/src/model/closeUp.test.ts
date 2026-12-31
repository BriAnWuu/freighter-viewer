// @vitest-environment node
// Zoom to finds every drawn part, however small: from the direction a
// close-up chooses, some of the part is in sight, and the view is a close-up,
// not the whole aircraft (Phase 2 step 7).
import { existsSync, readFileSync } from 'node:fs'
import { Box3, Vector3 } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { drawnIds } from '../state/visibility.ts'
import { CLOSE_UP_SIZE, closeUpView, partVisibility } from './closeUp.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')
const FOV = 40
const ASPECT = 1.4
/** The default three-quarter view's direction. */
const THREE_QUARTER = [1, 0.55, 1] as const
/**
 * Raycasting without an acceleration structure: see pick-coverage.test.ts.
 * Trying every part takes about 27 s on a laptop on its own, and more with
 * the other model tests running beside it.
 */
const TIMEOUT_MS = 60_000
/**
 * Drawn inside the fuselage: in sight once isolated (Phase 3 step 1), and the
 * schematic hydraulic reservoirs and generators (step 6), the latter under
 * their engine cowls.
 */
const INTERIOR = [
  'a330-200f.lower-deck-cargo-compartments',
  'a330-200f.lower-deck-floor',
  'a330-200f.main-deck-cargo-compartment',
  'a330-200f.main-deck-floor',
  'a330-200f.green-hydraulic-reservoir',
  'a330-200f.blue-hydraulic-reservoir',
  'a330-200f.yellow-hydraulic-reservoir',
  'a330-200f.idg-left-pw4000',
  'a330-200f.idg-right-pw4000',
  'a330-200f.idg-left-trent-700',
  'a330-200f.idg-right-trent-700',
]

describe.skipIf(!existsSync(bundlePath))('A330-200F close-ups', () => {
  let gltf: GLTF
  let lookups: AircraftLookups
  let isNodeId: (id: string) => boolean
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
    applyNodeVisibility(gltf.scene, isNodeId, (id) => !!lookups.node(id))
  })

  const subtree = (id: string) => new Set(lookups.subtree(id).map((n) => n.id))

  it(
    'shows every drawn part close up, from where it can be seen',
    () => {
      const model = new Box3().setFromObject(gltf.scene)
      const span = model.getSize(new Vector3()).length()
      const parts = lookups.bundle.nodes.filter((n) => n.geometry === 'mesh')
      expect(parts.length).toBe(76)
      const unseen: string[] = []
      for (const node of parts) {
        const ids = subtree(node.id)
        const isolated = INTERIOR.includes(node.id)
        if (isolated) {
          // Zoom to on an isolated node, as the viewer shows it.
          const drawn = drawnIds(lookups, {
            hiddenIds: new Set(),
            isolatedId: node.id,
          })
          applyNodeVisibility(
            gltf.scene,
            isNodeId,
            (id) => !!lookups.node(id),
            (id) => drawn.has(id),
          )
        }
        const view = closeUpView(
          gltf.scene,
          isNodeId,
          ids,
          THREE_QUARTER,
          FOV,
          ASPECT,
        )
        expect(view, node.id).not.toBeNull()
        const back = view!.position.clone().sub(view!.target)
        const [share] = partVisibility(gltf.scene, isNodeId, ids, [
          [back.x, back.y, back.z],
        ]).seen
        if (!(share! > 0)) unseen.push(node.id)
        // A small part is framed with a few metres around it, not the aircraft.
        const { points } = partVisibility(gltf.scene, isNodeId, ids, [])
        const size = new Box3().setFromPoints(points).getSize(new Vector3())
        if (Math.max(size.x, size.y, size.z) < CLOSE_UP_SIZE) {
          expect(back.length(), node.id).toBeLessThan(span / 2)
        }
        if (isolated) {
          applyNodeVisibility(gltf.scene, isNodeId, (id) => !!lookups.node(id))
        }
      }
      expect(unseen).toEqual([])
    },
    TIMEOUT_MS,
  )

  it('turns to look from below at parts under the fuselage', () => {
    const view = closeUpView(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.dme-antennas'),
      [0, 1, -0.002],
      FOV,
      ASPECT,
    )
    expect(view!.position.y).toBeLessThan(view!.target.y)
  })

  it('keeps the current direction when it shows the part', () => {
    const view = closeUpView(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.gps-antennas'),
      THREE_QUARTER,
      FOV,
      ASPECT,
    )
    const back = view!.position.clone().sub(view!.target).normalize()
    expect(back.toArray()).toEqual(
      new Vector3(...THREE_QUARTER)
        .normalize()
        .toArray()
        .map((v) => expect.closeTo(v, 6)),
    )
  })

  it('frames a part enclosed by the skin from the current direction', () => {
    const view = closeUpView(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.green-hydraulic-reservoir'),
      THREE_QUARTER,
      FOV,
      ASPECT,
    )
    expect(view).not.toBeNull()
    const back = view!.position.clone().sub(view!.target).normalize()
    const want = new Vector3(...THREE_QUARTER).normalize()
    expect(back.distanceTo(want)).toBeLessThan(1e-9)
  })

  it('frames nothing when the part is not drawn', () => {
    const view = closeUpView(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.engine-left-trent-700'),
      THREE_QUARTER,
      FOV,
      ASPECT,
    )
    expect(view).toBeNull()
  })
})
