// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { Mesh, MeshStandardMaterial, type Object3D } from 'three'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import { applyOptions, defaultSelection } from '../data/options.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { applyHighlight, nodeIdsAbove, ownMaterials } from './highlight.ts'
import { resolveNodeId } from './nodeId.ts'
import { loadGlb, repoPath } from './test-glb.ts'

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = []
  root.traverse((o) => {
    if (o instanceof Mesh) out.push(o)
  })
  return out
}

describe.skipIf(!existsSync(bundlePath))('highlight on the A330-200F', () => {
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
    ownMaterials(gltf.scene)
  })

  const subtree = (id: string | null) =>
    new Set(id ? lookups.subtree(id).map((n) => n.id) : [])

  /** Node of each mesh with the given level, as a sorted unique list. */
  function lit(level: string): string[] {
    const ids = meshes(gltf.scene)
      .filter((m) => m.userData.highlight === level)
      .map((m) => resolveNodeId(m, isNodeId) ?? '?')
    return [...new Set(ids)].sort()
  }

  it('gives every mesh its own material, once', () => {
    const all = meshes(gltf.scene)
    const materials = new Set(all.map((m) => m.material))
    expect(materials.size).toBe(all.length)
    const first = all[0].material
    ownMaterials(gltf.scene)
    expect(all[0].material).toBe(first)
  })

  it('lights a selected node and the nodes nested under it', () => {
    applyHighlight(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.fuselage'),
      new Set(),
    )
    expect(lit('selected')).toEqual([
      'a330-200f.cabin-windows',
      'a330-200f.cockpit-windows',
      'a330-200f.fuselage',
      'a330-200f.nose-gear-fairing',
    ])
  })

  it('lights every assembly of a selected system', () => {
    applyHighlight(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.landing-gear'),
      subtree('a330-200f.wings'),
    )
    expect(lit('selected')).toEqual([
      'a330-200f.main-landing-gear-left',
      'a330-200f.main-landing-gear-right',
      'a330-200f.nose-landing-gear',
    ])
    expect(lit('hovered')).toEqual(['a330-200f.wings'])
  })

  it('prefers selected over hovered, and restores the rest', () => {
    applyHighlight(
      gltf.scene,
      isNodeId,
      subtree('a330-200f.wings'),
      subtree('a330-200f.wings'),
    )
    expect(lit('selected')).toEqual(['a330-200f.wings'])
    expect(lit('hovered')).toEqual([])

    applyHighlight(gltf.scene, isNodeId, new Set(), new Set())
    expect(lit('selected')).toEqual([])
    for (const mesh of meshes(gltf.scene)) {
      const material = mesh.material as MeshStandardMaterial
      expect(material.emissiveIntensity).toBe(material.userData.baseIntensity)
      expect(material.emissive.equals(material.userData.baseEmissive)).toBe(
        true,
      )
    }
  })

  it('collects every node ID above a mesh, nearest first', () => {
    const blister = meshes(gltf.scene).find(
      (m) => m.userData.name === 'a330-200f.nose-gear-fairing/blister',
    )
    expect(blister && nodeIdsAbove(blister, isNodeId)).toEqual([
      'a330-200f.nose-gear-fairing',
      'a330-200f.fuselage',
    ])
  })
})
