import { useEffect, useMemo, useRef } from 'react'
import { citationIndex, groupByNode, type CitedBy } from '../data/citations.ts'
import { CONFIDENCE_LEVELS, confidenceCounts } from '../data/evidence.ts'
import type { AircraftLookups } from '../data/lookups.ts'
import type { Confidence, Source } from '../data/schema.ts'
import { useViewer } from '../state/store.ts'
import {
  TIER_ORDER,
  confidenceBacking,
  confidenceText,
  enumText,
} from './format.ts'

/**
 * Every source the configuration cites (CLAUDE.md §4.1): what it is, its
 * revision and terms of use, a link to it, and every record that cites it,
 * grouped by part. Each source starts folded; the one a citation was
 * followed from opens and scrolls into view.
 */
export function SourcesPanel() {
  const lookups = useViewer((s) => s.lookups)
  const target = useViewer((s) => s.sourcesTarget)
  const index = useMemo(
    () => (lookups ? citationIndex(lookups) : new Map<string, CitedBy[]>()),
    [lookups],
  )
  if (!lookups) return null

  const openId = target && 'source' in target ? target.source : null
  const sources = lookups.bundle.sources
    .filter((s) => index.has(s.id))
    .toSorted(
      (a, b) =>
        TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier) ||
        a.title.localeCompare(b.title),
    )
  return (
    <section className="sources-panel" aria-label="Sources">
      <h2>Sources</h2>
      <p className="info-hint">
        The documents the {lookups.bundle.aircraft.name} data cites, and what
        cites each one. Manufacturer documents are cited and linked, never
        copied.
      </p>
      <ConfidenceLevels
        lookups={lookups}
        target={
          target && 'confidence' in target ? target.confidence : undefined
        }
      />
      <h3>Documents</h3>
      <ul className="source-list">
        {sources.map((source) => (
          <SourceCard
            // Remounted when it becomes the target, so it opens again.
            key={`${source.id}${openId === source.id ? ':open' : ''}`}
            source={source}
            items={index.get(source.id) ?? []}
            open={openId === source.id}
            lookups={lookups}
          />
        ))}
      </ul>
    </section>
  )
}

function SourceCard({
  source,
  items,
  open,
  lookups,
}: {
  source: Source
  items: readonly CitedBy[]
  open: boolean
  lookups: AircraftLookups
}) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (open) ref.current?.scrollIntoView?.({ block: 'start' })
  }, [open])
  const documentText = [enumText(source.documentType), source.documentNumber]
    .filter(Boolean)
    .join(', ')
  const revision = [source.revision, source.revisionDate]
    .filter(Boolean)
    .join(', ')
  const facts: [string, string | null][] = [
    ['Publisher', source.publisher],
    ['Tier', enumText(source.tier)],
    ['Document', documentText],
    ['Revision', revision || null],
    ['Retrieved', source.retrieved],
    ['Terms', source.license],
    ['Notes', source.usageNotes],
  ]
  return (
    <li ref={ref} id={`source-${source.id}`} className="source-card">
      <details open={open}>
        <summary>
          <span className="source-title">{source.title}</span>
          <span className="source-count">
            {items.length} {items.length === 1 ? 'citation' : 'citations'}
          </span>
        </summary>
        <dl className="source-facts">
          {facts
            .filter(([, value]) => value)
            .map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
        {source.url && (
          <p>
            <a href={source.url} target="_blank" rel="noreferrer">
              Open the document ↗
            </a>
          </p>
        )}
        <h3>Cited by</h3>
        <CitedByList items={items} lookups={lookups} />
        <CitedByTerms items={items} />
      </details>
    </li>
  )
}

