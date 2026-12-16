// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import {
  NO_FILTER,
  areasIn,
  chapterOf,
  chaptersIn,
  filterView,
  isFiltering,
  matchesFilter,
  toggled,
  type Filter,
} from './filter.ts'

//   gear (32)
//   ├── nose-gear (32-20)      area 700
//   └── wheel-well (53)        areas 100, 700
//   flight-controls (27)
//   └── rudder (27)            area 300
//   powerplant (71)
//   └── engine (72)            area 400
const lookups = buildLookups({
  ...makeBundle(),
  nodes: [
    makeNode('p.gear', null, { ata: '32' }),
    makeNode('p.nose-gear', 'p.gear', { ata: '32-20', areas: ['700'] }),
    makeNode('p.wheel-well', 'p.gear', { ata: '53', areas: ['100', '700'] }),
    makeNode('p.flight-controls', null, { ata: '27' }),
    makeNode('p.rudder', 'p.flight-controls', { ata: '27', areas: ['300'] }),
    makeNode('p.powerplant', null, { ata: '71' }),
    makeNode('p.engine', 'p.powerplant', { ata: '72', areas: ['400'] }),
  ],
})

const ata = (...chapters: string[]): Filter => ({
  ...NO_FILTER,
  ata: new Set(chapters),
})
const areas = (...zones: string[]): Filter => ({
  ...NO_FILTER,
  areas: new Set(zones),
})
const sorted = (ids: ReadonlySet<string>) => [...ids].sort()

describe('filter', () => {
  it('reads the chapter from a section or subject reference', () => {
    expect(chapterOf('32')).toBe('32')
    expect(chapterOf('32-20')).toBe('32')
    expect(chapterOf('32-11-00')).toBe('32')
  })

  it('lists the chapters in use, in order, once each', () => {
    expect(chaptersIn(lookups)).toEqual(['27', '32', '53', '71', '72'])
  })

  it('matches everything when nothing is chosen', () => {
    expect(isFiltering(NO_FILTER)).toBe(false)
    expect(lookups.bundle.nodes.every((n) => matchesFilter(n, NO_FILTER))).toBe(
      true,
    )
  })

  it('matches a node on its own chapter, not its parent’s', () => {
    const view = filterView(lookups, ata('32'))
    expect(sorted(view.matches)).toEqual(['p.gear', 'p.nose-gear'])
    // The engine is ATA 72, under the ATA 71 power plant.
    expect(sorted(filterView(lookups, ata('71')).matches)).toEqual([
      'p.powerplant',
    ])
  })

  it('shows the branches leading to a match', () => {
    const view = filterView(lookups, ata('53'))
    expect(sorted(view.matches)).toEqual(['p.wheel-well'])
    expect(sorted(view.shown)).toEqual(['p.gear', 'p.wheel-well'])
  })

  it('adds up the chosen chapters', () => {
    const view = filterView(lookups, ata('27', '72'))
    expect(sorted(view.matches)).toEqual([
      'p.engine',
      'p.flight-controls',
      'p.rudder',
    ])
    expect(view.shown.has('p.powerplant')).toBe(true)
  })

  it('lists the areas in use, in order, once each', () => {
    expect(areasIn(lookups)).toEqual(['100', '300', '400', '700'])
  })

  it('matches a node lying in any chosen area; nodes with no areas match none', () => {
    expect(sorted(filterView(lookups, areas('700')).matches)).toEqual([
      'p.nose-gear',
      'p.wheel-well',
    ])
    expect(sorted(filterView(lookups, areas('100', '300')).matches)).toEqual([
      'p.rudder',
      'p.wheel-well',
    ])
  })

  it('narrows across dimensions', () => {
    const both = { ata: new Set(['32']), areas: new Set(['700']) }
    expect(isFiltering(both)).toBe(true)
    expect(sorted(filterView(lookups, both).matches)).toEqual(['p.nose-gear'])
  })

  it('toggles a value without changing the filter it was given', () => {
    const once = toggled(NO_FILTER, 'ata', '32')
    expect([...once.ata]).toEqual(['32'])
    expect(NO_FILTER.ata.size).toBe(0)
    expect(toggled(once, 'ata', '32').ata.size).toBe(0)
  })
})
