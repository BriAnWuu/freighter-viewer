// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { repoPath } from '../model/test-glb.ts'
import { buildLookups } from './lookups.ts'
import { applyOptions, defaultSelection } from './options.ts'
import type { AircraftBundle } from './schema.ts'
import { matchRanges, normalize, queryTokens, searchNodes } from './search.ts'
import { makeBundle, makeNode } from './test-fixtures.ts'

describe('normalize', () => {
  it('folds case, accents and punctuation', () => {
    expect(normalize('  Nose-Gear  BLISTER, fairing ')).toBe(
      'nose gear blister fairing',
    )
    expect(normalize('Équipement très spécial')).toBe('equipement tres special')
    expect(normalize('Crew door 1L')).toBe('crew door 1l')
  })

  it('splits a query into words', () => {
    expect(queryTokens(' main  GEAR ')).toEqual(['main', 'gear'])
    expect(queryTokens(' -- ')).toEqual([])
  })
})

describe('searchNodes', () => {
  const lookups = buildLookups({
    ...makeBundle(),
    nodes: [
      makeNode('test-plane.landing-gear', null, { name: 'Landing gear' }),
      makeNode('test-plane.main-gear', 'test-plane.landing-gear', {
        name: 'Main landing gear',
        description: 'Carries most of the weight on the ground.',
      }),
      makeNode('test-plane.nose-fairing', null, {
        name: 'Nose fairing',
        aliases: ['La boufiolle', 'chin fairing'],
        description: 'Covers the lowered nose gear.',
      }),
      makeNode('test-plane.doors', null, {
        name: 'Doors',
        description: 'Passenger and cargo doors.',
      }),
    ],
  })
  const ids = (query: string) =>
    searchNodes(lookups, query).map((r) => r.node.id.replace('test-plane.', ''))

  it('finds nothing for a blank query', () => {
    expect(searchNodes(lookups, '   ')).toEqual([])
  })

  it('ranks an exact name first, then names that start with it, then the rest', () => {
    expect(ids('landing gear')).toEqual(['landing-gear', 'main-gear'])
    expect(ids('gear')).toEqual(['landing-gear', 'main-gear', 'nose-fairing'])
  })

  it('matches parts of words, in any order, ignoring case and accents', () => {
    expect(ids('GEA LAND')).toEqual(['landing-gear', 'main-gear'])
    expect(ids('boufiollé')).toEqual(['nose-fairing'])
  })

  it('says which field matched', () => {
    const field = (query: string) => searchNodes(lookups, query)[0]?.field
    expect(field('nose fairing')).toBe('name')
    expect(field('chin')).toBe('alias')
    expect(field('weight')).toBe('description')
    expect(field('main-gear')).toBe('name')
    expect(field('nose-fairing')).toBe('name')
  })

  it('searches the ID without the aircraft prefix', () => {
    expect(ids('test plane')).toEqual([])
    expect(ids('main gear')).toEqual(['main-gear'])
  })

  it('needs every word, but they may be in different fields', () => {
    expect(ids('doors cargo')).toEqual(['doors'])
    expect(searchNodes(lookups, 'fairing lowered')[0]?.field).toBe('several')
    expect(ids('doors weight')).toEqual([])
  })
})

describe('matchRanges', () => {
  it('marks each word where it appears, merged', () => {
    expect(matchRanges('Main landing gear', 'gear land')).toEqual([
      [5, 9],
      [13, 17],
    ])
    expect(matchRanges('Nose-gear', 'nose gear')).toEqual([
      [0, 4],
      [5, 9],
    ])
    expect(matchRanges('aaa', 'aa')).toEqual([[0, 3]])
  })

  it('lines up with accented text', () => {
    const text = 'La boufiollé'
    const [[start, end]] = matchRanges(text, 'iolle')
    expect(text.slice(start, end)).toBe('iollé')
  })

  it('marks nothing for a blank query', () => {
    expect(matchRanges('Doors', ' ')).toEqual([])
  })
})

const bundlePath = repoPath('data/dist/a330-200f.json')

describe.skipIf(!existsSync(bundlePath))('A330-200F search', () => {
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
  // Each engine option, so every node is in some configuration.
  const configurations = bundle.aircraft.options
    .find((o) => o.id === 'engine')!
    .choices.map((choice) =>
      buildLookups(
        applyOptions(bundle, {
          ...defaultSelection(bundle.aircraft),
          engine: choice.id,
        }),
      ),
    )

  it('finds every node by its own name, ranked first or tied with an equal name', () => {
    const missed: string[] = []
    for (const lookups of configurations) {
      for (const node of lookups.bundle.nodes) {
        const [top] = searchNodes(lookups, node.name)
        if (!top || normalize(top.node.name) !== normalize(node.name)) {
          missed.push(node.id)
        }
      }
    }
    expect(missed).toEqual([])
  })

  it('finds a node by an alias', () => {
    const [lookups] = configurations
    expect(searchNodes(lookups!, 'windshield')[0]?.node.id).toBe(
      'a330-200f.cockpit-windows',
    )
  })
})
