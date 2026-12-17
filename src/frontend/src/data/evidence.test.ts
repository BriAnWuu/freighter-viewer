// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { CONFIDENCE_LEVELS, confidenceCounts } from './evidence.ts'
import { buildLookups } from './lookups.ts'
import { applyOptions } from './options.ts'
import { makeBundle, makeNode } from './test-fixtures.ts'

describe('confidenceCounts', () => {
  it('counts every evidence-bearing record by level', () => {
    const bundle = makeBundle()
    bundle.nodes.push(
      makeNode('test-plane.planned', 'test-plane.landing-gear', {
        confidence: null,
        citations: [],
        status: 'planned',
      }),
    )
    const counts = confidenceCounts(
      buildLookups(applyOptions(bundle, { engine: 'alpha' })),
    )
    // Aircraft and three nodes (manufacturer), the engine option
    // (regulatory), the relationship and the area zones (general
    // engineering), and the planned node.
    expect(Object.fromEntries(counts)).toEqual({
      manufacturer: 4,
      regulatory: 1,
      'general-engineering': 2,
      null: 1,
    })
  })

  it('lists the levels strongest first, ending with not sourced', () => {
    expect(CONFIDENCE_LEVELS.at(0)).toBe('manufacturer')
    expect(CONFIDENCE_LEVELS.at(-1)).toBeNull()
    expect(CONFIDENCE_LEVELS).toHaveLength(6)
  })
})
