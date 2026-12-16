import type { AircraftLookups } from '../data/lookups.ts'
import { matchNote, type SearchResult } from '../data/search.ts'
import { useEffect, useRef } from 'react'
import { useViewer } from '../state/store.ts'
import { Highlighted } from './Highlighted.tsx'
import { RESULTS_ID, resultId } from './searchIds.ts'

/**
 * The search results, best first, in the tree's place. Each shows the node's
 * name with the matched words marked, its kind, ATA chapter and parent, and
 * why it matched when the name does not show it. Choosing one selects it
 * (info panel, 3D highlight); hovering lights it up in 3D, as tree rows do.
 * The list stays, so results can be looked at one after another.
 *
 * A listbox driven from the search box (see SearchBox): the arrow keys move
 * `active` there, and the active result is marked and kept in view here.
 */
export function SearchResults({
  results,
  lookups,
  query,
  active,
}: {
  results: readonly SearchResult[]
  lookups: AircraftLookups
  query: string
  /** Index of the result the arrow keys are on, or -1. */
  active: number
}) {
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (active < 0) return
    list.current
      ?.querySelector(`#${resultId(active)}`)
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [active])
  const selectedId = useViewer((s) => s.selectedId)
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  if (results.length === 0) return null

  return (
    <ul
      ref={list}
      id={RESULTS_ID}
      className="search-results"
      role="listbox"
      aria-label="Search results"
    >
      {results.map((result, index) => {
        const { node } = result
        const parent =
          node.parentId === null ? undefined : lookups.node(node.parentId)
        const note = matchNote(result, query)
        const details = [node.kind, parent && `in ${parent.name}`, note].filter(
          Boolean,
        )
        return (
          // Clicks only: the keyboard works through the search box, which
          // keeps focus (combobox pattern), so options take no focus.
          <li
            key={node.id}
            id={resultId(index)}
            role="option"
            aria-selected={index === active}
            aria-current={selectedId === node.id ? 'true' : undefined}
            className={
              index === active
                ? 'search-result search-result--active'
                : 'search-result'
            }
            onClick={() => select(node.id)}
            onPointerEnter={() => hover(node.id)}
            onPointerLeave={() => hover(null)}
          >
            <span className="search-result-head">
              <span className="search-result-name">
                <Highlighted text={node.name} query={query} />
              </span>
              <span className="hierarchy-ata">ATA {node.ata}</span>
            </span>
            <span className="search-result-details">{details.join(' · ')}</span>
          </li>
        )
      })}
    </ul>
  )
}
