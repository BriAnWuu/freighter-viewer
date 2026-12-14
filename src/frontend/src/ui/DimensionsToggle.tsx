import { useMemo } from 'react'
import { readMeasures } from '../model/dimensions.ts'
import { useViewer } from '../state/store.ts'

/** Shows or hides the dimensions overlay; off when the data has none. */
export function DimensionsToggle() {
  const lookups = useViewer((s) => s.lookups)
  const shown = useViewer((s) => s.showDimensions)
  const toggle = useViewer((s) => s.toggleDimensions)
  const available = useMemo(
    () =>
      lookups !== null && Object.keys(readMeasures(lookups).specs).length > 0,
    [lookups],
  )
  if (!lookups) return null

  return (
    <div className="view-presets">
      <button
        type="button"
        aria-pressed={shown}
        disabled={!available}
        onClick={toggle}
      >
        Dimensions
      </button>
    </div>
  )
}
