// @vitest-environment node
/// <reference types="node" />
// The committed placeholder GLB (Phase 1 step 3), loaded the way the viewer
// loads it: three's GLTFLoader with the meshopt decoder.
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Mesh, type Object3D } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { beforeAll, describe, expect, it } from 'vitest'
import type { AircraftBundle } from '../data/schema.ts'
import { gltfName, resolveNodeId } from './nodeId.ts'

const repo = (path: string) =>
  fileURLToPath(new URL(`../../../../${path}`, import.meta.url))
const glbPath = repo('assets/3d-models/a330-200f/a330-200f.glb')
const layoutPath = repo('assets/3d-models/a330-200f/layout.json')
const bundlePath = repo('data/dist/a330-200f.json')

function loadGlb(path: string): Promise<GLTF> {
  const bytes = readFileSync(path)
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  )
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  return new Promise((resolve, reject) =>
    loader.parse(buffer, '', resolve, reject),
  )
}

function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = []
  root.traverse((o) => {
    if (o instanceof Mesh) out.push(o)
  })
  return out
}

describe('A330-200F placeholder model', () => {
  let gltf: GLTF
  beforeAll(async () => {
    gltf = await loadGlb(glbPath)
  })

  it('was built from the committed layout', () => {
    const layout = JSON.parse(readFileSync(layoutPath, 'utf8')) as {
      contentHash: string
    }
    expect(
      gltf.scene.userData.layoutHash,
      'The GLB is older than layout.json: run `pnpm model` and commit the GLB',
    ).toBe(layout.contentHash)
  })

  it('loses the IDs from object.name, so userData.name must be used', () => {
    const slats = gltf.scene.getObjectByProperty(
      'name',
      'a330-200fslats',
    ) as Object3D
    expect(slats).toBeDefined()
    expect(gltfName(slats)).toBe('a330-200f.slats')
  })

  describe.skipIf(!existsSync(bundlePath))('against the research data', () => {
    let bundle: AircraftBundle
    let isNodeId: (id: string) => boolean
    beforeAll(() => {
      bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
      const ids = new Set(bundle.nodes.map((n) => n.id))
      isNodeId = (id) => ids.has(id)
    })

    it('resolves every mesh to a node', () => {
      const unresolved = meshes(gltf.scene)
        .filter((m) => resolveNodeId(m, isNodeId) === null)
        .map(gltfName)
      expect(unresolved).toEqual([])
    })

    it('has one object for each mesh node, and none for other nodes', () => {
      const named: string[] = []
      gltf.scene.traverse((o) => {
        if (isNodeId(gltfName(o))) named.push(gltfName(o))
      })
      const meshNodes = bundle.nodes
        .filter((n) => n.geometry === 'mesh')
        .map((n) => n.id)
      expect(named.toSorted()).toEqual(meshNodes.toSorted())
    })

    it('resolves a nested part to the nearest node', () => {
      const blister = gltf.scene
        .getObjectsByProperty('name', 'a330-200fnose-gear-fairingblister')
        .at(0)
      expect(blister).toBeDefined()
      expect(resolveNodeId(blister ?? null, isNodeId)).toBe(
        'a330-200f.nose-gear-fairing',
      )
      expect(resolveNodeId(blister?.parent?.parent ?? null, isNodeId)).toBe(
        'a330-200f.fuselage',
      )
    })
  })
})
