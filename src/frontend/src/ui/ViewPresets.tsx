import { VIEW_PRESETS } from '../model/camera.ts'
import { useViewer } from '../state/store.ts'

/**
 * Buttons over the 3D view for the preset camera views. A preset that frames
 * one system (the landing gear) is turned off when the aircraft's data has no
 * such system.
 */
export function ViewPresets() {
  const lookups = useViewer((s) => s.lookups)
  const showView = useViewer((s) => s.showView)
  if (!lookups) return null
  const aircraftId = lookups.bundle.aircraft.id

  return (
    <div className="view-presets" role="toolbar" aria-label="Camera views">
      {VIEW_PRESETS.map((preset) => (
        <button
          key={preset.id}
          type="button"
          disabled={
            preset.focus !== undefined &&
            !lookups.node(`${aircraftId}.${preset.focus}`)
          }
          title={
            preset.id === 'three-quarter' ? 'Three-quarter view' : undefined
          }
          onClick={() => showView(preset.id)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  )
}
