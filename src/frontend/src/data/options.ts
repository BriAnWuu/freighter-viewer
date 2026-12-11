// User-selectable configurations (ADR 0002), e.g. the engine type.
//
// Rules (docs/data-model.md, Options):
// - A record without `when` applies to every configuration. One with `when`
//   applies only when every group it names is set to the given choice.
// - A node inherits its ancestors' conditions: its effective `when` is its own
//   merged with theirs. effectiveWhen mirrors effective_when in
//   scripts/data-processing/aircraft_research/validate.py.
// - A specification or relationship is shown when its own `when` matches and
//   its owning node, or both its endpoints, are visible.
import type { Aircraft, AircraftBundle, Node } from './schema.ts'

/** Option group ID -> choice ID, with one entry per group. */
export type OptionSelection = Record<string, string>

type When = Record<string, string>

/** Every option group set to its default choice. */
export function defaultSelection(aircraft: Aircraft): OptionSelection {
  return Object.fromEntries(aircraft.options.map((g) => [g.id, g.default]))
}

/**
 * The defaults, overridden by `requested` (e.g. from the query string) where
 * it names a real group and one of its choices. Anything else is ignored, so a
 * stale or mistyped link still shows a valid configuration.
 */
export function resolveSelection(
  aircraft: Aircraft,
  requested: Partial<Record<string, string>>,
): OptionSelection {
  const selection = defaultSelection(aircraft)
  for (const group of aircraft.options) {
    const choice = requested[group.id]
    if (choice !== undefined && group.choices.some((c) => c.id === choice)) {
      selection[group.id] = choice
    }
  }
  return selection
}

/**
 * Whether conditions hold for a selection. A group the selection does not
 * have never matches; the validator rejects unknown groups, so in valid data
 * this does not happen.
 */
export function matches(when: When, selection: OptionSelection): boolean {
  return Object.entries(when).every(
    ([group, choice]) => selection[group] === choice,
  )
}

export interface EffectiveWhen {
  /** The node's conditions merged with its ancestors'; the nearest wins. */
  when: When
  /** The first group on which an ancestor contradicts a nearer node, if any. */
  conflict: string | null
}

/**
 * A node's own conditions merged with its ancestors'. Stops at a missing
 * parent or a cycle, as the Python version does (the validator reports both).
 */
export function effectiveWhen(
  nodeId: string,
  nodesById: ReadonlyMap<string, Node>,
): EffectiveWhen {
  const when: When = {}
  let conflict: string | null = null
  const seen = new Set<string>()
  let current: string | null = nodeId
  while (current !== null && !seen.has(current)) {
    const node = nodesById.get(current)
    if (!node) break
    seen.add(current)
    for (const [group, choice] of Object.entries(node.when)) {
      if (!(group in when)) when[group] = choice
      else if (when[group] !== choice && conflict === null) conflict = group
    }
    current = node.parentId
  }
  return { when, conflict }
}

/**
 * Whether a node is shown under a selection. A node whose conditions
 * contradict an ancestor's is never shown; the validator rejects that.
 */
export function isNodeVisible(
  nodeId: string,
  nodesById: ReadonlyMap<string, Node>,
  selection: OptionSelection,
): boolean {
  const { when, conflict } = effectiveWhen(nodeId, nodesById)
  return conflict === null && matches(when, selection)
}

/**
 * The bundle as one configuration sees it: only the visible nodes, and only
 * the specifications and relationships that apply. Sources are kept whole.
 */
export function applyOptions(
  bundle: AircraftBundle,
  selection: OptionSelection,
): AircraftBundle {
  const nodesById = new Map(bundle.nodes.map((n) => [n.id, n]))
  const visible = new Set(
    bundle.nodes
      .filter((n) => isNodeVisible(n.id, nodesById, selection))
      .map((n) => n.id),
  )
  const specsFor = <T extends { specifications: Node['specifications'] }>(
    owner: T,
  ): T => ({
    ...owner,
    specifications: owner.specifications.filter((s) =>
      matches(s.when, selection),
    ),
  })

  return {
    ...bundle,
    aircraft: specsFor(bundle.aircraft),
    nodes: bundle.nodes.filter((n) => visible.has(n.id)).map(specsFor),
    relationships: bundle.relationships.filter(
      (r) =>
        matches(r.when, selection) && visible.has(r.from) && visible.has(r.to),
    ),
  }
}
