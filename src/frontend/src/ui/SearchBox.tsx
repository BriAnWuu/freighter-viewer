import { useEffect, useRef } from 'react'
import type { SearchResult } from '../data/search.ts'
import { useViewer } from '../state/store.ts'
import { RESULTS_ID, resultId } from './searchIds.ts'

/**
 * The search box above the component tree, a combobox over the results list
 * (WAI-ARIA combobox pattern): focus stays in the box while the arrow keys
 * move through the results.
 *
 * - `/` anywhere outside a text field focuses the box.
 * - Down and Up move the active result, which lights up in 3D.
 * - Enter selects the active result, or the first one if none is active.
 * - Escape clears the search.
 */
export function SearchBox({
  results,
  active,
  setActive,
  filtered = false,
}: {
  /** Null when there is no query. */
  results: readonly SearchResult[] | null
  /** Index of the active result, or -1. */
  active: number
  setActive(index: number): void
  /** Whether a filter narrows the results; the status says so. */
  filtered?: boolean
}) {
  const query = useViewer((s) => s.searchQuery)
  const setQuery = useViewer((s) => s.setSearchQuery)
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      if (isTextField(e.target)) return
      e.preventDefault()
      input.current?.focus()
      input.current?.select()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const move = (to: number) => {
    setActive(to)
    hover(results?.[to]?.node.id ?? null)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const count = results?.length ?? 0
    switch (e.key) {
      case 'ArrowDown':
        if (count === 0) return
        e.preventDefault()
        move(active < 0 ? 0 : (active + 1) % count)
        return
      case 'ArrowUp':
        if (count === 0) return
        e.preventDefault()
        move(active <= 0 ? count - 1 : active - 1)
        return
      case 'Enter': {
        const chosen = results?.[active < 0 ? 0 : active]
        if (!chosen) return
        e.preventDefault()
        select(chosen.node.id)
        return
      }
      case 'Escape':
        if (query === '') return
        e.preventDefault()
        setQuery('')
        hover(null)
        return
    }
  }

  const count = results?.length ?? null
  const expanded = count !== null && count > 0
  return (
    <div className="search" role="search">
      <input
        ref={input}
        type="search"
        className="search-input"
        role="combobox"
        aria-label="Search components"
        aria-describedby="search-status"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? RESULTS_ID : undefined}
        aria-activedescendant={
          expanded && active >= 0 ? resultId(active) : undefined
        }
        placeholder="Search (press /)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <p id="search-status" className="search-status" aria-live="polite">
        {statusText(count, filtered)}
      </p>
    </div>
  )
}

function statusText(count: number | null, filtered: boolean): string {
  if (count === null) return ''
  const scope = filtered ? ' in the filter' : ''
  return count === 0
    ? `No components match${scope}.`
    : `${count} ${count === 1 ? 'match' : 'matches'}${scope}`
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
}
