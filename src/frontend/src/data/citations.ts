// Who cites what (Phase 2, steps 5 and 6): for each source, every record in
// this configuration that cites it, glossary terms included, with the
// locator and note. The Sources tab lists them under each source.
import type { AircraftLookups } from './lookups.ts'
import { RELATION_WORDS } from './relationships.ts'
import type { Citation } from './schema.ts'

export type CitingKind =
  | 'aircraft'
  | 'option'
  | 'specification'
  | 'node'
  | 'relationship'
  | 'areas'
  | 'term'

export interface CitedBy {
  kind: CitingKind
  /** What cites it: "Overall length", "Engine pylon, left attached to Wings". */
  label: string
  /**
   * The node it belongs to (a node, its specification, the `from` end of a
   * relationship), or null for the aircraft and the shared area zones.
   */
  nodeId: string | null
  /** The glossary term, for kind `term`. */
  termId?: string
  citation: Citation
}

/**
 * Every citation in the configuration, by source ID, in bundle order:
 * aircraft, its options and specifications, then each node with its
 * specifications, then relationships, the area zones and the glossary.
 * Specifications and relationships the options leave out are not included.
 */
export function citationIndex(
  lookups: AircraftLookups,
): Map<string, CitedBy[]> {
  const index = new Map<string, CitedBy[]>()
  const add = (
    kind: CitingKind,
    label: string,
    nodeId: string | null,
    citations: readonly Citation[],
    termId?: string,
  ) => {
    for (const citation of citations) {
      const list = index.get(citation.source)
      const entry: CitedBy = { kind, label, nodeId, citation }
      if (termId !== undefined) entry.termId = termId
      if (list) list.push(entry)
      else index.set(citation.source, [entry])
    }
  }

  const { aircraft, nodes, relationships, areaScheme, glossary } =
    lookups.bundle
  add('aircraft', aircraft.name, null, aircraft.citations)
  for (const option of aircraft.options) {
    add('option', `${option.label} option`, null, option.citations)
  }
  for (const spec of aircraft.specifications) {
    add('specification', spec.label, null, spec.citations)
  }
  for (const node of nodes) {
    add('node', node.name, node.id, node.citations)
    for (const spec of node.specifications) {
      add('specification', spec.label, node.id, spec.citations)
    }
  }
  for (const r of relationships) {
    const from = lookups.node(r.from)?.name ?? r.from
    const to = lookups.node(r.to)?.name ?? r.to
    const verb = RELATION_WORDS[r.type].outgoing.toLowerCase()
    add('relationship', `${from} ${verb} ${to}`, r.from, r.citations)
  }
  if (areaScheme) {
    add('areas', 'Area zones', null, areaScheme.citations)
  }
  for (const term of glossary) {
    add('term', term.term, null, term.citations, term.id)
  }
  return index
}

export interface CitedByGroup {
  /** The node, or null for the aircraft-level records. */
  nodeId: string | null
  items: CitedBy[]
}

/**
 * One source's citations grouped by node, aircraft-level ones first.
 * Glossary terms are left out: the Sources tab lists them on their own.
 */
export function groupByNode(items: readonly CitedBy[]): CitedByGroup[] {
  const groups = new Map<string | null, CitedBy[]>()
  groups.set(null, [])
  for (const item of items) {
    if (item.kind === 'term') continue
    const list = groups.get(item.nodeId)
    if (list) list.push(item)
    else groups.set(item.nodeId, [item])
  }
  return [...groups]
    .filter(([, list]) => list.length > 0)
    .map(([nodeId, list]) => ({ nodeId, items: list }))
}
