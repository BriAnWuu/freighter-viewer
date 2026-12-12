// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  Vector3,
} from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { gltfName } from './nodeId.ts'
import { applyNodeVisibility, modelUrl, visibleBounds } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

describe('modelUrl', () => {
  it('points at the copied model under the base URL', () => {
    expect(modelUrl('a330-200f')).toBe('/models/a330-200f.glb')
  })
})

describe('visibleBounds', () => {
  it('ignores hidden objects', () => {
    const root = new Group()
    const shown = new Mesh(unitBox())
    const hidden = new Mesh(unitBox())
    hidden.position.set(100, 0, 0)
    hidden.visible = false
    root.add(shown, hidden)
    expect(visibleBounds(root).max.x).toBe(1)
  })
})

/** A geometry spanning (0, 0, 0) to (1, 1, 1). */
function unitBox() {
  return new BufferGeometry().setAttribute(
    'position',
    new Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3),
  )
}

describe.skipIf(!existsSync(bundlePath))('A330-200F model visibility', () => {
  let gltf: GLTF
  let bundle: AircraftBundle
  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
  })

  function shownIds(engine: string): string[] {
    const options = { ...defaultSelection(bundle.aircraft), engine }
    const lookups = buildLookups(applyOptions(bundle, options))
    const ids = new Set(bundle.nodes.map((n) => n.id))
    applyNodeVisibility(
      gltf.scene,
      (id) => ids.has(id),
      (id) => lookups.node(id) !== undefined,
    )
    const shown: string[] = []
    gltf.scene.traverseVisible((o) => {
      if (ids.has(gltfName(o))) shown.push(gltfName(o))
    })
    return shown
  }

  it.each([
    ['pw4000', 'trent-700'],
    ['trent-700', 'pw4000'],
  ])('shows the %s engines and hides the %s', (engine, other) => {
    const shown = shownIds(engine)
    for (const side of ['left', 'right']) {
      expect(shown).toContain(`a330-200f.engine-${side}-${engine}`)
      expect(shown).not.toContain(`a330-200f.engine-${side}-${other}`)
    }
    expect(shown).toContain('a330-200f.fuselage')
    expect(shown).toHaveLength(22) // 24 mesh nodes less the other engine pair
  })

  it('frames the shown model: about 60 m long and wide', () => {
    shownIds('pw4000')
    const size = visibleBounds(gltf.scene).getSize(new Vector3())
    expect(size.z).toBeCloseTo(58.82, 1)
    expect(size.x).toBeCloseTo(60.3, 1)
  })
})
