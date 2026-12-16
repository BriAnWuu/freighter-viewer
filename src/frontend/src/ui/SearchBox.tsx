import { useViewer } from '../state/store.ts'

/** The search box above the component tree. Escape clears it. */
export function SearchBox({ resultCount }: { resultCount: number | null }) {
  const query = useViewer((s) => s.searchQuery)
  const setQuery = useViewer((s) => s.setSearchQuery)
  return (
    <div className="search" role="search">
      <input
        type="search"
        className="search-input"
        aria-label="Search components"
        aria-describedby="search-status"
        placeholder="Search by name, other name, ID or description"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && query !== '') {
            e.preventDefault()
            setQuery('')
          }
        }}
      />
      <p id="search-status" className="search-status" aria-live="polite">
        {resultCount === null
          ? ''
          : resultCount === 0
            ? 'No components match.'
            : `${resultCount} ${resultCount === 1 ? 'match' : 'matches'}`}
      </p>
    </div>
  )
}
