// The filter (Phase 2, step 3): narrow the tree, the search results and the
// 3D emphasis to the nodes of some ATA chapters and areas (generic major
// zones). Plain functions over the lookups, so every view agrees on what
// matches.
//
// - Within one dimension the chosen values add up (ATA 27 or ATA 32); across
//   dimensions they narrow (ATA 27 and the left wing).
// - A node matches on its own attributes (CLAUDE.md §6.3), not on its
//   parent's: ATA 71 (power plant) does not bring in the engines, which are
//   ATA 72. Nodes with no areas (most systems) match no area.
// - A dimension with nothing chosen matches everything.
import type { AircraftLookups } from '../data/lookups.ts'
import type { Node } from '../data/schema.ts'

export interface Filter {
  /** ATA chapter numbers ("32"); a node matches if its chapter is one of them. */
  ata: ReadonlySet<string>
  /** Major zones ("500"); a node matches if it lies in one of them. */
  areas: ReadonlySet<string>
}

export type FilterDimension = keyof Filter

const EMPTY = Object.freeze(new Set<string>()) as ReadonlySet<string>

export const NO_FILTER: Filter = Object.freeze({ ata: EMPTY, areas: EMPTY })

/** `32-11-00` -> `32`. */
export function chapterOf(ata: string): string {
  return ata.split('-', 1)[0]
}

export function isFiltering(filter: Filter): boolean {
  return filter.ata.size > 0 || filter.areas.size > 0
}

export function matchesFilter(node: Node, filter: Filter): boolean {
  return (
    (filter.ata.size === 0 || filter.ata.has(chapterOf(node.ata))) &&
    (filter.areas.size === 0 || node.areas.some((a) => filter.areas.has(a)))
  )
}

/** The chapters the configuration's nodes use, in numeric order. */
export function chaptersIn(lookups: AircraftLookups): string[] {
  return [...new Set(lookups.bundle.nodes.map((n) => chapterOf(n.ata)))].sort()
}

/** The areas the configuration's nodes lie in, in numeric order. */
export function areasIn(lookups: AircraftLookups): string[] {
  return [...new Set(lookups.bundle.nodes.flatMap((n) => n.areas))].sort()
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
