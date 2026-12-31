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
import { drawnIds } from '../state/visibility.ts'
import { isDrawn } from './pick.ts'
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

describe('applyNodeVisibility', () => {
  // body (node) ─ body/skin (part)
  //             └ fairing (node) ─ fairing/panel (part)
  // engine (node, itself a mesh)
  function scene() {
    const named = <T extends Group | Mesh>(object: T, name: string) => {
      object.userData.name = name
      return object
    }
    const root = new Group()
    const body = named(new Group(), 'body')
    const skin = named(new Mesh(unitBox()), 'body/skin')
    const fairing = named(new Group(), 'fairing')
    const panel = named(new Mesh(unitBox()), 'fairing/panel')
    const engine = named(new Mesh(unitBox()), 'engine')
    fairing.add(panel)
    body.add(skin, fairing)
    root.add(body, engine)
    return { root, body, skin, fairing, panel, engine }
  }
  const nodes = new Set(['body', 'fairing', 'engine'])
  const isNodeId = (id: string) => nodes.has(id)
  const all = () => true

  it('draws a nested node whose parent node is not drawn', () => {
    const s = scene()
    applyNodeVisibility(s.root, isNodeId, all, (id) => id === 'fairing')
    expect(isDrawn(s.panel)).toBe(true)
    expect(isDrawn(s.skin)).toBe(false)
    expect(isDrawn(s.engine)).toBe(false)
  })

  it('hides a node object left out by the options, with what it holds', () => {
    const s = scene()
    applyNodeVisibility(s.root, isNodeId, (id) => id !== 'body', all)
    expect(isDrawn(s.skin)).toBe(false)
    expect(isDrawn(s.panel)).toBe(false)
    expect(isDrawn(s.engine)).toBe(true)
  })

  it('draws everything again when every node is drawn', () => {
    const s = scene()
    applyNodeVisibility(s.root, isNodeId, all, () => false)
    applyNodeVisibility(s.root, isNodeId, all)
    for (const mesh of [s.skin, s.panel, s.engine]) {
      expect(isDrawn(mesh)).toBe(true)
    }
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

  function shownIds(
    engine: string,
    visibility = {
      hiddenIds: new Set<string>(),
      isolatedId: null as string | null,
    },
  ): string[] {
    const options = { ...defaultSelection(bundle.aircraft), engine }
    const lookups = buildLookups(applyOptions(bundle, options))
    const ids = new Set(bundle.nodes.map((n) => n.id))
    const drawn = drawnIds(lookups, visibility)
    applyNodeVisibility(
      gltf.scene,
      (id) => ids.has(id),
      (id) => lookups.node(id) !== undefined,
      (id) => drawn.has(id),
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
    // 80 mesh nodes less the other engine pair and its two generators
    expect(shown).toHaveLength(76)
  })

  /** Node IDs with a drawn part mesh, i.e. what is on screen. */
  function drawnMeshNodes(): string[] {
    const out = new Set<string>()
    gltf.scene.traverseVisible((o) => {
      const name = gltfName(o)
      if (o instanceof Mesh && name.includes('/')) out.add(name.split('/')[0])
    })
    return [...out].sort()
  }

  it('isolates the nose-gear fairing inside the fuselage object', () => {
    shownIds('pw4000', {
      hiddenIds: new Set(),
      isolatedId: 'a330-200f.nose-gear-fairing',
    })
    expect(drawnMeshNodes()).toEqual(['a330-200f.nose-gear-fairing'])
  })

  it('hides the fuselage with the windows, fairing and floors under it', () => {
    shownIds('pw4000', {
      hiddenIds: new Set(['a330-200f.fuselage']),
      isolatedId: null,
    })
    const drawn = drawnMeshNodes()
    expect(drawn).not.toContain('a330-200f.fuselage')
    expect(drawn).not.toContain('a330-200f.cabin-windows')
    expect(drawn).not.toContain('a330-200f.nose-gear-fairing')
    expect(drawn).not.toContain('a330-200f.main-deck-floor')
    expect(drawn).not.toContain('a330-200f.lower-deck-floor')
    expect(drawn).toContain('a330-200f.wings')
    // The cargo compartments belong to the cargo system, not the fuselage.
    expect(drawn).toContain('a330-200f.main-deck-cargo-compartment')
    // 73 with a mesh (the gear legs are empties), less 6.
    expect(drawn).toHaveLength(73 - 6)
  })

  it('frames the shown model: about 60 m long and wide', () => {
    shownIds('pw4000')
    const size = visibleBounds(gltf.scene).getSize(new Vector3())
    expect(size.z).toBeCloseTo(58.82, 1)
    expect(size.x).toBeCloseTo(60.3, 1)
  })
})
