import type { AircraftLookups } from '../data/lookups.ts'
import {
  inheritedGroups,
  relatedGroups,
  type RelatedGroup,
} from '../data/relationships.ts'
import type { Citation, Confidence, Specification } from '../data/schema.ts'
import { useViewer } from '../state/store.ts'
import { confidenceText, formatValue } from './format.ts'
import { TermText } from './TermText.tsx'
import { NodeVisibilityActions } from './VisibilityControls.tsx'

/** What every sourced record carries (CLAUDE.md §4.3). */
interface Evidence {
  confidence: Confidence | null
  citations: readonly Citation[]
  basis: string | null
}

/**
 * Details of the selected node (CLAUDE.md §3.2): name, description, function
 * and specifications, each with its confidence level and citations. With
 * nothing selected it shows the aircraft itself.
 */
export function InfoPanel() {
  const lookups = useViewer((s) => s.lookups)
  const selectedId = useViewer((s) => s.selectedId)
  if (!lookups) return null
  const node = selectedId === null ? undefined : lookups.node(selectedId)

  return (
    <section className="info-panel" aria-label="Details">
      {node ? (
        <NodeDetails id={node.id} lookups={lookups} />
      ) : (
        <AircraftDetails lookups={lookups} />
      )}
    </section>
  )
}

function AircraftDetails({ lookups }: { lookups: AircraftLookups }) {
  const { aircraft } = lookups.bundle
  return (
    <>
      <h2>{aircraft.name}</h2>
      <p className="info-hint">
        Select a part in the 3D view or the component list for its details.
      </p>
      <NodeVisibilityActions id={null} lookups={lookups} />
      <EvidenceLine evidence={aircraft} lookups={lookups} />
      {aircraft.summary && (
        <p>
          <TermText text={aircraft.summary} lookups={lookups} />
        </p>
      )}
      <Specifications specs={aircraft.specifications} lookups={lookups} />
    </>
  )
}

function NodeDetails({
  id,
  lookups,
}: {
  id: string
  lookups: AircraftLookups
}) {
  const select = useViewer((s) => s.select)
  const schematic = useViewer((s) => s.schematicIds?.has(id) ?? false)
  const node = lookups.node(id)
  if (!node) return null
  const path = lookups.ancestors(id).toReversed()
  const facts = [
    node.kind,
    `ATA ${node.ata}`,
    node.zone && `zone ${node.zone}`,
    node.status !== 'reviewed' && `research ${node.status}`,
  ].filter(Boolean)

  return (
    <>
      <nav aria-label="Location in the hierarchy">
        <ol className="info-path">
          <li>
            <button type="button" onClick={() => select(null)}>
              {lookups.bundle.aircraft.variant}
            </button>
          </li>
          {path.map((ancestor) => (
            <li key={ancestor.id}>
              <button type="button" onClick={() => select(ancestor.id)}>
                {ancestor.name}
              </button>
            </li>
          ))}
        </ol>
      </nav>
      <h2>{node.name}</h2>
      <p className="info-facts">{facts.join(' · ')}</p>
      <NodeVisibilityActions id={node.id} lookups={lookups} />
      <EvidenceLine evidence={node} lookups={lookups} />
      {schematic && (
        <p className="info-schematic">
          Schematic, estimated: the 3D view draws this as a symbol, placed from
          the manufacturer's service tables, not modelled from a drawing. Its
          size and shape are not to scale.
        </p>
      )}
      {node.aliases.length > 0 && (
        <p className="info-aliases">Also called {node.aliases.join(', ')}.</p>
      )}
      <h3>Description</h3>
      <p className={node.description ? undefined : 'info-missing'}>
        {node.description ? (
          <TermText text={node.description} lookups={lookups} />
        ) : (
          'No description recorded yet.'
        )}
      </p>
      <h3>Function</h3>
      <p className={node.function ? undefined : 'info-missing'}>
        {node.function ? (
          <TermText text={node.function} lookups={lookups} />
        ) : (
          'No function recorded yet.'
        )}
      </p>
      <Areas areas={node.areas} lookups={lookups} />
      <RelatedSection id={node.id} lookups={lookups} />
      <Specifications specs={node.specifications} lookups={lookups} />
    </>
  )
}

/**
 * Where the node lies, as generic major zones, with the scheme's own
 * evidence: the areas are general engineering, whatever the node's own
 * confidence.
 */
function Areas({
  areas,
  lookups,
}: {
  areas: readonly string[]
  lookups: AircraftLookups
}) {
  const scheme = lookups.bundle.areaScheme
  if (!scheme || areas.length === 0) return null
  return (
    <>
      <h3>Area</h3>
      <p>
        {areas
          .map((a) => (scheme.labels[a] ? `${scheme.labels[a]} (${a})` : a))
          .join(', ')}
      </p>
      <p className="info-hint">
        Generic major zones, not the manufacturer’s zone numbers.
      </p>
      <EvidenceLine evidence={scheme} lookups={lookups} />
    </>
  )
}

/**
 * The node's relationships, both directions, grouped by how they read from
 * this node ("Actuated by", "Carries"), each with its own evidence. Then,
 * folded, those of its ancestors ("Through Engine, left"): clicking an
 * engine in 3D selects its variant, whose pylon link sits on the parent.
 * The nearest one opens when the node has none of its own.
 */
