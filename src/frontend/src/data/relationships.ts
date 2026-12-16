// Reading relationships from either end (Phase 2, step 4). The data stores
// each one once, as "<from> <type> <to>" (e.g. hydraulic power `actuates`
// landing gear); the info panel shows it on both nodes, so each type has a
// wording for each direction.
import type { AircraftLookups } from './lookups.ts'
import type { Node, Relationship, RelationshipType } from './schema.ts'

/** How a node relates to the other end: from the `from` side, and from the `to` side. */
export const RELATION_WORDS: Record<
  RelationshipType,
  { outgoing: string; incoming: string }
> = {
  'attaches-to': { outgoing: 'Attached to', incoming: 'Carries' },
  houses: { outgoing: 'Houses', incoming: 'Housed in' },
  powers: { outgoing: 'Powers', incoming: 'Powered by' },
  feeds: { outgoing: 'Feeds', incoming: 'Fed by' },
  drives: { outgoing: 'Drives', incoming: 'Driven by' },
  actuates: { outgoing: 'Actuates', incoming: 'Actuated by' },
  controls: { outgoing: 'Controls', incoming: 'Controlled by' },
  monitors: { outgoing: 'Monitors', incoming: 'Monitored by' },
  protects: { outgoing: 'Protects', incoming: 'Protected by' },
  // A door connects to a compartment and the compartment to the door.
  'connects-to': { outgoing: 'Connects to', incoming: 'Connects to' },
}

export interface Related {
  relationship: Relationship
  /** The node at the other end. */
  other: Node
  /** True when this node is the relationship's `from`. */
  outgoing: boolean
}

export interface RelatedGroup {
  /** "Actuated by", "Carries", ... */
  verb: string
  items: Related[]
}

/**
 * Every relationship of one node in this configuration, in both directions,
 * grouped by how it reads from this node: outgoing groups first, then
 * incoming, each in bundle order. Only direct relationships: a link to the
 * landing-gear system is not repeated on each gear leg (see
 * `inheritedGroups`).
 */
export function relatedGroups(
  lookups: AircraftLookups,
  id: string,
): RelatedGroup[] {
  const outgoing: Related[] = []
  const incoming: Related[] = []
  for (const relationship of lookups.bundle.relationships) {
    const isFrom = relationship.from === id
    if (!isFrom && relationship.to !== id) continue
    const other = lookups.node(isFrom ? relationship.to : relationship.from)
    // applyOptions drops relationships to nodes left out; guard anyway.
    if (!other) continue
    ;(isFrom ? outgoing : incoming).push({
      relationship,
      other,
      outgoing: isFrom,
    })
  }
  const groups = new Map<string, Related[]>()
  for (const item of [...outgoing, ...incoming]) {
    const words = RELATION_WORDS[item.relationship.type]
    const verb = item.outgoing ? words.outgoing : words.incoming
    const items = groups.get(verb)
    if (items) items.push(item)
    else groups.set(verb, [item])
  }
  return [...groups].map(([verb, items]) => ({ verb, items }))
}

export interface Inherited {
  ancestor: Node
  groups: RelatedGroup[]
  count: number
}

/**
 * The relationships of a node's ancestors, nearest first, skipping those
 * with none and any that lead back to the node itself. They often hold for
 * the node too (the pylon carries "Engine, left", so it carries the engine
 * variant drawn under it), but not always, so the panel shows them apart,
 * under the ancestor's name.
 */
export function inheritedGroups(
  lookups: AircraftLookups,
  id: string,
): Inherited[] {
  const out: Inherited[] = []
  for (const ancestor of lookups.ancestors(id)) {
    const groups = relatedGroups(lookups, ancestor.id)
      .map((g) => ({ ...g, items: g.items.filter((i) => i.other.id !== id) }))
      .filter((g) => g.items.length > 0)
    const count = groups.reduce((n, g) => n + g.items.length, 0)
    if (count > 0) out.push({ ancestor, groups, count })
  }
  return out
}
