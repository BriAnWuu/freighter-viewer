import { useViewer } from '../state/store.ts'
import { chaptersIn } from '../state/filter.ts'

/**
 * The filter, folded under the search box: a toggle chip for each ATA
 * chapter the configuration uses. Chosen chapters add up; the tree, the
 * search results and the 3D view follow. The summary line names the chosen
 * chapters, so an active filter shows while it is folded.
 */
export function FilterControls() {
  const lookups = useViewer((s) => s.lookups)
  const filter = useViewer((s) => s.filter)
  const toggleFilter = useViewer((s) => s.toggleFilter)
  const clearFilter = useViewer((s) => s.clearFilter)
  if (!lookups) return null

  const titles = lookups.bundle.ataChapters
  const chosen = [...filter.ata].sort()
  return (
    <details className="filters">
      <summary>
        Filter
        {chosen.length > 0 && (
          <span className="filters-summary">: ATA {chosen.join(', ')}</span>
        )}
      </summary>
      <fieldset className="filter-group">
        <legend>ATA chapter</legend>
        <div className="filter-chips">
          {chaptersIn(lookups).map((chapter) => {
            const title = titles[chapter] ?? ''
            return (
              <button
                key={chapter}
                type="button"
                className="filter-chip"
                aria-pressed={filter.ata.has(chapter)}
                aria-label={`ATA ${chapter} ${title}`.trim()}
                title={title || undefined}
                onClick={() => toggleFilter('ata', chapter)}
              >
                <span className="filter-chip-code">{chapter}</span>
                {title && <span className="filter-chip-label">{title}</span>}
              </button>
            )
          })}
        </div>
      </fieldset>
      <button
        type="button"
        className="filter-clear"
        disabled={chosen.length === 0}
        onClick={clearFilter}
      >
        Clear filter
      </button>
    </details>
  )
}