function RelatedSection({
  id,
  lookups,
}: {
  id: string
  lookups: AircraftLookups
}) {
  const own = relatedGroups(lookups, id)
  const inherited = inheritedGroups(lookups, id)
  return (
    <>
      <h3>Related</h3>
      {own.length === 0 ? (
        <p className="info-missing">No relationships recorded yet.</p>
      ) : (
        <RelatedList groups={own} lookups={lookups} />
      )}
      {inherited.map(({ ancestor, groups, count }, i) => (
        // Keyed by the selection too, so each node starts with its own
        // default open state.
        <details
          key={`${id}>${ancestor.id}`}
          className="info-related-through"
          open={i === 0 && own.length === 0}
        >
          <summary>
            Through {ancestor.name} ({count})
          </summary>
          <RelatedList groups={groups} lookups={lookups} />
        </details>
      ))}
    </>
  )
}

/**
 * Related nodes as buttons: clicking selects one, hovering or focusing
 * lights it up in 3D, as tree rows do.
 */
function RelatedList({
  groups,
  lookups,
}: {
  groups: readonly RelatedGroup[]
  lookups: AircraftLookups
}) {
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  return (
    <dl className="info-related">
      {groups.map(({ verb, items }) => (
        <div key={verb} className="info-related-group">
          <dt>{verb}</dt>
          {items.map(({ relationship, other }) => (
            <dd
              key={`${relationship.from}--${relationship.type}--${relationship.to}`}
            >
              <button
                type="button"
                className="info-related-node"
                onClick={() => {
                  // The panel re-renders for the new node and this
                  // button goes, so no pointer-leave will clear the hover.
                  hover(null)
                  select(other.id)
                }}
                onPointerEnter={() => hover(other.id)}
                onPointerLeave={() => hover(null)}
                onFocus={() => hover(other.id)}
                onBlur={() => hover(null)}
              >
                {other.name}
              </button>
              {relationship.description && (
                <p className="info-related-description">
                  <TermText text={relationship.description} lookups={lookups} />
                </p>
              )}
              <EvidenceLine evidence={relationship} lookups={lookups} />
            </dd>
          ))}
        </div>
      ))}
    </dl>
  )
}

function Specifications({
  specs,
  lookups,
}: {
  specs: readonly Specification[]
  lookups: AircraftLookups
}) {
  return (
    <>
      <h3>Specifications</h3>
      {specs.length === 0 ? (
        <p className="info-missing">No specifications recorded yet.</p>
      ) : (
        <ul className="info-specs">
          {specs.map((spec) => (
            <li key={spec.key}>
              <div className="info-spec-head">
                <span>{spec.label}</span>
                <strong>{formatValue(spec)}</strong>
              </div>
              {spec.condition && (
                <p className="info-spec-condition">{spec.condition}</p>
              )}
              {spec.notes && <p className="info-spec-notes">{spec.notes}</p>}
              <EvidenceLine evidence={spec} lookups={lookups} />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** The confidence badge, an estimate's basis, and the citations. */
function EvidenceLine({
  evidence,
  lookups,
}: {
  evidence: Evidence
  lookups: AircraftLookups
}) {
  const showSources = useViewer((s) => s.showSources)
  const { label, meaning } = confidenceText(evidence.confidence)
  const level = evidence.confidence ?? 'none'
  // The badge opens the explanation of its level in the Sources tab.
  return (
    <div className="info-evidence">
      <button
        type="button"
        className={`confidence confidence--${level}`}
        aria-label={`Confidence: ${label}`}
        title={`${meaning}. What the levels mean`}
        onClick={() => showSources({ confidence: evidence.confidence })}
      >
        <span className="visually-hidden">Confidence: </span>
        {label}
      </button>
      {evidence.basis && (
        <p className="info-basis">
          <span>Basis of estimate:</span> {evidence.basis}
        </p>
      )}
      {evidence.citations.length > 0 && (
        <ul className="info-citations" aria-label="Sources">
          {evidence.citations.map((citation, i) => (
            <CitationItem key={i} citation={citation} lookups={lookups} />
          ))}
        </ul>
      )}
    </div>
  )
}

function CitationItem({
  citation,
  lookups,
}: {
  citation: Citation
  lookups: AircraftLookups
}) {
  const showSources = useViewer((s) => s.showSources)
  // The validator rejects unknown sources; show the raw ID if one slips by.
  const source = lookups.source(citation.source)
  const title = source?.title ?? citation.source
  // The title opens the source in the Sources tab (what it is, its terms,
  // what else cites it); the arrow goes straight to the document.
  return (
    <li>
      {source ? (
        <button
          type="button"
          className="info-citation-source"
          onClick={() => showSources({ source: source.id })}
        >
          {title}
        </button>
      ) : (
        <span>{title}</span>
      )}
      {source?.url && (
        <a
          className="info-citation-link"
          href={source.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${title} (new tab)`}
          title="Open the document"
        >
          ↗
        </a>
      )}
      {citation.locator && <>, {citation.locator}</>}
      {citation.note && (
        <span className="info-citation-note"> ({citation.note})</span>
      )}
    </li>
  )
}
