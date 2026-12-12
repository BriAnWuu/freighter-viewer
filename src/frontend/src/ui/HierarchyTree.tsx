import { useEffect, useRef, useState } from 'react'
import type { AircraftLookups } from '../data/lookups.ts'
import type { Node } from '../data/schema.ts'
import { useViewer } from '../state/store.ts'

/**
 * The component hierarchy of the current configuration (CLAUDE.md §6.3),
 * kept in step with the 3D view through the store: clicking a row selects
 * the node, hovering it lights the node up in 3D, and the selected node's
 * ancestors open by themselves.
 */
export function HierarchyTree() {
  const lookups = useViewer((s) => s.lookups)
  const selectedId = useViewer((s) => s.selectedId)
  // The user's own open/close choices. A node they have not touched is open
  // when it is an ancestor of the selection, so the selection is always shown.
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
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
      <Branch
        nodes={lookups.roots}
        lookups={lookups}
        isOpen={isOpen}
        toggle={toggle}
      />
    </nav>
  )
}

interface TreeProps {
  lookups: AircraftLookups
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

function Row({ node, lookups, isOpen, toggle }: TreeProps & { node: Node }) {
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
      <div className="hierarchy-row">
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
      </div>
      {open && (
        <Branch
          nodes={children}
          lookups={lookups}
          isOpen={isOpen}
          toggle={toggle}
        />
      )}
    </li>
  )
}
