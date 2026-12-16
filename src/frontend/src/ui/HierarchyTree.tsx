import { useEffect, useMemo, useRef, useState } from 'react'
import type { AircraftLookups } from '../data/lookups.ts'
import type { Node } from '../data/schema.ts'
import { queryTokens, searchNodes } from '../data/search.ts'
import { useViewer } from '../state/store.ts'
import {
  drawableIds,
  drawnIds,
  lockedReason,
  type Visibility,
} from '../state/visibility.ts'
import { SearchBox } from './SearchBox.tsx'
import { SearchResults } from './SearchResults.tsx'
import { VisibilityIcon } from './VisibilityIcon.tsx'

/**
 * The component hierarchy of the current configuration (CLAUDE.md §6.3),
 * kept in step with the 3D view through the store: clicking a row selects
 * the node, hovering it lights the node up in 3D, and the selected node's
 * ancestors open by themselves. Each row with something to draw has a
 * show/hide button; rows that are not drawn are dimmed.
 *
 * While the search box has a query, a ranked list of results takes the
 * tree's place. Choosing a result selects it; clearing the search brings the
 * tree back, opened at the selection.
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
  // The result the arrow keys are on, for the query it was chosen under: a
  // new query starts again with none active.
  const [active, setActiveFor] = useState({ query: '', index: -1 })
  const activeIndex = active.query === query ? active.index : -1
  const setActive = (index: number) => setActiveFor({ query, index })
  const results = useMemo(
    () =>
      lookups && queryTokens(query).length > 0
        ? searchNodes(lookups, query)
        : null,
    [lookups, query],
  )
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
      <SearchBox results={results} active={activeIndex} setActive={setActive} />
      {results ? (
        <SearchResults
          results={results}
          lookups={lookups}
          query={query}
          active={activeIndex}
        />
      ) : (
        <Branch
          nodes={lookups.roots}
          lookups={lookups}
          visibility={visibility}
          drawable={drawable}
          drawn={drawn}
          isOpen={isOpen}
          toggle={toggle}
        />
      )}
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
  isOpen(id: string): boolean
  toggle(id: string): void
}

function Branch({ nodes, ...rest }: TreeProps & { nodes: readonly Node[] }) {
  return (
    <ul>
      {nodes.map((node) => (
        <Row key={node.id} node={node} {...rest} />
      ))}
    </ul>
  )
}

function Row(props: TreeProps & { node: Node }) {
  const { node, ...tree } = props
  const { lookups, drawable, drawn, isOpen, toggle } = tree
  const selected = useViewer((s) => s.selectedId === node.id)
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  const children = lookups.children(node.id)
  const open = children.length > 0 && isOpen(node.id)
  const ref = useRef<HTMLButtonElement>(null)

  // Bring a selection made in the 3D view or from a link into sight.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected])

  return (
    <li>
      <div
        className={
          drawable.has(node.id) && !drawn.has(node.id)
            ? 'hierarchy-row hierarchy-row--undrawn'
            : 'hierarchy-row'
        }
      >
        {children.length > 0 ? (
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
          <span className="hierarchy-name">{node.name}</span>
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
