import { useMemo } from 'react'
import { VIEW_PRESETS, type ViewPreset } from '../model/camera.ts'
import { useViewer } from '../state/store.ts'
import { drawnIds } from '../state/visibility.ts'

/**
 * Buttons over the 3D view for the preset camera views. A preset that frames
 * one node (the landing gear) or goes inside one (the decks) is turned off
 * when the aircraft's data has no such node, or when none of it is drawn
 * (hidden, isolated away, or not cut by the section). The interior views are
 * also off while exploded, as the walls around them have moved; the one the
 * camera is in is pressed.
 */
export function ViewPresets() {
  const lookups = useViewer((s) => s.lookups)
  const showView = useViewer((s) => s.showView)
  const visibility = useViewer((s) => s.visibility)
  const exploded = useViewer((s) => s.explode !== null)
  const inside = useViewer((s) => s.inside)
  const drawn = useMemo(
    () => (lookups ? drawnIds(lookups, visibility) : new Set<string>()),
    [lookups, visibility],
  )
  if (!lookups) return null
  const aircraftId = lookups.bundle.aircraft.id
  const anyDrawn = (slug: string) =>
    lookups
      .subtree(`${aircraftId}.${slug}`)
      .some((n) => n.geometry === 'mesh' && drawn.has(n.id))
  const disabled = (preset: ViewPreset) =>
    (preset.focus !== undefined && !anyDrawn(preset.focus)) ||
    (preset.inside !== undefined && (exploded || !anyDrawn(preset.inside)))

  return (
    <div className="view-presets" role="toolbar" aria-label="Camera views">
      {VIEW_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          disabled={disabled(preset)}
          aria-pressed={preset.inside ? inside === preset.id : undefined}
          title={
            preset.id === 'three-quarter'
              ? 'Three-quarter view'
              : preset.inside
                ? `Inside the ${preset.label.toLowerCase()}: drag to look around, scroll to move along it`
                : undefined
          }
          onClick={() => showView(preset.id)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  )
}
