// @vitest-environment node
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildLookups } from './lookups.ts'
import { applyOptions, defaultSelection } from './options.ts'
import type { AircraftBundle, Node } from './schema.ts'
import { makeBundle, makeNode } from './test-fixtures.ts'

const ids = (nodes: readonly Node[]) => nodes.map((n) => n.id)

function bundleWith(nodes: Node[]): AircraftBundle {
  return { ...makeBundle(), nodes }
}

describe('buildLookups', () => {
  const lookups = buildLookups(
    bundleWith([
      makeNode('t.gear', null),
      makeNode('t.nose-gear', 't.gear'),
      makeNode('t.engines', null),
      makeNode('t.main-gear', 't.gear'),
      makeNode('t.nose-wheel', 't.nose-gear'),
    ]),
  )

  it('finds nodes by ID', () => {
    expect(lookups.node('t.nose-gear')?.parentId).toBe('t.gear')
    expect(lookups.node('t.none')).toBeUndefined()
  })

  it('lists roots and children in bundle order', () => {
    expect(ids(lookups.roots)).toEqual(['t.gear', 't.engines'])
    expect(ids(lookups.children('t.gear'))).toEqual([
      't.nose-gear',
      't.main-gear',
    ])
  })

  it('gives no children for a leaf or an unknown ID', () => {
    expect(lookups.children('t.nose-wheel')).toEqual([])
    expect(lookups.children('t.none')).toEqual([])
  })

  it('lists ancestors nearest first', () => {
    expect(ids(lookups.ancestors('t.nose-wheel'))).toEqual([
      't.nose-gear',
      't.gear',
    ])
    expect(lookups.ancestors('t.gear')).toEqual([])
    expect(lookups.ancestors('t.none')).toEqual([])
  })

  it('finds sources by ID', () => {
    expect(lookups.source('test-source')?.title).toBe('Test source')
    expect(lookups.source('none')).toBeUndefined()
  })

  it('treats a node with a missing parent as a root', () => {
    const orphaned = buildLookups(
      bundleWith([makeNode('t.a', null), makeNode('t.b', 't.gone')]),
    )
    expect(ids(orphaned.roots)).toEqual(['t.a', 't.b'])
    expect(orphaned.ancestors('t.b')).toEqual([])
  })

  it('stops at a parent cycle', () => {
    const cyclic = buildLookups(
      bundleWith([makeNode('t.a', 't.b'), makeNode('t.b', 't.a')]),
    )
    expect(ids(cyclic.ancestors('t.a'))).toEqual(['t.b'])
    expect(ids(cyclic.subtree('t.a'))).toEqual(['t.a', 't.b'])
  })

  it('lists a subtree depth-first, starting with the node', () => {
    expect(ids(lookups.subtree('t.gear'))).toEqual([
      't.gear',
      't.nose-gear',
      't.nose-wheel',
      't.main-gear',
    ])
    expect(ids(lookups.subtree('t.nose-wheel'))).toEqual(['t.nose-wheel'])
    expect(lookups.subtree('t.none')).toEqual([])
  })

  it('reflects the configuration it was built from', () => {
    const b = bundleWith([
      makeNode('t.engine', null),
      makeNode('t.engine-alpha', 't.engine', { when: { engine: 'alpha' } }),
      makeNode('t.engine-beta', 't.engine', { when: { engine: 'beta' } }),
    ])
    const beta = buildLookups(applyOptions(b, { engine: 'beta' }))
    expect(ids(beta.children('t.engine'))).toEqual(['t.engine-beta'])
    expect(beta.node('t.engine-alpha')).toBeUndefined()
  })
})

// Against the built A330-200F data. CI builds it before the frontend tests.
const realBundlePath = fileURLToPath(
  new URL('../../../../data/dist/a330-200f.json', import.meta.url),
)
describe.skipIf(!existsSync(realBundlePath))('A330-200F lookups', () => {
  const real = JSON.parse(
    readFileSync(realBundlePath, 'utf8'),
  ) as AircraftBundle
  const configured = applyOptions(real, defaultSelection(real.aircraft))
  const lookups = buildLookups(configured)

  it('reaches every node from the roots exactly once', () => {
    const reached: string[] = []
    const walk = (nodes: readonly Node[]) => {
      for (const n of nodes) {
        reached.push(n.id)
        walk(lookups.children(n.id))
      }
    }
    walk(lookups.roots)
    expect(reached.sort()).toEqual(ids(configured.nodes).sort())
  })

  it('resolves every cited source', () => {
    const cited = new Set<string>()
    for (const owner of [configured.aircraft, ...configured.nodes]) {
      for (const c of owner.citations) cited.add(c.source)
      for (const s of owner.specifications)
        for (const c of s.citations) cited.add(c.source)
    }
    for (const id of cited) expect(lookups.source(id), id).toBeDefined()
  })

  it('places an engine variant under its engine and system', () => {
    expect(ids(lookups.ancestors('a330-200f.engine-left-pw4000'))).toEqual([
      'a330-200f.engine-left',
      'a330-200f.powerplant',
    ])
  })
})
