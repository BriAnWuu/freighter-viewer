// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import { explodeScope, explodeScopeName } from './explode.ts'
import { drawnIds, NOTHING_HIDDEN } from './visibility.ts'

// gear (no mesh)
// ├── leg (mesh)
// │   ├── strut (mesh)
// │   └── wheels (mesh)
// └── door (mesh)
const mesh = { geometry: 'mesh' as const }
const lookups = buildLookups({
  ...makeBundle(),
  nodes: [
    makeNode('p.gear', null, { name: 'Gear' }),
    makeNode('p.leg', 'p.gear', { ...mesh, name: 'Leg' }),
    makeNode('p.strut', 'p.leg', mesh),
    makeNode('p.wheels', 'p.leg', mesh),
    makeNode('p.door', 'p.gear', mesh),
  ],
  relationships: [],
})
const all = drawnIds(lookups, NOTHING_HIDDEN)

describe('explodeScope', () => {
  it('is the whole aircraft with nothing selected', () => {
    expect(explodeScope(lookups, all, null)).toBeNull()
  })

  it('is the selected assembly', () => {
    expect(explodeScope(lookups, all, 'p.leg')).toBe('p.leg')
    expect(explodeScope(lookups, all, 'p.gear')).toBe('p.gear')
  })

  it('is the assembly a selected part belongs to', () => {
    expect(explodeScope(lookups, all, 'p.wheels')).toBe('p.leg')
  })

  it('counts only drawn parts', () => {
    const drawn = drawnIds(lookups, {
      ...NOTHING_HIDDEN,
      hiddenIds: new Set(['p.strut']),
    })
    // Leg and wheels are still two drawn nodes with meshes.
    expect(explodeScope(lookups, drawn, 'p.leg')).toBe('p.leg')
    const fewer = drawnIds(lookups, {
      ...NOTHING_HIDDEN,
      hiddenIds: new Set(['p.leg']),
    })
    expect(explodeScope(lookups, fewer, 'p.door')).toBeNull()
  })

  it('is the whole aircraft for an unknown selection', () => {
    expect(explodeScope(lookups, all, 'p.nope')).toBeNull()
  })
})

describe('explodeScopeName', () => {
  it('names the scope, or the whole aircraft', () => {
    expect(explodeScopeName(lookups, 'p.leg')).toBe('Leg')
    expect(explodeScopeName(lookups, null)).toBe('the whole aircraft')
  })
})
