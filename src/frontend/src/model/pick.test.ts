// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { Group, Mesh, Raycaster, Vector3, type Intersection } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { isDrawn, pickNodeId } from './pick.ts'
import { applyNodeVisibility } from './scene.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const hitOn = (object: Mesh) => ({ object }) as unknown as Intersection

describe('isDrawn', () => {
  it('needs the object and every ancestor visible', () => {
    const outer = new Group()
    const inner = new Mesh()
    outer.add(inner)
    expect(isDrawn(inner)).toBe(true)
    outer.visible = false
    expect(isDrawn(inner)).toBe(false)
  })
})

describe('pickNodeId', () => {
  const isNodeId = (id: string) => id === 't.a' || id === 't.b'
  const named = (id: string) => {
    const group = new Group()
    group.userData.name = id
    const part = new Mesh()
    part.userData.name = `${id}/part`
    group.add(part)
    return { group, part }
  }

  it('resolves the nearest drawn hit, skipping hidden ones', () => {
    const a = named('t.a')
    const b = named('t.b')
    a.group.visible = false
    expect(pickNodeId([hitOn(a.part), hitOn(b.part)], isNodeId)).toBe('t.b')
  })

  it('prefers a farther hit on a preferred node, else takes the nearest', () => {
    const a = named('t.a')
    const b = named('t.b')
    const hits = [hitOn(a.part), hitOn(b.part)]
    expect(pickNodeId(hits, isNodeId, (id) => id === 't.b')).toBe('t.b')
    expect(pickNodeId(hits, isNodeId, () => false)).toBe('t.a')
    b.group.visible = false
    expect(pickNodeId(hits, isNodeId, (id) => id === 't.b')).toBe('t.a')
  })

  it('returns null with no drawn hit', () => {
    const a = named('t.a')
    a.group.visible = false
    expect(pickNodeId([hitOn(a.part)], isNodeId)).toBeNull()
    expect(pickNodeId([], isNodeId)).toBeNull()
  })
})

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('picking on the A330-200F', () => {
  let gltf: GLTF
  let bundle: AircraftBundle
  let isNodeId: (id: string) => boolean
  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
    bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
    const ids = new Set(bundle.nodes.map((n) => n.id))
    isNodeId = (id) => ids.has(id)
  })

  function pickAlong(engine: string, origin: Vector3, direction: Vector3) {
    const options = { ...defaultSelection(bundle.aircraft), engine }
    const lookups = buildLookups(applyOptions(bundle, options))
    applyNodeVisibility(gltf.scene, isNodeId, (id) => !!lookups.node(id))
    gltf.scene.updateWorldMatrix(true, true)
    const hits = new Raycaster(origin, direction.normalize()).intersectObject(
      gltf.scene,
      true,
    )
    return pickNodeId(hits, isNodeId)
  }

  // From the left, at engine height, through the left nacelle. Both engine
  // variants are in the GLB at almost the same place; only one is drawn.
  const fromLeft = [new Vector3(40, 2.5, -20), new Vector3(-1, 0, 0)] as const

  it.each(['pw4000', 'trent-700'])('picks the drawn %s engine', (engine) => {
    expect(pickAlong(engine, ...fromLeft)).toBe(
      `a330-200f.engine-left-${engine}`,
    )
  })

  // At 20 m out the wing runs from about z = -29.9 to -35.3; -32 is about 40%
  // of the chord, clear of the control surfaces.
  it('picks a part mesh by its node: a wing from above', () => {
    expect(
      pickAlong('pw4000', new Vector3(20, 30, -32), new Vector3(0, -1, 0)),
    ).toBe('a330-200f.wings')
  })

  // From below, beside the nose gear wheels (|x| <= 0.56 m) and inside the
  // fairing's edge (about 0.8 m there).
  it('picks the nested fairing, not the fuselage around it', () => {
    expect(
      pickAlong('pw4000', new Vector3(0.65, -5, -6.67), new Vector3(0, 1, 0)),
    ).toBe('a330-200f.nose-gear-fairing')
  })
})
