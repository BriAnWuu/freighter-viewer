// What the user has chosen to draw (Phase 2, step 1): nodes they hid, and
// at most one isolated node. Plain functions over the lookups, so the tree,
// the info panel and the 3D scene agree on what is drawn.
//
// - Hiding a node hides its whole subtree.
// - Isolating a node draws only its subtree; nodes hidden inside it stay
//   hidden.
// - Nodes the option selection leaves out are not in the lookups at all, so
//   they are never drawn, whatever the user chose.
import type { AircraftLookups } from '../data/lookups.ts'

export interface Visibility {
  /** Nodes the user hid; each hides its subtree. */
  hiddenIds: ReadonlySet<string>
  /** The node whose subtree alone is drawn, or null for the whole aircraft. */
  isolatedId: string | null
}

export const NOTHING_HIDDEN: Visibility = Object.freeze({
  hiddenIds: Object.freeze(new Set<string>()) as ReadonlySet<string>,
  isolatedId: null,
})

/** The IDs of every node that is drawn under these choices. */
export function drawnIds(
  lookups: AircraftLookups,
  { hiddenIds, isolatedId }: Visibility,
): Set<string> {
  const out = new Set<string>()
  const start =
    isolatedId === null
      ? lookups.roots
      : [lookups.node(isolatedId)].filter((n) => n !== undefined)
  const visit = (id: string) => {
    // `out` guards against a parent cycle, which the validator rejects.
    if (hiddenIds.has(id) || out.has(id)) return
    out.add(id)
    for (const child of lookups.children(id)) visit(child.id)
  }
  for (const node of start) visit(node.id)
  return out
}

/**
 * Why a node can't be shown or hidden on its own, or null if it can: it sits
 * outside the isolated node, or an ancestor is hidden (then the ancestor's
 * ID is given, so the UI can name it).
 */
export function lockedBy(
  lookups: AircraftLookups,
  { hiddenIds, isolatedId }: Visibility,
  id: string,
):
  | { reason: 'outside-isolation' }
  | { reason: 'hidden-ancestor'; id: string }
  | null {
  const ancestors = lookups.ancestors(id)
  if (
    isolatedId !== null &&
    id !== isolatedId &&
    !ancestors.some((a) => a.id === isolatedId)
  ) {
    return { reason: 'outside-isolation' }
  }
  for (const ancestor of ancestors) {
    if (hiddenIds.has(ancestor.id)) {
      return { reason: 'hidden-ancestor', id: ancestor.id }
    }
    if (ancestor.id === isolatedId) break
  }
  return null
}

/** lockedBy, as a sentence for a tooltip; null if the node is not locked. */
export function lockedReason(
  lookups: AircraftLookups,
  visibility: Visibility,
  id: string,
): string | null {
  const locked = lockedBy(lookups, visibility, id)
  if (locked === null) return null
  if (locked.reason === 'outside-isolation') return 'Outside the isolated part'
  return `Hidden with ${lookups.node(locked.id)?.name ?? locked.id}`
}

/** True if the user has hidden anything or isolated a node. */
export function hidesAnything({ hiddenIds, isolatedId }: Visibility): boolean {
  return hiddenIds.size > 0 || isolatedId !== null
}

/**
 * Nodes whose subtree has something to draw (`geometry: 'mesh'`). Only these
 * get a show/hide control: hiding a node with no geometry would change
 * nothing on screen.
 */
export function drawableIds(lookups: AircraftLookups): Set<string> {
  const out = new Set<string>()
  for (const node of lookups.bundle.nodes) {
    if (node.geometry !== 'mesh') continue
    out.add(node.id)
    for (const ancestor of lookups.ancestors(node.id)) out.add(ancestor.id)
  }
  return out
}
