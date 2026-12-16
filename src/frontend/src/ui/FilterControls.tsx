import { areasIn, chaptersIn, type FilterDimension } from '../state/filter.ts'
import { useViewer } from '../state/store.ts'

/**
 * The filter, folded under the search box: toggle chips for each ATA
 * chapter and each area (generic major zone) the configuration uses. Values
 * in one group add up; the two groups narrow each other. The tree, the
 * search results and the 3D view follow. The summary line names what is
 * chosen, so an active filter shows while it is folded.
 */
export function FilterControls() {
  const lookups = useViewer((s) => s.lookups)
  const filter = useViewer((s) => s.filter)
  const clearFilter = useViewer((s) => s.clearFilter)
  if (!lookups) return null

  const { ataChapters, areaScheme } = lookups.bundle
  const areas = areaScheme ? areasIn(lookups) : []
  const chosen = [
    filter.ata.size > 0 && `ATA ${[...filter.ata].sort().join(', ')}`,
    filter.areas.size > 0 && `area ${[...filter.areas].sort().join(', ')}`,
  ].filter(Boolean)
  return (
    <details className="filters">
      <summary>
        Filter
        {chosen.length > 0 && (
          <span className="filters-summary">: {chosen.join(' · ')}</span>
        )}
      </summary>
      <ChipGroup
        legend="ATA chapter"
        dimension="ata"
        values={chaptersIn(lookups)}
        labels={ataChapters}
        prefix="ATA"
      />
      {areaScheme && areas.length > 0 && (
        <ChipGroup
          legend="Area"
          dimension="areas"
          values={areas}
          labels={areaScheme.labels}
          prefix="Area"
          note="Generic major zones, not the manufacturer’s zone numbers."
        />
      )}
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

function ChipGroup({
  legend,
  dimension,
  values,
  labels,
  prefix,
  note,
}: {
  legend: string
  dimension: FilterDimension
  values: readonly string[]
  labels: Readonly<Record<string, string>>
  /** Spoken before the code: "ATA 32 Landing gear". */
  prefix: string
  /** Shown under the chips. */
  note?: string
}) {
  const chosen = useViewer((s) => s.filter[dimension])
  const toggleFilter = useViewer((s) => s.toggleFilter)
  return (
    <fieldset className="filter-group">
      <legend>{legend}</legend>
      <div className="filter-chips">
        {values.map((value) => {
          const label = labels[value] ?? ''
          return (
            <button
              key={value}
              type="button"
              className="filter-chip"
              aria-pressed={chosen.has(value)}
              aria-label={`${prefix} ${value} ${label}`.trim()}
              title={label || undefined}
              onClick={() => toggleFilter(dimension, value)}
            >
              <span className="filter-chip-code">{value}</span>
              {label && <span className="filter-chip-label">{label}</span>}
            </button>
          )
        })}
      </div>
      {note && <p className="filter-note">{note}</p>}
    </fieldset>
  )
}
