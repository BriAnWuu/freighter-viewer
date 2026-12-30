// The section view's state (Phase 3 steps 4 and 4b): which preset, where,
// what it cuts and how. The 3D scene does the cutting (model/section.ts).
import type { AircraftLookups } from '../data/lookups.ts'
import {
  type SectionRange,
  sectionPreset,
  type SectionPresetId,
  type SectionStyle,
} from '../model/section.ts'

export interface Section {
  preset: SectionPresetId
  /** Metres, as the preset measures them; null for the preset's start. */
  value: number | null
  /**
   * What is cut: a node (with what lies inside it, D5), or null for the
   * preset's own part (the fuselage, the wing, the left engine). Only that
   * is drawn while the section is on. Fixed when the section is turned on,
   * as for Explode.
   */
  scopeId: string | null
  /** A cut, or a slice of the preset's fixed thickness. */
  style: SectionStyle
  /** Whether what is cut away stays as a faint ghost. */
  ghosts: boolean
}

/** A section of a preset as it is first shown. */
export function newSection(
  preset: SectionPresetId,
  scopeId: string | null = null,
): Section {
  return {
    preset,
    value: null,
    scopeId,
    style: 'cut',
    ghosts: true,
  }
}

/**
 * A `section` query value, or null:
 * `<preset>[:<metres>][@<node>][,slice][,bare]`. `@` names what is cut
 * (left out, the preset's own part), `slice` makes it a slice, `bare` drops
 * the ghosts. An
 * unknown preset, or a malformed preset part, gives null; a bad number is
 * left at its default. The node is not checked here.
 */
export function parseSection(text: string | null | undefined): Section | null {
  if (!text) return null
  const [head = '', ...flags] = text.split(',')
  const [where = '', scope, ...more] = head.split('@')
  const [id = '', value, ...rest] = where.split(':')
  const preset = sectionPreset(id)
  if (!preset || rest.length > 0 || more.length > 0) return null
  const section = newSection(preset.id, scope ? scope : null)
  const number = value === undefined || value === '' ? NaN : Number(value)
  if (Number.isFinite(number)) section.value = number
  for (const flag of flags) {
    // `slice:<metres>` from before slices had a fixed thickness: a slice.
    const name = flag.split(':')[0]
    if (name === 'slice') section.style = 'slice'
    else if (name === 'bare') section.ghosts = false
  }
  return section
}

/** The `section` query value for a section (see `parseSection`). */
export function formatSection(section: Section): string {
  const metres = (v: number) => `${Math.round(v * 100) / 100}`
  let text = section.preset
  if (section.value !== null) text += `:${metres(section.value)}`
  if (section.scopeId !== null) text += `@${section.scopeId}`
  if (section.style === 'slice') text += ',slice'
  if (!section.ghosts) text += ',bare'
  return text
}

/**
 * What a section turned on with `selectedId` selected cuts: the selection,
 * if anything under it is drawn; otherwise null, the preset's own part.
 */
export function sectionScopeFor(
  lookups: AircraftLookups,
  drawn: ReadonlySet<string>,
  selectedId: string | null,
): string | null {
  if (selectedId === null || !lookups.node(selectedId)) return null
  const drawnUnder = lookups
    .subtree(selectedId)
    .some((n) => n.geometry === 'mesh' && drawn.has(n.id))
  return drawnUnder ? selectedId : null
}

/** Where a section's plane is: its value, or its start, within its range. */
export function sectionValue(section: Section, range: SectionRange): number {
  return Math.min(range.max, Math.max(range.min, section.value ?? range.start))
}
