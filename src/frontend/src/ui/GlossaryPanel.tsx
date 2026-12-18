import { useEffect, useRef, useState } from 'react'
import { searchGlossary } from '../data/glossary.ts'
import type { AircraftLookups } from '../data/lookups.ts'
import type { GlossaryTerm } from '../data/schema.ts'
import { useViewer } from '../state/store.ts'
import { TermText } from './TermText.tsx'

/**
 * The glossary (CLAUDE.md §3.4, ADR 0006): every term, alphabetical, with a
 * search over names and definitions. Citations are not shown here; the
 * Sources tab lists the terms each source backs. A term link elsewhere opens
 * its entry here.
 */
export function GlossaryPanel() {
  const lookups = useViewer((s) => s.lookups)
  const termId = useViewer((s) => s.termId)
  const [query, setQuery] = useState('')
  if (!lookups) return null

  const glossary = lookups.bundle.glossary
  const found = searchGlossary(glossary, query)
  // The term asked for stays in view whatever the search.
  const target = termId === null ? undefined : lookups.term(termId)
  const terms =
    target && !found.includes(target)
      ? [...found, target].toSorted((a, b) => a.term.localeCompare(b.term))
      : found
  return (
    <section className="glossary-panel" aria-label="Glossary">
      <h2>Glossary</h2>
      <p className="info-hint">
        Words used in the descriptions, in general terms. Where each definition
        comes from is listed in the Sources tab.
      </p>
      <input
        type="search"
        className="search-input glossary-search"
        placeholder="Search the glossary"
        aria-label="Search the glossary"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {terms.length === 0 ? (
        <p className="info-missing">No term matches “{query}”.</p>
      ) : (
        <dl className="glossary-list">
          {terms.map((term) => (
            <GlossaryEntry
              // Remounted when it becomes the target, so it scrolls again.
              key={`${term.id}${term.id === termId ? ':target' : ''}`}
              term={term}
              target={term.id === termId}
              lookups={lookups}
            />
          ))}
        </dl>
      )}
    </section>
  )
}

function GlossaryEntry({
  term,
  target,
  lookups,
}: {
  term: GlossaryTerm
  target: boolean
  lookups: AircraftLookups
}) {
  const showGlossary = useViewer((s) => s.showGlossary)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (target) ref.current?.scrollIntoView?.({ block: 'start' })
  }, [target])
  const related = term.seeAlso
    .map((id) => lookups.term(id))
    .filter((t) => t !== undefined)
  return (
    <div
      ref={ref}
      id={`term-${term.id}`}
      className={
        target ? 'glossary-entry glossary-entry--target' : 'glossary-entry'
      }
    >
      <dt>
        {term.term}
        {term.ata && <span className="glossary-ata">ATA {term.ata}</span>}
      </dt>
      {term.aliases.length > 0 && (
        <dd className="info-aliases">Also called {term.aliases.join(', ')}.</dd>
      )}
      <dd>
        <TermText text={term.definition} lookups={lookups} skip={term.id} />
      </dd>
      {related.length > 0 && (
        <dd className="glossary-see-also">
          See also{' '}
          {related.map((other, i) => (
            <span key={other.id}>
              {i > 0 && ', '}
              <button
                type="button"
                className="term-link"
                onClick={() => showGlossary(other.id)}
              >
                {other.term}
              </button>
            </span>
          ))}
        </dd>
      )}
    </div>
  )
}
