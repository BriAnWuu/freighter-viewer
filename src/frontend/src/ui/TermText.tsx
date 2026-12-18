import type { AircraftLookups } from '../data/lookups.ts'
import { useViewer } from '../state/store.ts'

/**
 * Running text with its glossary terms as links (Phase 2, step 6): the first
 * mention of each term opens it in the Glossary tab, and its definition is
 * the tooltip. For descriptions and definitions only, never names or
 * headings.
 */
export function TermText({
  text,
  lookups,
  skip,
}: {
  text: string
  lookups: AircraftLookups
  /** A term not to link (a definition's own term). */
  skip?: string
}) {
  const showGlossary = useViewer((s) => s.showGlossary)
  return (
    <>
      {lookups.terms.segments(text, skip).map((segment, i) => {
        const term =
          segment.termId === undefined
            ? undefined
            : lookups.term(segment.termId)
        if (!term) return segment.text
        return (
          <button
            key={i}
            type="button"
            className="term-link"
            title={`${term.term}: ${term.definition}`}
            onClick={() => showGlossary(term.id)}
          >
            {segment.text}
          </button>
        )
      })}
    </>
  )
}