/** The glossary terms a source backs; each opens its entry. */
function CitedByTerms({ items }: { items: readonly CitedBy[] }) {
  const showGlossary = useViewer((s) => s.showGlossary)
  const terms = items.filter((item) => item.kind === 'term')
  if (terms.length === 0) return null
  return (
    <ul className="source-cited-by">
      <li>
        <span className="source-cited-aircraft">Glossary</span>
        <ul>
          {terms.map((item, i) => (
            <li key={i}>
              <button
                type="button"
                className="term-link"
                onClick={() => item.termId && showGlossary(item.termId)}
              >
                {item.label}
              </button>
              {item.citation.locator && (
                <span className="source-locator">
                  {' '}
                  · {item.citation.locator}
                </span>
              )}
              {item.citation.note && (
                <span className="info-citation-note">
                  {' '}
                  ({item.citation.note})
                </span>
              )}
            </li>
          ))}
        </ul>
      </li>
    </ul>
  )
}

/** A source's citations by part; each part's name selects it. */
function CitedByList({
  items,
  lookups,
}: {
  items: readonly CitedBy[]
  lookups: AircraftLookups
}) {
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  return (
    <ul className="source-cited-by">
      {groupByNode(items).map(({ nodeId, items: group }) => {
        const node = nodeId === null ? undefined : lookups.node(nodeId)
        return (
          <li key={nodeId ?? 'aircraft'}>
            {node ? (
              <button
                type="button"
                className="info-related-node"
                onClick={() => {
                  hover(null)
                  select(node.id)
                }}
                onPointerEnter={() => hover(node.id)}
                onPointerLeave={() => hover(null)}
                onFocus={() => hover(node.id)}
                onBlur={() => hover(null)}
              >
                {node.name}
              </button>
            ) : (
              <span className="source-cited-aircraft">
                {lookups.bundle.aircraft.name}
              </span>
            )}
            <ul>
              {group.map((item, i) => (
                <li key={i}>
                  {item.kind === 'node'
                    ? 'Description and function'
                    : item.label}
                  {item.citation.locator && (
                    <span className="source-locator">
                      {' '}
                      · {item.citation.locator}
                    </span>
                  )}
                  {item.citation.note && (
                    <span className="info-citation-note">
                      {' '}
                      ({item.citation.note})
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * The confidence levels in one place (CLAUDE.md §4.3): what each means, what
 * backs it, and how many records carry it here. A badge in the info panel
 * opens the Sources tab at its level.
 */
function ConfidenceLevels({
  lookups,
  target,
}: {
  lookups: AircraftLookups
  /** The level asked for, if any (undefined: none). */
  target: Confidence | null | undefined
}) {
  const counts = useMemo(() => confidenceCounts(lookups), [lookups])
  const ref = useRef<HTMLDListElement>(null)
  useEffect(() => {
    if (target === undefined) return
    ref.current
      ?.querySelector(`#confidence-${target ?? 'none'}`)
      ?.scrollIntoView?.({ block: 'center' })
  }, [target])
  return (
    <section aria-labelledby="confidence-levels">
      <h3 id="confidence-levels">Confidence levels</h3>
      <p className="info-hint">
        Every fact carries one. It says where the fact comes from, not how
        likely it is to be right.
      </p>
      <dl ref={ref} className="confidence-levels">
        {CONFIDENCE_LEVELS.filter(
          (level) => level !== null || counts.has(null),
        ).map((level) => {
          const { label, meaning } = confidenceText(level)
          const count = counts.get(level) ?? 0
          return (
            <div
              key={level ?? 'none'}
              id={`confidence-${level ?? 'none'}`}
              className={
                target === level
                  ? 'confidence-level confidence-level--target'
                  : 'confidence-level'
              }
            >
              <dt>
                <span className={`confidence confidence--${level ?? 'none'}`}>
                  {label}
                </span>
                <span className="source-count">
                  {count} {count === 1 ? 'record' : 'records'}
                </span>
              </dt>
              <dd>
                {meaning}. {confidenceBacking(level)}
              </dd>
            </div>
          )
        })}
      </dl>
    </section>
  )
}
