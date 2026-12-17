// Counting evidence by confidence level (Phase 2, step 5), for the
// explanation of the levels in the Sources tab.
import type { AircraftLookups } from './lookups.ts'
import type { Confidence } from './schema.ts'

/** Every level, strongest first; null is a planned record with no evidence. */
export const CONFIDENCE_LEVELS: readonly (Confidence | null)[] = [
  'manufacturer',
  'regulatory',
  'educational',
  'general-engineering',
  'estimated',
  null,
]

/**
 * How many records in this configuration carry each confidence level: the
 * aircraft, its options and specifications, nodes and their specifications,
 * relationships, and the shared area zones.
 */
export function confidenceCounts(
  lookups: AircraftLookups,
): Map<Confidence | null, number> {
  const counts = new Map<Confidence | null, number>()
  const add = (record: { confidence: Confidence | null }) =>
    counts.set(record.confidence, (counts.get(record.confidence) ?? 0) + 1)
  const { aircraft, nodes, relationships, areaScheme } = lookups.bundle
  add(aircraft)
  aircraft.options.forEach(add)
  aircraft.specifications.forEach(add)
  for (const node of nodes) {
    add(node)
    node.specifications.forEach(add)
  }
  relationships.forEach(add)
  if (areaScheme) add(areaScheme)
  return counts
}
