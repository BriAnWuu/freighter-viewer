// The filter (Phase 2, step 3): narrow the tree, the search results and the
// 3D emphasis to the nodes of some ATA chapters. Plain functions over the
// lookups, so every view agrees on what matches.
//
// - Within one dimension the chosen values add up (ATA 27 or ATA 32).
// - A node matches on its own chapter, an attribute (CLAUDE.md §6.3), not
//   on its parent's: ATA 71 (power plant) does not bring in the engines,
//   which are ATA 72.
// - An empty filter matches everything.
import type { AircraftLookups } from '../data/lookups.ts'
import type { Node } from '../data/schema.ts'

export interface Filter {
  /** ATA chapter numbers ("32"); a node matches if its chapter is one of them. */
  ata: ReadonlySet<string>
}

export type FilterDimension = keyof Filter

export const NO_FILTER: Filter = Object.freeze({
  ata: Object.freeze(new Set<string>()) as ReadonlySet<string>,
})

/** `32-11-00` -> `32`. */
export function chapterOf(ata: string): string {
  return ata.split('-', 1)[0]
}

export function isFiltering(filter: Filter): boolean {
  return filter.ata.size > 0
}

export function matchesFilter(node: Node, filter: Filter): boolean {
  return filter.ata.size === 0 || filter.ata.has(chapterOf(node.ata))
}

/** The chapters the configuration's nodes use, in numeric order. */
export function chaptersIn(lookups: AircraftLookups): string[] {
  return [...new Set(lookups.bundle.nodes.map((n) => chapterOf(n.ata)))].sort()
}

export interface FilterView {
  /** Nodes that match. */
  matches: ReadonlySet<string>
  /** Matches and their ancestors: what the tree shows. */
  shown: ReadonlySet<string>
}

/** What matches the filter, and the branches that lead to it. */
export function filterView(
  lookups: AircraftLookups,
  filter: Filter,
): FilterView {
  const matches = new Set<string>()
  const shown = new Set<string>()
  for (const node of lookups.bundle.nodes) {
    if (!matchesFilter(node, filter)) continue
    matches.add(node.id)
    shown.add(node.id)
    for (const ancestor of lookups.ancestors(node.id)) shown.add(ancestor.id)
  }
  return { matches, shown }
}

/** The filter with `value` added to or removed from one dimension. */
export function toggled(
  filter: Filter,
  dimension: FilterDimension,
  value: string,
): Filter {
  const values = new Set(filter[dimension])
  if (values.has(value)) values.delete(value)
  else values.add(value)
  return { ...filter, [dimension]: values }
}
