import { useEffect, useMemo, useRef, useState } from 'react'
import type { AircraftLookups } from '../data/lookups.ts'
import type { Node } from '../data/schema.ts'
import {
  normalize,
  queryTokens,
  searchNodes,
  type SearchResult,
} from '../data/search.ts'
import { useViewer } from '../state/store.ts'
import {
  drawableIds,
  drawnIds,
  lockedReason,
  type Visibility,
} from '../state/visibility.ts'
import { Highlighted } from './Highlighted.tsx'
import { SearchBox } from './SearchBox.tsx'
import { VisibilityIcon } from './VisibilityIcon.tsx'

/** While searching: the rows to show, and which of them matched. */
interface TreeFilter {
  query: string
  /** The matches and their ancestors. */
  kept: ReadonlySet<string>
  matched: ReadonlyMap<string, SearchResult>
}

/**
 * Why a row matched, when its name alone does not show it: the alias that
 * matched, or the field. Null for a name match.
 */
function matchNote(result: SearchResult, query: string): string | null {
  switch (result.field) {
    case 'name':
      return null
    case 'alias': {
      const tokens = queryTokens(query)
      const alias = result.node.aliases.find((a) =>
        tokens.every((t) => normalize(a).includes(t)),
      )
      return alias ? `also called ${alias}` : 'other name'
    }
    case 'id':
      return 'in ID'
    case 'description':
      return 'in description'
    case 'several':
      return 'across fields'
  }
}

/**
 * The component hierarchy of the current configuration (CLAUDE.md §6.3),
 * kept in step with the 3D view through the store: clicking a row selects
 * the node, hovering it lights the node up in 3D, and the selected node's
 * ancestors open by themselves. Each row with something to draw has a
 * show/hide button; rows that are not drawn are dimmed.
 *
 * While the search box has a query, the tree shows only the matching nodes
 * and the branches leading to them, all open, with the matched words marked.
 */
export function HierarchyTree() {
  const lookups = useViewer((s) => s.lookups)
  const selectedId = useViewer((s) => s.selectedId)
  const visibility = useViewer((s) => s.visibility)
  const drawable = useMemo(
    () => (lookups ? drawableIds(lookups) : new Set<string>()),
    [lookups],
  )
  const drawn = useMemo(
    () => (lookups ? drawnIds(lookups, visibility) : new Set<string>()),
    [lookups, visibility],
  )
  // The user's own open/close choices. A node they have not touched is open
  // when it is an ancestor of the selection, so the selection is always shown.
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  )
  const query = useViewer((s) => s.searchQuery)
  const filter = useMemo((): TreeFilter | null => {
    if (!lookups || queryTokens(query).length === 0) return null
    const results = searchNodes(lookups, query)
    const matched = new Map(results.map((r) => [r.node.id, r]))
    const kept = new Set(matched.keys())
    for (const id of matched.keys()) {
      for (const ancestor of lookups.ancestors(id)) kept.add(ancestor.id)
    }
    return { query, kept, matched }
  }, [lookups, query])
  if (!lookups) return null

  const onPath = new Set(
    selectedId ? lookups.ancestors(selectedId).map((n) => n.id) : [],
  )
  const isOpen = (id: string) => toggled.get(id) ?? onPath.has(id)
  const toggle = (id: string) =>
    setToggled((prev) => new Map(prev).set(id, !isOpen(id)))

  return (
    <nav className="hierarchy" aria-label="Component hierarchy">
      <h2>Components</h2>
      <SearchBox resultCount={filter ? filter.matched.size : null} />
      <Branch
        nodes={lookups.roots}
        lookups={lookups}
        visibility={visibility}
        drawable={drawable}
        drawn={drawn}
        filter={filter}
        isOpen={isOpen}
        toggle={toggle}
      />
    </nav>
  )
}

interface TreeProps {
  lookups: AircraftLookups
  visibility: Visibility
  /** Nodes with geometry in their subtree. */
  drawable: ReadonlySet<string>
  /** Nodes drawn now. */
  drawn: ReadonlySet<string>
  filter: TreeFilter | null
  isOpen(id: string): boolean
  toggle(id: string): void
}

function Branch({ nodes, ...rest }: TreeProps & { nodes: readonly Node[] }) {
  const shown = rest.filter
    ? nodes.filter((n) => rest.filter!.kept.has(n.id))
    : nodes
  return (
    <ul>
      {shown.map((node) => (
        <Row key={node.id} node={node} {...rest} />
      ))}
    </ul>
  )
}

function Row(props: TreeProps & { node: Node }) {
  const { node, ...tree } = props
  const { lookups, drawable, drawn, filter, isOpen, toggle } = tree
  const selected = useViewer((s) => s.selectedId === node.id)
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  const all = lookups.children(node.id)
  // While searching, only the kept children are listed, and always open.
  const children = filter ? all.filter((c) => filter.kept.has(c.id)) : all
  const open = children.length > 0 && (filter !== null || isOpen(node.id))
  const match = filter?.matched.get(node.id)
  const matched = match !== undefined
  const note = match && filter ? matchNote(match, filter.query) : null
  const rowClass = [
    'hierarchy-row',
    drawable.has(node.id) && !drawn.has(node.id) && 'hierarchy-row--undrawn',
    filter && !matched && 'hierarchy-row--context',
  ]
    .filter(Boolean)
    .join(' ')
  const ref = useRef<HTMLButtonElement>(null)

  // Bring a selection made in the 3D view or from a link into sight.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])

  return (
    <li>
      <div className={rowClass}>
        {children.length > 0 && filter === null ? (
          <button
            type="button"
            className="hierarchy-toggle"
            aria-expanded={open}
            aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`}
            onClick={() => toggle(node.id)}
          >
            {open ? '▾' : '▸'}
          </button>
        ) : (
          <span className="hierarchy-toggle" aria-hidden="true" />
        )}
        <button
          ref={ref}
          type="button"
          className="hierarchy-node"
          title={node.name}
          aria-current={selected ? 'true' : undefined}
          onClick={() => select(node.id)}
          onPointerEnter={() => hover(node.id)}
          onPointerLeave={() => hover(null)}
          onFocus={() => hover(node.id)}
          onBlur={() => hover(null)}
        >
          <span className="hierarchy-name">
            {matched ? (
              <Highlighted text={node.name} query={filter!.query} />
            ) : (
              node.name
            )}
            {note && <span className="hierarchy-note"> · {note}</span>}
          </span>
          <span className="hierarchy-ata">ATA {node.ata}</span>
        </button>
        {drawable.has(node.id) ? (
          <VisibilityButton {...props} />
        ) : (
          <span className="hierarchy-visibility" aria-hidden="true" />
        )}
      </div>
      {open && <Branch {...tree} nodes={children} />}
    </li>
  )
}

/**
 * Hides or shows one row's node. Turned off, with the reason as its tooltip,
 * when the row is outside the isolated node or under a hidden one.
 */
function VisibilityButton({
  node,
  lookups,
  visibility,
}: TreeProps & { node: Node }) {
  const setHidden = useViewer((s) => s.setHidden)
  const hidden = visibility.hiddenIds.has(node.id)
  const locked = lockedReason(lookups, visibility, node.id)
  return (
    <button
      type="button"
      className="hierarchy-visibility"
      aria-label={`Hide ${node.name}`}
      aria-pressed={hidden}
      title={locked ?? (hidden ? 'Show' : 'Hide')}
      disabled={locked !== null}
      onClick={() => setHidden(node.id, !hidden)}
    >
      <VisibilityIcon hidden={hidden || locked !== null} />
    </button>
  )
}
