// @vitest-environment node
import { Group, Mesh, Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { gltfName, resolveNodeId } from './nodeId.ts'

const ids = new Set(['t.fuselage', 't.fairing'])
const isNodeId = (id: string) => ids.has(id)

function named(object: Object3D, original: string): Object3D {
  // What GLTFLoader does: a sanitized name, the original in userData.
  object.name = original.replace(/[./]/g, '')
  object.userData.name = original
  return object
}

describe('gltfName', () => {
  it('prefers the original glTF name in userData', () => {
    expect(gltfName(named(new Group(), 't.fuselage'))).toBe('t.fuselage')
  })

  it('falls back to object.name when nothing was sanitized', () => {
    const o = new Group()
    o.name = 'plain'
    expect(gltfName(o)).toBe('plain')
  })
})

describe('resolveNodeId', () => {
  const fuselage = named(new Group(), 't.fuselage')
  const barrel = named(new Mesh(), 't.fuselage/barrel')
  const fairing = named(new Group(), 't.fairing')
  const blister = named(new Mesh(), 't.fairing/blister')
  fuselage.add(barrel, fairing)
  fairing.add(blister)
  const stray = named(new Mesh(), 'stray')
  new Group().add(stray)

  it('resolves a part mesh to its ID-named parent', () => {
    expect(resolveNodeId(barrel, isNodeId)).toBe('t.fuselage')
  })

  it('stops at the nearest node, not an outer one', () => {
    expect(resolveNodeId(blister, isNodeId)).toBe('t.fairing')
  })

  it('accepts the ID-named object itself', () => {
    expect(resolveNodeId(fuselage, isNodeId)).toBe('t.fuselage')
  })

  it('returns null without a node above', () => {
    expect(resolveNodeId(stray, isNodeId)).toBeNull()
    expect(resolveNodeId(null, isNodeId)).toBeNull()
  })

  it('never matches the sanitized name', () => {
    const o = new Group()
    o.name = 't.fuselage'.replace('.', '')
    expect(resolveNodeId(o, isNodeId)).toBeNull()
  })
})
