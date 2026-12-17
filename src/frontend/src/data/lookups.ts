// Indexes over one configured bundle (the output of applyOptions), built once
// so the tree, the info panel and the 3D picking can look things up in
// constant time. Rebuild when the bundle or the option selection changes.
import { termMatcher, type TermMatcher } from './glossary.ts'
import type { AircraftBundle, GlossaryTerm, Node, Source } from './schema.ts'

export interface AircraftLookups {
  readonly bundle: AircraftBundle
  /** The node with this ID, if it is in this configuration. */
  node(id: string): Node | undefined
  /** Top-level nodes (systems), in bundle order. */
  readonly roots: readonly Node[]
  /** A node's direct children, in bundle order. */
  children(id: string): readonly Node[]
  /** A node's ancestors, nearest first: parent, grandparent, ... root. */
  ancestors(id: string): readonly Node[]
  /** The node and all its descendants, depth-first in bundle order; empty if unknown. */
  subtree(id: string): readonly Node[]
  /** The source-register entry with this ID. */
  source(id: string): Source | undefined
  /** The glossary term with this ID. */
  term(id: string): GlossaryTerm | undefined
  /** Finds glossary terms in running text. */
  readonly terms: TermMatcher
}

const none: readonly Node[] = Object.freeze([])

export function buildLookups(bundle: AircraftBundle): AircraftLookups {
  const nodesById = new Map(bundle.nodes.map((n) => [n.id, n]))
  const sourcesById = new Map(bundle.sources.map((s) => [s.id, s]))
  const termsById = new Map(bundle.glossary.map((t) => [t.id, t]))

  // A node whose parent is missing becomes a root, so it stays reachable in
  // the tree. The validator rejects missing parents, so valid data has none.
  const roots: Node[] = []
  const childrenById = new Map<string, Node[]>()
  for (const node of bundle.nodes) {
    const parentId = node.parentId
    if (parentId === null || !nodesById.has(parentId)) {
      roots.push(node)
      continue
    }
    const siblings = childrenById.get(parentId)
    if (siblings) siblings.push(node)
    else childrenById.set(parentId, [node])
  }

  return {
    bundle,
    node: (id) => nodesById.get(id),
    term: (id) => termsById.get(id),
    terms: termMatcher(bundle.glossary),
    roots,
    children: (id) => childrenById.get(id) ?? none,
    ancestors(id) {
      const out: Node[] = []
      const seen = new Set([id])
      let parentId = nodesById.get(id)?.parentId ?? null
      // `seen` guards against a parent cycle, which the validator rejects.
      while (parentId !== null && !seen.has(parentId)) {
        const parent = nodesById.get(parentId)
        if (!parent) break
        out.push(parent)
        seen.add(parentId)
        parentId = parent.parentId
      }
      return out
    },
    subtree(id) {
      const root = nodesById.get(id)
      if (!root) return none
      const out: Node[] = []
      const seen = new Set<string>()
      const visit = (node: Node) => {
        // `seen` guards against a parent cycle, which the validator rejects.
        if (seen.has(node.id)) return
        seen.add(node.id)
        out.push(node)
        for (const child of childrenById.get(node.id) ?? none) visit(child)
      }
      visit(root)
      return out
    },
    source: (id) => sourcesById.get(id),
  }
}
