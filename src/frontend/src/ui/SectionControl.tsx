import { useId } from 'react'
import {
  describeSectionValue,
  SECTION_PRESETS,
  sectionPreset,
  snapToStop,
  stepStop,
  stopAt,
  type SectionStop,
} from '../model/section.ts'
import { sectionValue } from '../state/section.ts'
import { useViewer } from '../state/store.ts'

/**
 * Chooses a section view (model/section.ts), with a slider for where the
 * plane is while one is on: it has tick marks at the preset's landmarks,
 * snaps to them, and steps between them with the arrows (which also face
 * the cut). A panel above chooses cut or slice (of the preset's fixed
 * thickness) and the ghosts, and, for a section turned on with a selection,
 * between it and the preset's own part (only what is cut is drawn). A preset
 * is offered once the model has given its range, so one whose part is not
 * in the model is left out.
 */
export function SectionControl() {
  const lookups = useViewer((s) => s.lookups)
  const section = useViewer((s) => s.section)
  const ranges = useViewer((s) => s.sectionRanges)
  const setSection = useViewer((s) => s.setSection)
  const setValue = useViewer((s) => s.setSectionValue)
  const setScope = useViewer((s) => s.setSectionScope)
  const setStyle = useViewer((s) => s.setSectionStyle)
  const setGhosts = useViewer((s) => s.setSectionGhosts)
  const faceSection = useViewer((s) => s.faceSection)
  const stopsId = useId()
  if (!lookups) return null

  const aircraftId = lookups.bundle.aircraft.id
  const offered = SECTION_PRESETS.filter((p) => ranges?.[p.id])
  const preset = section && sectionPreset(section.preset)
  const range = section && ranges?.[section.preset]
  const value = range && section ? sectionValue(section, range) : null
  const stops = range?.stops ?? []

  const jump = (stop: SectionStop | undefined) => {
    if (!stop) return
    setValue(stop.value)
    faceSection()
  }

  let options = null
  if (section && preset && range && value !== null) {
    const stop = stopAt(stops, value)
    const previous = stepStop(stops, value, -1)
    const next = stepStop(stops, value, 1)
    const label = stop
      ? `At ${stop.label}`
      : describeSectionValue(preset.measure, value)
    // What is cut: the preset's own part, or a chosen node.
    const partId = `${aircraftId}.${preset.extent}`
    const partName = lookups.node(partId)?.name ?? preset.label
    const scopeId = section.scopeId === partId ? null : section.scopeId
    const chosen = scopeId !== null ? lookups.node(scopeId) : undefined
    options = (
      <>
        <button
          type="button"
          aria-label="Previous landmark"
          title={previous && `At ${previous.label}`}
          disabled={!previous}
          onClick={() => jump(previous)}
        >
          ‹
        </button>
        <input
          type="range"
          min={range.min}
          max={range.max}
          step={0.05}
          value={value}
          list={stops.length > 0 ? stopsId : undefined}
          aria-label={`Where the ${preset.label.toLowerCase()} cuts`}
          aria-valuetext={label}
          onChange={(e) => setValue(snapToStop(stops, Number(e.target.value)))}
        />
        {stops.length > 0 && (
          <datalist id={stopsId}>
            {stops.map((s) => (
              <option key={s.label} value={s.value} label={s.label} />
            ))}
          </datalist>
        )}
        <button
          type="button"
          aria-label="Next landmark"
          title={next && `At ${next.label}`}
          disabled={!next}
          onClick={() => jump(next)}
        >
          ›
        </button>
        <output className="section-value">{label}</output>
        <div
          className="section-options"
          role="group"
          aria-label="Section options"
        >
          {chosen && (
            <select
              aria-label="Cuts"
              value={chosen.id}
              onChange={(e) =>
                setScope(e.target.value === '' ? null : e.target.value)
              }
            >
              <option value={chosen.id}>{chosen.name}</option>
              <option value="">{partName}</option>
            </select>
          )}
          <span className="section-style">
            {(['cut', 'slice'] as const).map((style) => (
              <button
                key={style}
                type="button"
                aria-pressed={section.style === style}
                onClick={() => setStyle(style)}
              >
                {style === 'cut' ? 'Cut' : `Slice ${preset.slice} m`}
              </button>
            ))}
          </span>
          <label>
            <input
              type="checkbox"
              checked={section.ghosts}
              onChange={(e) => setGhosts(e.target.checked)}
            />{' '}
            Show what is cut away
          </label>
          <button type="button" onClick={faceSection}>
            Face the cut
          </button>
        </div>
      </>
    )
  }

  return (
    <div className="view-presets section-control">
      <select
        aria-label="Section view"
        value={section?.preset ?? ''}
        disabled={offered.length === 0}
        onChange={(e) =>
          setSection(
            e.target.value === ''
              ? null
              : (sectionPreset(e.target.value)?.id ?? null),
          )
        }
      >
        <option value="">No section</option>
        {offered.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      {options}
    </div>
  )
}
