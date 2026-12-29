// The exploded view's state (Phase 3 step 3): what is exploded and how far.
// The 3D scene moves the objects (model/explode.ts).
import type { AircraftLookups } from '../data/lookups.ts'

export interface Explode {
  /** The node whose subtree is exploded, or null for the whole aircraft. */
  scopeId: string | null
  /** How far apart, from 0 (together) to 1 (fully exploded). */
  factor: number
}

/**
 * What Explode moves with `selectedId` selected: the selection, or its
 * nearest ancestor, whose subtree has at least two drawn nodes with meshes,
 * so there is something to part (a selected wheel explodes its gear leg).
 * Null, the whole aircraft, when nothing is selected or no such node exists.
 */
export function explodeScope(
  lookups: AircraftLookups,
  drawn: ReadonlySet<string>,
  selectedId: string | null,
): string | null {
  if (selectedId === null || !lookups.node(selectedId)) return null
  const candidates = [
    lookups.node(selectedId)!,
    ...lookups.ancestors(selectedId),
  ]
  for (const node of candidates) {
    const parts = lookups
      .subtree(node.id)
      .filter((n) => n.geometry === 'mesh' && drawn.has(n.id))
    if (parts.length >= 2) return node.id
  }
  return null
}

/** The name Explode is labelled with: the scope's, or the whole aircraft. */
export function explodeScopeName(
  lookups: AircraftLookups,
  scopeId: string | null,
): string {
  return scopeId === null
    ? 'the whole aircraft'
    : (lookups.node(scopeId)?.name ?? scopeId)
}
