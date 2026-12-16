// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { buildLookups } from '../data/lookups.ts'
import { makeBundle, makeNode } from '../data/test-fixtures.ts'
import {
  NO_FILTER,
  chapterOf,
  chaptersIn,
  filterView,
  isFiltering,
  matchesFilter,
  toggled,
  type Filter,
} from './filter.ts'

//   gear (32)
//   ├── nose-gear (32-20)
//   └── wheel-well (53)
//   flight-controls (27)
//   └── rudder (27)
//   powerplant (71)
//   └── engine (72)
const lookups = buildLookups({
  ...makeBundle(),
  nodes: [
    makeNode('p.gear', null, { ata: '32' }),
    makeNode('p.nose-gear', 'p.gear', { ata: '32-20' }),
    makeNode('p.wheel-well', 'p.gear', { ata: '53' }),
    makeNode('p.flight-controls', null, { ata: '27' }),
    makeNode('p.rudder', 'p.flight-controls', { ata: '27' }),
    makeNode('p.powerplant', null, { ata: '71' }),
    makeNode('p.engine', 'p.powerplant', { ata: '72' }),
  ],
})

const ata = (...chapters: string[]): Filter => ({ ata: new Set(chapters) })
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

  it('toggles a value without changing the filter it was given', () => {
    const once = toggled(NO_FILTER, 'ata', '32')
    expect([...once.ata]).toEqual(['32'])
    expect(NO_FILTER.ata.size).toBe(0)
    expect(toggled(once, 'ata', '32').ata.size).toBe(0)
  })
})
