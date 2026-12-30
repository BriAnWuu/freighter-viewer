import { useMemo } from 'react'
import { useViewer } from '../state/store.ts'
import { drawnIds } from '../state/visibility.ts'

/**
 * Opens or closes the doors that can open (the cargo doors that swing up and
 * out); off when the model has none, or none of them is drawn.
 */
export function DoorsControl() {
  const lookups = useViewer((s) => s.lookups)
  const visibility = useViewer((s) => s.visibility)
  const doorIds = useViewer((s) => s.doorIds)
  const open = useViewer((s) => s.doorsOpen)
  const toggle = useViewer((s) => s.toggleDoors)
  const available = useMemo(() => {
    if (!lookups || !doorIds) return false
    const drawn = drawnIds(lookups, visibility)
    return [...doorIds].some((id) => drawn.has(id))
  }, [lookups, visibility, doorIds])
  if (!lookups) return null

  return (
    <div className="view-presets">
      <button
        type="button"
        disabled={!available}
        title={
          available
            ? open
              ? 'Close the cargo doors'
              : 'Open the cargo doors that swing up and out'
            : undefined
        }
        onClick={toggle}
      >
        {open ? 'Close doors' : 'Open doors'}
      </button>
    </div>
  )
}
