// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { Group, Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import type { AircraftBundle } from '../data/schema.ts'
import { findSchematic } from './schematic.ts'
import { loadGlb, repoPath } from './test-glb.ts'

describe('findSchematic', () => {
  it('finds node objects marked schematic, nothing else', () => {
    const root = new Group()
    const marked = new Object3D()
    marked.name = 'a.pump'
    marked.userData.schematic = true
    const plain = new Object3D()
    plain.name = 'a.wing'
    const stray = new Object3D()
    stray.name = 'a.pump/part'
    stray.userData.schematic = true
    root.add(marked, plain, stray)
    const ids = new Set(['a.pump', 'a.wing'])
    expect(findSchematic(root, (id) => ids.has(id))).toEqual(
      new Set(['a.pump']),
    )
  })
})

const glbPath = repoPath('assets/3d-models/a330-200f/a330-200f.glb')
const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('A330-200F schematic parts', () => {
  it('marks the system components, and only them', async () => {
    const gltf = await loadGlb(glbPath)
    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf8'),
    ) as AircraftBundle
    const ids = new Set(bundle.nodes.map((n) => n.id))
    const found = [...findSchematic(gltf.scene, (id) => ids.has(id))].sort()
    expect(found).toEqual(
      [
        'blue-hydraulic-reservoir',
        'external-power-receptacles',
        'green-hydraulic-reservoir',
        'ground-air-connections',
        'idg-left-pw4000',
        'idg-left-trent-700',
        'idg-right-pw4000',
        'idg-right-trent-700',
        'ram-air-turbine',
        'yellow-hydraulic-reservoir',
      ].map((s) => `a330-200f.${s}`),
    )
    // Each sits under a hydraulic, electrical or air conditioning system.
    const systems = new Set([
      'a330-200f.hydraulic-power',
      'a330-200f.electrical-power',
      'a330-200f.air-conditioning',
    ])
    const byId = new Map(bundle.nodes.map((n) => [n.id, n]))
    for (const id of found) {
      let top = byId.get(id)!
      while (top.parentId) top = byId.get(top.parentId)!
      expect(systems.has(top.id), id).toBe(true)
    }
  })
})
