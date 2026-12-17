import { useRef } from 'react'
import { useViewer } from '../state/store.ts'
import type { Panel } from '../state/store.ts'
import { GlossaryPanel } from './GlossaryPanel.tsx'
import { InfoPanel } from './InfoPanel.tsx'
import { SourcesPanel } from './SourcesPanel.tsx'

const TABS: readonly { id: Panel; label: string }[] = [
  { id: 'details', label: 'Details' },
  { id: 'sources', label: 'Sources' },
  { id: 'glossary', label: 'Glossary' },
]

/**
 * The right-hand column: the selected part's Details, the Sources the data
 * cites, or the Glossary, as tabs (WAI-ARIA tabs pattern: the arrow keys,
 * Home and End move between them). A citation opens its source in the
 * Sources tab, a term link its entry in the Glossary; selecting a part
 * anywhere comes back to Details.
 */
export function DetailsColumn() {
  const panel = useViewer((s) => s.panel)
  const showSources = useViewer((s) => s.showSources)
  const showDetails = useViewer((s) => s.showDetails)
  const showGlossary = useViewer((s) => s.showGlossary)
  const tabs = useRef<HTMLDivElement>(null)

  const open = (id: Panel) =>
    id === 'details'
      ? showDetails()
      : id === 'sources'
        ? showSources()
        : showGlossary()
  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = TABS.findIndex((t) => t.id === panel)
    const to =
      e.key === 'ArrowRight'
        ? (at + 1) % TABS.length
        : e.key === 'ArrowLeft'
          ? (at - 1 + TABS.length) % TABS.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? TABS.length - 1
              : null
    if (to === null) return
    e.preventDefault()
    open(TABS[to].id)
    tabs.current?.querySelector<HTMLElement>(`#tab-${TABS[to].id}`)?.focus()
  }

  return (
    <>
      <div
        ref={tabs}
        className="panel-tabs"
        role="tablist"
        aria-label="Information"
        onKeyDown={onKeyDown}
      >
        {TABS.map(({ id, label }) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            className="panel-tab"
            aria-selected={panel === id}
            aria-controls={`tabpanel-${id}`}
            tabIndex={panel === id ? 0 : -1}
            onClick={() => open(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div
        id="tabpanel-details"
        role="tabpanel"
        aria-labelledby="tab-details"
        hidden={panel !== 'details'}
      >
        <InfoPanel />
      </div>
      <div
        id="tabpanel-sources"
        role="tabpanel"
        aria-labelledby="tab-sources"
        hidden={panel !== 'sources'}
      >
        {panel === 'sources' && <SourcesPanel />}
      </div>
      <div
        id="tabpanel-glossary"
        role="tabpanel"
        aria-labelledby="tab-glossary"
        hidden={panel !== 'glossary'}
      >
        {panel === 'glossary' && <GlossaryPanel />}
      </div>
    </>
  )
}
