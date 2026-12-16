import type { AircraftLookups } from '../data/lookups.ts'
import { matchNote, type SearchResult } from '../data/search.ts'
import { useViewer } from '../state/store.ts'
import { Highlighted } from './Highlighted.tsx'

/**
 * The search results, best first, in the tree's place. Each shows the node's
 * name with the matched words marked, its kind, ATA chapter and parent, and
 * why it matched when the name does not show it. Choosing one selects it
 * (info panel, 3D highlight); hovering lights it up in 3D, as tree rows do.
 * The list stays, so results can be looked at one after another.
 */
export function SearchResults({
  results,
  lookups,
  query,
}: {
  results: readonly SearchResult[]
  lookups: AircraftLookups
  query: string
}) {
  const selectedId = useViewer((s) => s.selectedId)
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  if (results.length === 0) return null

  return (
    <ul className="search-results" aria-label="Search results">
      {results.map((result) => {
        const { node } = result
        const parent =
          node.parentId === null ? undefined : lookups.node(node.parentId)
        const note = matchNote(result, query)
        const details = [node.kind, parent && `in ${parent.name}`, note].filter(
          Boolean,
        )
        return (
          <li key={node.id}>
            <button
              type="button"
              className="search-result"
              aria-current={selectedId === node.id ? 'true' : undefined}
              onClick={() => select(node.id)}
              onPointerEnter={() => hover(node.id)}
              onPointerLeave={() => hover(null)}
              onFocus={() => hover(node.id)}
              onBlur={() => hover(null)}
            >
              <span className="search-result-head">
                <span className="search-result-name">
                  <Highlighted text={node.name} query={query} />
                </span>
                <span className="hierarchy-ata">ATA {node.ata}</span>
              </span>
              <span className="search-result-details">
                {details.join(' · ')}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
