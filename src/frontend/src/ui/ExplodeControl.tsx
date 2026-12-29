import { useMemo } from 'react'
import { explodeScope, explodeScopeName } from '../state/explode.ts'
import { useViewer } from '../state/store.ts'
import { drawnIds } from '../state/visibility.ts'

/**
 * Turns the exploded view on and off, with a slider for how far apart while
 * on. It explodes the selected assembly (or the one a selected part belongs
 * to), or the whole aircraft with nothing selected; the button's title says
 * which before it is pressed.
 */
export function ExplodeControl() {
  const lookups = useViewer((s) => s.lookups)
  const selectedId = useViewer((s) => s.selectedId)
  const visibility = useViewer((s) => s.visibility)
  const explode = useViewer((s) => s.explode)
  const toggle = useViewer((s) => s.toggleExplode)
  const setFactor = useViewer((s) => s.setExplodeFactor)
  const next = useMemo(
    () =>
      lookups
        ? explodeScope(lookups, drawnIds(lookups, visibility), selectedId)
        : null,
    [lookups, visibility, selectedId],
  )
  if (!lookups) return null
  const name = explodeScopeName(lookups, explode ? explode.scopeId : next)

  return (
    <div className="view-presets explode-control">
      <button
        type="button"
        aria-pressed={explode !== null}
        title={explode ? `Put ${name} back together` : `Explode ${name}`}
        onClick={toggle}
      >
        Explode
      </button>
      {explode && (
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(explode.factor * 100)}
          aria-label={`How far apart: ${name}`}
          aria-valuetext={`${Math.round(explode.factor * 100)}%`}
          onChange={(e) => setFactor(Number(e.target.value) / 100)}
        />
      )}
    </div>
  )
}
