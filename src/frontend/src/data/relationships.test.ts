// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultSelection } from './options.ts'
import { buildLookups } from './lookups.ts'
import { applyOptions } from './options.ts'
import {
  RELATION_WORDS,
  inheritedGroups,
  relatedGroups,
} from './relationships.ts'
import type { AircraftBundle, Relationship } from './schema.ts'
import { makeBundle, makeNode } from './test-fixtures.ts'

const link = (
  from: string,
  type: Relationship['type'],
  to: string,
  when: Relationship['when'] = {},
): Relationship => ({
  confidence: 'manufacturer',
  citations: [{ source: 'test-source', locator: 'p. 1', note: null }],
  basis: null,
  from,
  to,
  type,
  when,
  description: null,
})

//   hydraulics ──actuates──► gear ◄──attaches-to── leg
//   hydraulics ──powers────► leg
//   engine-alpha ──attaches-to──► wing   (engine: alpha only)
function bundle(): AircraftBundle {
  return {
    ...makeBundle(),
    nodes: [
      makeNode('p.hydraulics', null, { name: 'Hydraulics' }),
      makeNode('p.gear', null, { name: 'Gear' }),
      makeNode('p.leg', 'p.gear', { name: 'Leg' }),
      makeNode('p.wing', null, { name: 'Wing' }),
      makeNode('p.engine-alpha', null, {
        name: 'Engine alpha',
        when: { engine: 'alpha' },
      }),
    ],
    relationships: [
      link('p.hydraulics', 'actuates', 'p.gear'),
      link('p.leg', 'attaches-to', 'p.gear'),
      link('p.hydraulics', 'powers', 'p.leg'),
      link('p.engine-alpha', 'attaches-to', 'p.wing', { engine: 'alpha' }),
    ],
  }
}

const read = (lookups: ReturnType<typeof buildLookups>, id: string) =>
  relatedGroups(lookups, id).map(
    (g) => `${g.verb}: ${g.items.map((i) => i.other.name).join(', ')}`,
  )

describe('relatedGroups', () => {
  const lookups = buildLookups(bundle())

  it('reads each relationship from both ends', () => {
    expect(read(lookups, 'p.hydraulics')).toEqual([
      'Actuates: Gear',
      'Powers: Leg',
    ])
    expect(read(lookups, 'p.gear')).toEqual([
      'Actuated by: Hydraulics',
      'Carries: Leg',
    ])
    expect(read(lookups, 'p.leg')).toEqual([
      'Attached to: Gear',
      'Powered by: Hydraulics',
    ])
  })

  it('marks the direction and keeps the relationship', () => {
    const [group] = relatedGroups(lookups, 'p.gear')
    expect(group.items[0].outgoing).toBe(false)
    expect(group.items[0].relationship.type).toBe('actuates')
  })

  it('has nothing for an unrelated or unknown node', () => {
    expect(relatedGroups(lookups, 'p.nope')).toEqual([])
  })

  it('follows the option selection', () => {
    const alpha = buildLookups(applyOptions(bundle(), { engine: 'alpha' }))
    const beta = buildLookups(applyOptions(bundle(), { engine: 'beta' }))
    expect(read(alpha, 'p.wing')).toEqual(['Carries: Engine alpha'])
    expect(read(beta, 'p.wing')).toEqual([])
  })

  it('has wording for every relationship type in both directions', () => {
    for (const words of Object.values(RELATION_WORDS)) {
      expect(words.outgoing).toMatch(/^[A-Z]/)
      expect(words.incoming).toMatch(/^[A-Z]/)
    }
  })
})

describe('inheritedGroups', () => {
  const lookups = buildLookups(bundle())

  it('lists the ancestors’ relationships, without the ones back to the node', () => {
    const [through] = inheritedGroups(lookups, 'p.leg')
    expect(through.ancestor.id).toBe('p.gear')
    expect(through.count).toBe(1)
    expect(
      through.groups.map(
        (g) => `${g.verb}: ${g.items.map((i) => i.other.name).join(', ')}`,
      ),
    ).toEqual(['Actuated by: Hydraulics'])
  })

  it('skips ancestors with nothing to add', () => {
    expect(inheritedGroups(lookups, 'p.gear')).toEqual([])
  })
})

const bundlePath = resolve(
  import.meta.dirname,
  '../../../../data/dist/a330-200f.json',
)

describe.skipIf(!existsSync(bundlePath))('A330-200F relationships', () => {
  const real = existsSync(bundlePath)
    ? (JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle)
    : null

  it('reaches the pylon from each engine variant, through its parent', () => {
    if (!real) return
    for (const choice of real.aircraft.options[0].choices) {
      const lookups = buildLookups(
        applyOptions(real, {
          ...defaultSelection(real.aircraft),
          engine: choice.id,
        }),
      )
      for (const side of ['left', 'right']) {
        const [through] = inheritedGroups(
          lookups,
          `a330-200f.engine-${side}-${choice.id}`,
        )
        expect(through.ancestor.id).toBe(`a330-200f.engine-${side}`)
        expect(through.groups[0].items[0].other.id).toBe(
          `a330-200f.pylon-${side}`,
        )
      }
    }
  })

  it('cites a source for every relationship', () => {
    if (!real) return
    for (const r of real.relationships) {
      expect(r.citations.length, `${r.from} ${r.type} ${r.to}`).toBeGreaterThan(
        0,
      )
    }
  })
})
