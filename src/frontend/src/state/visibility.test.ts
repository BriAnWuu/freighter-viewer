// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import {
  NOTHING_HIDDEN,
  drawableIds,
  drawnIds,
  hidesAnything,
  lockedBy,
  lockedReason,
  type Visibility,
} from './visibility.ts'

//   gear                 (no geometry of its own)
//   ├── nose-gear        mesh
//   │   └── nose-door    mesh
//   └── main-gear        mesh
//   hydraulics           (no geometry anywhere below)
//   └── pump
const lookups = buildLookups({
  ...makeBundle(),
  nodes: [
    makeNode('p.gear', null),
    makeNode('p.nose-gear', 'p.gear', { geometry: 'mesh', name: 'Nose gear' }),
    makeNode('p.nose-door', 'p.nose-gear', { geometry: 'mesh' }),
    makeNode('p.main-gear', 'p.gear', { geometry: 'mesh' }),
    makeNode('p.hydraulics', null),
    makeNode('p.pump', 'p.hydraulics'),
  ],
})
const ALL = lookups.bundle.nodes.map((n) => n.id)

const vis = (hidden: string[] = [], isolatedId: string | null = null) =>
  ({ hiddenIds: new Set(hidden), isolatedId }) satisfies Visibility

const drawn = (v: Visibility) => [...drawnIds(lookups, v)].sort()

describe('drawnIds', () => {
  it('draws every node when nothing is hidden', () => {
    expect(drawn(NOTHING_HIDDEN)).toEqual([...ALL].sort())
  })

  it('hides a hidden node with its subtree', () => {
    expect(drawn(vis(['p.nose-gear']))).toEqual(
      ['p.gear', 'p.hydraulics', 'p.main-gear', 'p.pump'].sort(),
    )
  })

  it('draws only the isolated subtree', () => {
    expect(drawn(vis([], 'p.nose-gear'))).toEqual([
      'p.nose-door',
      'p.nose-gear',
    ])
  })

  it('keeps nodes hidden inside the isolated subtree hidden', () => {
    expect(drawn(vis(['p.nose-door'], 'p.gear'))).toEqual([
      'p.gear',
      'p.main-gear',
      'p.nose-gear',
    ])
  })

  it('draws nothing for an unknown isolated node', () => {
    expect(drawn(vis([], 'p.nope'))).toEqual([])
  })
})

describe('lockedBy', () => {
  it('locks nothing when nothing is hidden', () => {
    for (const id of ALL)
      expect(lockedBy(lookups, NOTHING_HIDDEN, id)).toBeNull()
  })

  it('locks the subtree of a hidden node, but not the node itself', () => {
    const v = vis(['p.nose-gear'])
    expect(lockedBy(lookups, v, 'p.nose-gear')).toBeNull()
    expect(lockedBy(lookups, v, 'p.nose-door')).toEqual({
      reason: 'hidden-ancestor',
      id: 'p.nose-gear',
    })
    expect(lockedReason(lookups, v, 'p.nose-door')).toBe(
      'Hidden with Nose gear',
    )
  })

  it('locks everything outside the isolated node', () => {
    const v = vis([], 'p.nose-gear')
    expect(lockedBy(lookups, v, 'p.nose-gear')).toBeNull()
    expect(lockedBy(lookups, v, 'p.nose-door')).toBeNull()
    expect(lockedBy(lookups, v, 'p.gear')).toEqual({
      reason: 'outside-isolation',
    })
    expect(lockedReason(lookups, v, 'p.main-gear')).toBe(
      'Outside the isolated part',
    )
  })

  it('locks the subtree of a hidden isolated node', () => {
    expect(
      lockedBy(lookups, vis(['p.nose-gear'], 'p.nose-gear'), 'p.nose-door'),
    ).toEqual({ reason: 'hidden-ancestor', id: 'p.nose-gear' })
  })
})

describe('hidesAnything', () => {
  it('is true once anything is hidden or isolated', () => {
    expect(hidesAnything(NOTHING_HIDDEN)).toBe(false)
    expect(hidesAnything(vis(['p.gear']))).toBe(true)
    expect(hidesAnything(vis([], 'p.gear'))).toBe(true)
  })
})

describe('drawableIds', () => {
  it('holds nodes with geometry and their ancestors, nothing else', () => {
    expect([...drawableIds(lookups)].sort()).toEqual(
      ['p.gear', 'p.main-gear', 'p.nose-door', 'p.nose-gear'].sort(),
    )
  })
})
