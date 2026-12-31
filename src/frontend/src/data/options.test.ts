// @vitest-environment node
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  applyOptions,
  defaultSelection,
  effectiveWhen,
  isNodeVisible,
  matches,
  resolveSelection,
} from './options.ts'
import type { AircraftBundle, Node, Specification } from './schema.ts'
import { makeBundle, makeNode } from './test-fixtures.ts'

const byId = (nodes: Node[]) => new Map(nodes.map((n) => [n.id, n]))

function spec(key: string, when: Record<string, string> = {}): Specification {
  return {
    confidence: 'manufacturer',
    citations: [],
    basis: null,
    key,
    when,
    label: key,
    value: 1,
    unit: 'm',
    condition: null,
    notes: null,
  }
}

const aircraft = makeBundle().aircraft // engine: alpha (default) | beta

describe('selection', () => {
  it('defaults every group', () => {
    expect(defaultSelection(aircraft)).toEqual({ engine: 'alpha' })
  })

  it.each([
    ['a valid choice', { engine: 'beta' }, { engine: 'beta' }],
    ['nothing', {}, { engine: 'alpha' }],
    ['an unknown choice', { engine: 'gamma' }, { engine: 'alpha' }],
    ['an unknown group', { wing: 'long' }, { engine: 'alpha' }],
  ])('resolves %s', (_name, requested, expected) => {
    expect(resolveSelection(aircraft, requested)).toEqual(expected)
  })
})

describe('matches', () => {
  it.each([
    [{}, { engine: 'alpha' }, true],
    [{ engine: 'alpha' }, { engine: 'alpha' }, true],
    [{ engine: 'beta' }, { engine: 'alpha' }, false],
    [{ engine: 'alpha', wing: 'long' }, { engine: 'alpha' }, false],
    [{ wing: 'long' }, {}, false],
  ])('%o under %o is %s', (when, selection, expected) => {
    expect(matches(when, selection)).toBe(expected)
  })
})

// The same cases as effective_when in validate.py and its tests.
describe('effectiveWhen', () => {
  it('merges a node with its ancestors', () => {
    const nodes = byId([
      makeNode('t.root', null, { when: { wing: 'long' } }),
      makeNode('t.mid', 't.root'),
      makeNode('t.leaf', 't.mid', { when: { engine: 'alpha' } }),
    ])
    expect(effectiveWhen('t.leaf', nodes)).toEqual({
      when: { engine: 'alpha', wing: 'long' },
      conflict: null,
    })
  })

  it('reports a child that contradicts its parent; the nearest value wins', () => {
    const nodes = byId([
      makeNode('t.p', null, { when: { engine: 'alpha' } }),
      makeNode('t.c', 't.p', { when: { engine: 'beta' } }),
    ])
    expect(effectiveWhen('t.c', nodes)).toEqual({
      when: { engine: 'beta' },
      conflict: 'engine',
    })
  })

  it('accepts a child that repeats its parent', () => {
    const nodes = byId([
      makeNode('t.p', null, { when: { engine: 'alpha' } }),
      makeNode('t.c', 't.p', { when: { engine: 'alpha' } }),
    ])
    expect(effectiveWhen('t.c', nodes).conflict).toBeNull()
  })

  it('stops at a missing parent', () => {
    const nodes = byId([
      makeNode('t.c', 't.gone', { when: { engine: 'alpha' } }),
    ])
    expect(effectiveWhen('t.c', nodes)).toEqual({
      when: { engine: 'alpha' },
      conflict: null,
    })
  })

  it('stops at a cycle', () => {
    const nodes = byId([
      makeNode('t.a', 't.b', { when: { engine: 'alpha' } }),
      makeNode('t.b', 't.a', { when: { wing: 'long' } }),
    ])
    expect(effectiveWhen('t.a', nodes).when).toEqual({
      engine: 'alpha',
      wing: 'long',
    })
  })

  it('returns nothing for an unknown node', () => {
    expect(effectiveWhen('t.none', new Map())).toEqual({
      when: {},
      conflict: null,
    })
  })
})

describe('isNodeVisible', () => {
  const nodes = byId([
    makeNode('t.engine', null),
    makeNode('t.engine-alpha', 't.engine', { when: { engine: 'alpha' } }),
    makeNode('t.fan', 't.engine-alpha'),
    makeNode('t.bad', 't.engine-alpha', { when: { engine: 'beta' } }),
  ])

  it.each([
    ['t.engine', 'beta', true],
    ['t.engine-alpha', 'alpha', true],
    ['t.engine-alpha', 'beta', false],
    ['t.fan', 'alpha', true],
    ['t.fan', 'beta', false],
    ['t.bad', 'alpha', false],
    ['t.bad', 'beta', false],
  ])('%s with engine %s: %s', (id, engine, expected) => {
    expect(isNodeVisible(id, nodes, { engine })).toBe(expected)
  })
})

