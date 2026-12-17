// Display text for data values, kept apart from the components so the rules
// can be tested on their own.
import type { Confidence, Specification } from '../data/schema.ts'

// Grouping makes weights readable (233,000 kg); up to six decimals keeps
// every published figure as it was recorded.
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 6 })

/** Units written without a space or under another symbol. */
const UNIT_SYMBOL: Readonly<Record<string, string>> = { deg: '°' }

/** A specification's value with its unit, e.g. "58.82 m" or "233,000 kg". */
export function formatValue(spec: Pick<Specification, 'value' | 'unit'>) {
  const { value, unit } = spec
  const text =
    typeof value === 'number'
      ? number.format(value)
      : typeof value === 'boolean'
        ? value
          ? 'Yes'
          : 'No'
        : value
  if (unit === null) return text
  const symbol = UNIT_SYMBOL[unit]
  return symbol === undefined ? `${text} ${unit}` : `${text}${symbol}`
}

interface ConfidenceText {
  label: string
  /** What the level means (CLAUDE.md §4.3), for a tooltip. */
  meaning: string
}

/** The badge text for a confidence level; null means not researched yet. */
export function confidenceText(confidence: Confidence | null): ConfidenceText {
  switch (confidence) {
    case 'manufacturer':
      return {
        label: 'Manufacturer',
        meaning: 'From Airbus or Boeing documents',
      }
    case 'regulatory':
      return {
        label: 'Regulatory',
        meaning: 'From a type certificate data sheet or authority publication',
      }
    case 'educational':
      return {
        label: 'Educational',
        meaning: 'From public educational sources',
      }
    case 'general-engineering':
      return {
        label: 'General engineering',
        meaning: 'General engineering knowledge, not aircraft-specific',
      }
    case 'estimated':
      return {
        label: 'Estimated',
        meaning: 'Estimated or reconstructed, not a published figure',
      }
    case null:
      return {
        label: 'Not yet sourced',
        meaning: 'Planned; no evidence has been recorded yet',
      }
  }
}

/** A kebab-case enum value as words: "general-engineering" -> "General engineering". */
export function enumText(value: string): string {
  const words = value.replaceAll('-', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Sort rank of a source tier: manufacturer documents first. */
export const TIER_ORDER: readonly string[] = [
  'manufacturer',
  'regulatory',
  'educational',
  'general-engineering',
  'classification',
  'asset',
]

/** What a confidence level needs before the validator accepts it. */
export function confidenceBacking(confidence: Confidence | null): string {
  switch (confidence) {
    case 'manufacturer':
      return 'Needs a citation of a manufacturer document.'
    case 'regulatory':
      return 'Needs a citation of a regulatory document.'
    case 'educational':
    case 'general-engineering':
      return 'Needs at least one citation.'
    case 'estimated':
      return 'Needs a stated basis: how the value was derived. Shown with ≈.'
    case null:
      return 'Allowed only while a record is planned, before research.'
  }
}
