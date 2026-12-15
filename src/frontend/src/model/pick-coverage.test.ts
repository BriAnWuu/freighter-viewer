// @vitest-environment node
// Every part the viewer draws can be clicked from at least one preset view:
// rays aimed along a preset's direction at points of the part's meshes hit it
// first (Phase 1 step 7.8).
import { existsSync, readFileSync } from 'node:fs'
import { Mesh, Raycaster, Vector3 } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { VIEW_PRESETS } from './camera.ts'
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
  function coverage(engine: string): Map<string, Set<string>> {
    const options = { ...defaultSelection(bundle.aircraft), engine }
    const lookups = buildLookups(applyOptions(bundle, options))
    applyNodeVisibility(gltf.scene, isNodeId, (id) => !!lookups.node(id))
    gltf.scene.updateWorldMatrix(true, true)

    const points = new Map<string, Vector3[]>()
    gltf.scene.traverse((o) => {
      if (!(o instanceof Mesh) || !isDrawn(o)) return
      const id = resolveNodeId(o, isNodeId)
      if (!id) return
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
      expect(result.size).toBe(26)
      const hidden = [...result].filter(([, presets]) => presets.size === 0)
      expect(hidden.map(([id]) => id)).toEqual([])
    },
    TIMEOUT_MS,
  )
})