describe('applyOptions', () => {
  function bundle(): AircraftBundle {
    const b = makeBundle()
    b.aircraft.specifications = [
      spec('length'),
      spec('payload-alpha', { engine: 'alpha' }),
      spec('payload-beta', { engine: 'beta' }),
    ]
    b.nodes = [
      makeNode('test-plane.engine', null, {
        specifications: [spec('model-alpha', { engine: 'alpha' })],
      }),
      makeNode('test-plane.engine-alpha', 'test-plane.engine', {
        when: { engine: 'alpha' },
      }),
      makeNode('test-plane.fan-alpha', 'test-plane.engine-alpha'),
      makeNode('test-plane.engine-beta', 'test-plane.engine', {
        when: { engine: 'beta' },
      }),
    ]
    b.relationships = [
      {
        ...b.relationships[0],
        from: 'test-plane.fan-alpha',
        to: 'test-plane.engine',
        when: {},
      },
      {
        ...b.relationships[0],
        from: 'test-plane.engine-beta',
        to: 'test-plane.engine',
        when: {},
      },
      {
        ...b.relationships[0],
        from: 'test-plane.engine',
        to: 'test-plane.engine',
        when: { engine: 'beta' },
      },
    ]
    return b
  }

  const ids = (b: AircraftBundle) => ({
    nodes: b.nodes.map((n) => n.id),
    aircraftSpecs: b.aircraft.specifications.map((s) => s.key),
    engineSpecs: b.nodes[0].specifications.map((s) => s.key),
    relationships: b.relationships.map((r) => `${r.from}>${r.to}`),
  })

  it('keeps what applies to the default choice', () => {
    expect(ids(applyOptions(bundle(), { engine: 'alpha' }))).toEqual({
      nodes: [
        'test-plane.engine',
        'test-plane.engine-alpha',
        'test-plane.fan-alpha',
      ],
      aircraftSpecs: ['length', 'payload-alpha'],
      engineSpecs: ['model-alpha'],
      relationships: ['test-plane.fan-alpha>test-plane.engine'],
    })
  })

  it('keeps what applies to the other choice', () => {
    expect(ids(applyOptions(bundle(), { engine: 'beta' }))).toEqual({
      nodes: ['test-plane.engine', 'test-plane.engine-beta'],
      aircraftSpecs: ['length', 'payload-beta'],
      engineSpecs: [],
      relationships: [
        'test-plane.engine-beta>test-plane.engine',
        'test-plane.engine>test-plane.engine',
      ],
    })
  })

  it('does not change its input', () => {
    const input = bundle()
    const before = structuredClone(input)
    applyOptions(input, { engine: 'beta' })
    expect(input).toEqual(before)
  })
})

// Against the built A330-200F data. CI builds it before the frontend tests.
const realBundlePath = fileURLToPath(
  new URL('../../../../data/dist/a330-200f.json', import.meta.url),
)
describe.skipIf(!existsSync(realBundlePath))('A330-200F engine option', () => {
  const real = JSON.parse(
    readFileSync(realBundlePath, 'utf8'),
  ) as AircraftBundle
  const engineNodes = (b: AircraftBundle) =>
    b.nodes.map((n) => n.id).filter((id) => /engine-(left|right)-/.test(id))

  it('no node contradicts an ancestor', () => {
    const nodes = byId(real.nodes)
    for (const n of real.nodes) {
      expect(effectiveWhen(n.id, nodes).conflict, n.id).toBeNull()
    }
  })

  it.each(real.aircraft.options[0]?.choices.map((c) => c.id) ?? [])(
    'with %s shows only that engine, and hides nothing else',
    (choice) => {
      const configured = applyOptions(real, { engine: choice })
      expect(engineNodes(configured)).toEqual([
        `a330-200f.engine-left-${choice}`,
        `a330-200f.engine-right-${choice}`,
      ])
      // The other engine pair and its two generators.
      const hidden = real.nodes.length - configured.nodes.length
      expect(hidden).toBe(engineNodes(real).length - 2 + 2)
      for (const side of ['left', 'right']) {
        expect(configured.nodes.map((n) => n.id)).toContain(
          `a330-200f.idg-${side}-${choice}`,
        )
      }
    },
  )
})
