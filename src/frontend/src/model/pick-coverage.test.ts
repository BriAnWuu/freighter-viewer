// @vitest-environment node
// Every part the viewer draws can be clicked from at least one preset view:
// rays aimed along a preset's direction at points of the part's meshes hit it
// first (Phase 1 step 7.8). The interior is the exception: it is inside the
// fuselage, so it can be clicked once isolated, or with the fuselage's own skin
// hidden (Phase 3 step 1). The interior views (step 5) put the camera inside a
// deck; what can be clicked from there is in interior.test.ts.
import { existsSync, readFileSync } from 'node:fs'
import { Mesh, Raycaster, Vector3 } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { drawnIds } from '../state/visibility.ts'
import { VIEW_PRESETS } from './camera.ts'
import { applyDoors, findDoors } from './doors.ts'
import { resolveNodeId } from './nodeId.ts'
import { isDrawn, pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')
/** Points tried per part, spread over its vertices. */
const SAMPLES = 150
/**
 * Raycasting has no acceleration structure here. Trying every preset took
 * about 2 s per engine on a laptop and over the default 5 s on a CI runner, so
 * each part stops at its first clickable preset, and the limit is raised.
 */
const TIMEOUT_MS = 30_000
/** Drawn inside the fuselage: no exterior preset can reach them. */
const INTERIOR = [
  'a330-200f.lower-deck-cargo-compartments',
  'a330-200f.lower-deck-floor',
  'a330-200f.main-deck-cargo-compartment',
  'a330-200f.main-deck-floor',
]
/**
 * Outside parts no preset sees. The right lockstay lies above its sidestay and
 * under the wing, in the strut's plane, so only a view from the right shows
 * it; the presets look from the left, where they see its mirror image. Zoom to
 * reaches it (closeUp.test.ts).
 */
const OUT_OF_SIGHT = ['a330-200f.main-landing-gear-right-lockstay']
/**
 * Schematic system parts inside the fuselage (Phase 3 step 6): seen through
 * the dimmed skin when their system is highlighted, or once isolated.
 */
const SYSTEMS_INSIDE = [
  'a330-200f.blue-hydraulic-reservoir',
  'a330-200f.green-hydraulic-reservoir',
  'a330-200f.yellow-hydraulic-reservoir',
]
/**
 * The chosen engine's schematic generators, under the cowls. A ray through the
 * open intake, between the fan blades, may reach one, so either way is right.
 */
const generators = (engine: string) => [
  `a330-200f.idg-left-${engine}`,
  `a330-200f.idg-right-${engine}`,
]
const NOT_FROM_PRESETS = [
  ...INTERIOR,
  ...OUT_OF_SIGHT,
  ...SYSTEMS_INSIDE,
].sort()
/** The node whose own meshes are the skin an interior view leaves out. */
const SKIN = 'a330-200f.fuselage'

describe.skipIf(!existsSync(bundlePath))('A330-200F pick coverage', () => {
  let gltf: GLTF
  let bundle: AircraftBundle
  let isNodeId: (id: string) => boolean
  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
    const ids = new Set(bundle.nodes.map((n) => n.id))
    isNodeId = (id) => ids.has(id)
  })

  /**
   * For each drawn part, the first preset (in toolbar order) from which one
   * of its points can be clicked; empty if none.
   */
  function coverage(
    engine: string,
    {
      isolatedId = null as string | null,
      skinHidden = false,
      only = null as readonly string[] | null,
    } = {},
  ): Map<string, Set<string>> {
    const options = { ...defaultSelection(bundle.aircraft), engine }
    const lookups = buildLookups(applyOptions(bundle, options))
    const drawn = drawnIds(lookups, { hiddenIds: new Set(), isolatedId })
    applyNodeVisibility(
      gltf.scene,
      isNodeId,
      (id) => !!lookups.node(id),
      (id) => drawn.has(id),
    )
    if (skinHidden) {
      // Only the skin's own meshes: the floors nested under it stay drawn.
      gltf.scene.traverse((o) => {
        if (o instanceof Mesh && resolveNodeId(o, isNodeId) === SKIN) {
          o.visible = false
        }
      })
    }
    gltf.scene.updateWorldMatrix(true, true)

    const points = new Map<string, Vector3[]>()
    gltf.scene.traverse((o) => {
      if (!(o instanceof Mesh) || !isDrawn(o)) return
      const id = resolveNodeId(o, isNodeId)
      if (!id || (only && !only.includes(id))) return
      const list = points.get(id) ?? []
      const position = o.geometry.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        list.push(
          new Vector3()
            .fromBufferAttribute(position, i)
            .applyMatrix4(o.matrixWorld),
        )
      }
      points.set(id, list)
    })

    const raycaster = new Raycaster()
    const result = new Map<string, Set<string>>()
    for (const [id, all] of points) {
      const step = Math.max(1, Math.floor(all.length / SAMPLES))
      const found = new Set<string>()
      for (const preset of VIEW_PRESETS) {
        if (preset.inside) continue
        if (found.size > 0) break
        const toward = new Vector3(...preset.direction).normalize()
        for (let i = 0; i < all.length && !found.has(preset.id); i += step) {
          // Aim a hair inside the point, so a ray grazing an edge still counts.
          const target = all[i]!.clone().addScaledVector(toward, -0.01)
          raycaster.set(
            target.clone().addScaledVector(toward, 200),
            toward.clone().negate(),
          )
          const hits = raycaster.intersectObject(gltf.scene, true)
          if (pickNodeId(hits, isNodeId) === id) found.add(preset.id)
        }
      }
      result.set(id, found)
    }
    return result
  }

  it.each(['pw4000', 'trent-700'])(
    'every drawn part can be clicked from a preset view (%s)',
    (engine) => {
      const result = coverage(engine)
      // 80 mesh nodes less the other engine pair and its generators, and the
      // three gear legs, which are empties: their meshes are the part nodes'.
      expect(result.size).toBe(73)
      const hidden = [...result].filter(([, presets]) => presets.size === 0)
      const ids = hidden.map(([id]) => id)
      const others = ids.filter((id) => !generators(engine).includes(id))
      expect(others.sort()).toEqual(NOT_FROM_PRESETS)
    },
    TIMEOUT_MS,
  )

  it(
    'the interior, and parts out of sight, can be clicked from a preset view once isolated',
    () => {
      for (const id of [...NOT_FROM_PRESETS, ...generators('pw4000')]) {
        const result = coverage('pw4000', { isolatedId: id })
        expect([...result.keys()], id).toEqual([id])
        expect(result.get(id)!.size, id).toBeGreaterThan(0)
      }
    },
    TIMEOUT_MS,
  )

  it.each(['pw4000', 'trent-700'])(
    'the interior can be clicked from a preset view, the skin hidden (%s)',
    (engine) => {
      const result = coverage(engine, { skinHidden: true, only: INTERIOR })
      expect([...result.keys()].sort()).toEqual(INTERIOR)
      const hidden = [...result].filter(([, presets]) => presets.size === 0)
      expect(hidden.map(([id]) => id)).toEqual([])
    },
    TIMEOUT_MS,
  )

  it(
    'the doors that open can be clicked from a preset view when open',
    () => {
      const doors = findDoors(gltf.scene, isNodeId)
      const ids = doors.map((d) => d.id).sort()
      expect(ids).toHaveLength(3)
      applyDoors(doors, 1)
      try {
        const result = coverage('pw4000', { only: ids })
        expect([...result.keys()].sort()).toEqual(ids)
        for (const [id, presets] of result) {
          expect(presets.size, id).toBeGreaterThan(0)
        }
      } finally {
        applyDoors(doors, 0)
      }
    },
    TIMEOUT_MS,
  )
})
