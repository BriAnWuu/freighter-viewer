import {
  describeSectionValue,
  SECTION_PRESETS,
  sectionPreset,
} from '../model/section.ts'
import { useViewer } from '../state/store.ts'

/**
 * Chooses a section view (model/section.ts), with a slider for where the
 * plane is while one is on. A preset is offered once the model has given
 * its range, so one whose part is not in the model is left out.
 */
export function SectionControl() {
  const lookups = useViewer((s) => s.lookups)
  const section = useViewer((s) => s.section)
  const ranges = useViewer((s) => s.sectionRanges)
  const setSection = useViewer((s) => s.setSection)
  const setValue = useViewer((s) => s.setSectionValue)
  if (!lookups) return null

  const offered = SECTION_PRESETS.filter((p) => ranges?.[p.id])
  const preset = section && sectionPreset(section.preset)
  const range = section && ranges?.[section.preset]
  const value =
    range && section
      ? Math.min(range.max, Math.max(range.min, section.value ?? range.start))
      : null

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
      {preset && range && value !== null && (
        <>
          <input
            type="range"
            min={range.min}
            max={range.max}
            step={0.05}
            value={value}
            aria-label={`Where the ${preset.label.toLowerCase()} cuts`}
            aria-valuetext={describeSectionValue(preset.measure, value)}
            onChange={(e) => setValue(Number(e.target.value))}
          />
          <output className="section-value">
            {describeSectionValue(preset.measure, value)}
          </output>
        </>
      )}
    </div>
  )
}
