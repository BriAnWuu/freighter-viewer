// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { searchGlossary, termMatcher, type Segment } from './glossary.ts'
import type { AircraftBundle } from './schema.ts'
import { makeTerm } from './test-fixtures.ts'

const glossary = [
  makeTerm('stabilizer', { term: 'Stabilizer' }),
  makeTerm('horizontal-stabilizer', { term: 'Horizontal stabilizer' }),
  makeTerm('bogie', { term: 'Bogie', aliases: ['bogie truck'] }),
  makeTerm('apu', { term: 'Auxiliary power unit', aliases: ['APU'] }),
  makeTerm('flap', { term: 'Flap' }),
  makeTerm('fly-by-wire', { term: 'Fly-by-wire' }),
  makeTerm('bus', { term: 'Bus' }),
]
const matcher = termMatcher(glossary)
/** The linked pieces, as "text→id". */
const links = (text: string, skip?: string) =>
  matcher
    .segments(text, skip)
    .filter((s): s is Required<Segment> => s.termId !== undefined)
    .map((s) => `${s.text}→${s.termId}`)

describe('termMatcher', () => {
  it('splits text into plain pieces and links, losing nothing', () => {
    const text = 'The bogie carries four wheels.'
    const segments = matcher.segments(text)
    expect(segments.map((s) => s.text).join('')).toBe(text)
    expect(segments).toEqual([
      { text: 'The ' },
      { text: 'bogie', termId: 'bogie' },
      { text: ' carries four wheels.' },
    ])
  })

  it('prefers the longest name', () => {
    expect(links('The horizontal stabilizer and its elevators.')).toEqual([
      'horizontal stabilizer→horizontal-stabilizer',
    ])
    expect(links('A bogie truck.')).toEqual(['bogie truck→bogie'])
  })

  it('links only the first mention of each term', () => {
    expect(links('Bogie, then bogie, then the APU and the bogie.')).toEqual([
      'Bogie→bogie',
      'APU→apu',
    ])
  })

  it('treats a name and its aliases as one term', () => {
    expect(links('The auxiliary power unit (APU).')).toEqual([
      'auxiliary power unit→apu',
    ])
  })

  it('matches plurals in -s and -es, and any case', () => {
    expect(links('Two Flaps and two buses.')).toEqual([
      'Flaps→flap',
      'buses→bus',
    ])
  })

  it('matches whole words only', () => {
    expect(links('Flapping, unflap, flap-track and a bogies2.')).toEqual([])
    expect(links('Fly-by-wire controls.')).toEqual(['Fly-by-wire→fly-by-wire'])
  })

  it('matches an all-capitals abbreviation only in capitals', () => {
    expect(links('The apu and the APU.')).toEqual(['APU→apu'])
  })

  it('leaves out the skipped term', () => {
    expect(links('A bogie with a flap.', 'bogie')).toEqual(['flap→flap'])
  })

  it('skips a mention inside a phrase where it means something else', () => {
    const withPitch = termMatcher([
      ...glossary,
      makeTerm('pitch', { term: 'Pitch', notLinkedIn: ['bogie pitch'] }),
    ])
    const linked = (text: string) =>
      withPitch
        .segments(text)
        .filter((s) => s.termId)
        .map((s) => `${s.text}→${s.termId}`)
    // Other terms in the phrase still link; a later mention links.
    expect(linked('A bogie pitch trimmer sets the pitch.')).toEqual([
      'bogie→bogie',
      'pitch→pitch',
    ])
    expect(linked('Bogie Pitch trimmer.')).toEqual(['Bogie→bogie'])
  })

  it('returns the text as it is with an empty glossary', () => {
    expect(termMatcher([]).segments('A bogie.')).toEqual([{ text: 'A bogie.' }])
  })
})

describe('searchGlossary', () => {
  it('lists every term alphabetically for a blank query', () => {
    expect(searchGlossary(glossary, '  ').map((t) => t.term)).toEqual([
      'Auxiliary power unit',
      'Bogie',
      'Bus',
      'Flap',
      'Fly-by-wire',
      'Horizontal stabilizer',
      'Stabilizer',
    ])
  })

  it('matches every word against names, aliases and definitions', () => {
    expect(searchGlossary(glossary, 'apu').map((t) => t.id)).toEqual(['apu'])
    expect(searchGlossary(glossary, 'about stab').map((t) => t.id)).toEqual([
      'horizontal-stabilizer',
      'stabilizer',
    ])
    expect(searchGlossary(glossary, 'truck bogie').map((t) => t.id)).toEqual([
      'bogie',
    ])
    expect(searchGlossary(glossary, 'nothing')).toEqual([])
  })
})

const bundlePath = resolve(
  import.meta.dirname,
  '../../../../data/dist/a330-200f.json',
)

describe.skipIf(!existsSync(bundlePath))('the A330-200F glossary', () => {
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8')) as AircraftBundle
  const real = termMatcher(bundle.glossary)
  const texts = [
    ...bundle.nodes.flatMap((n) => [n.description, n.function]),
    ...bundle.relationships.map((r) => r.description),
  ].filter((t): t is string => t !== null)
  const found = texts.flatMap((t) =>
    real.segments(t).filter((s) => s.termId !== undefined),
  )

  it('links terms in the descriptions, each to a term that exists', () => {
    const ids = new Set(bundle.glossary.map((t) => t.id))
    expect(found.length).toBeGreaterThan(20)
    for (const s of found) expect(ids.has(s.termId!)).toBe(true)
    // Words the descriptions are known to use.
    const linked = new Set(found.map((s) => s.termId))
    for (const id of ['bogie', 'nacelle', 'pylon', 'oleo-strut', 'fuselage']) {
      expect(linked).toContain(id)
    }
  })

  it('does not link pitch in "bogie pitch trimmer"', () => {
    const text = bundle.nodes
      .map((n) => n.description ?? '')
      .find((d) => d.includes('bogie pitch trimmer'))
    expect(text).toBeDefined()
    const pitch = real.segments(text!).find((s) => s.termId === 'pitch')
    expect(pitch).toBeUndefined()
  })

  it('links in each definition only other terms', () => {
    for (const term of bundle.glossary) {
      for (const s of real.segments(term.definition, term.id)) {
        expect(s.termId).not.toBe(term.id)
      }
    }
  })

  it('names every see-also target', () => {
    const ids = new Set(bundle.glossary.map((t) => t.id))
    for (const term of bundle.glossary) {
      for (const id of term.seeAlso) expect(ids.has(id)).toBe(true)
    }
  })
})
