import { useMemo } from 'react'
import { readMeasures } from '../model/dimensions.ts'
import { useViewer } from '../state/store.ts'

/**
 * Shows or hides the dimensions overlay; off when the data has none, while a
 * part is isolated or a section is on (the overlay measures the whole
 * aircraft), and while exploded (the parts are not where it measures).
 */
export function DimensionsToggle() {
  const lookups = useViewer((s) => s.lookups)
  const shown = useViewer((s) => s.showDimensions)
  const toggle = useViewer((s) => s.toggleDimensions)
  const isolated = useViewer((s) => s.visibility.isolatedId !== null)
  const sectioned = useViewer((s) => s.section !== null)
  const exploded = useViewer((s) => s.explode !== null)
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
        aria-pressed={shown && !isolated && !exploded && !sectioned}
        disabled={!available || isolated || exploded || sectioned}
        title={
          isolated
            ? 'The dimensions are of the whole aircraft: show all to see them'
            : exploded
              ? 'The dimensions are of the aircraft together: put it back together to see them'
              : sectioned
                ? 'The dimensions are of the whole aircraft: turn the section off to see them'
                : undefined
        }
        onClick={toggle}
      >
        Dimensions
      </button>
    </div>
  )
}
