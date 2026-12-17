// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { citationIndex, groupByNode } from './citations.ts'
import { buildLookups } from './lookups.ts'
import { applyOptions, defaultSelection } from './options.ts'
import type { AircraftBundle } from './schema.ts'
import { makeBundle } from './test-fixtures.ts'

describe('citationIndex', () => {
  const bundle = makeBundle()
  bundle.aircraft.specifications = [
    {
      confidence: 'manufacturer',
      citations: [{ source: 'test-source', locator: 'p. 7', note: null }],
      basis: null,
      key: 'overall-length',
      when: {},
      label: 'Overall length',
      value: 58.82,
      unit: 'm',
      condition: null,
      notes: null,
    },
  ]
  bundle.relationships[0].citations = [
    { source: 'test-source', locator: 'p. 9', note: null },
  ]
  const lookups = buildLookups(applyOptions(bundle, { engine: 'alpha' }))
  const items = citationIndex(lookups).get('test-source')!

  it('lists every citing record in bundle order, with its locator', () => {
    expect(items.map((i) => `${i.kind}: ${i.label}`)).toEqual([
      'aircraft: Test Plane',
      'option: Engine option',
      'specification: Overall length',
      'node: test-plane.landing-gear',
      'node: test-plane.nose-gear',
      'node: test-plane.engine-alpha',
      'relationship: test-plane.nose-gear attached to test-plane.landing-gear',
      'areas: Area zones',
    ])
    expect(items[2].citation.locator).toBe('p. 7')
  })

  it('leaves out what the options leave out', () => {
    const beta = buildLookups(applyOptions(bundle, { engine: 'beta' }))
    const labels = citationIndex(beta)
      .get('test-source')!
      .map((i) => i.label)
    expect(labels).not.toContain('test-plane.engine-alpha')
  })

  it('groups by node, aircraft-level records first', () => {
    expect(groupByNode(items).map((g) => [g.nodeId, g.items.length])).toEqual([
      [null, 4],
      ['test-plane.landing-gear', 1],
      ['test-plane.nose-gear', 2],
      ['test-plane.engine-alpha', 1],
    ])
  })
})

const bundlePath = resolve(
  import.meta.dirname,
  '../../../../data/dist/a330-200f.json',
)

describe.skipIf(!existsSync(bundlePath))('A330-200F citations', () => {
  it('has citations for every source in the bundle, and only those', () => {
    const real = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
    for (const choice of real.aircraft.options[0].choices) {
      const lookups = buildLookups(
        applyOptions(real, {
          ...defaultSelection(real.aircraft),
          engine: choice.id,
        }),
      )
      const index = citationIndex(lookups)
      expect([...index.keys()].sort()).toEqual(
        real.sources.map((s) => s.id).sort(),
      )
    }
  })
})
