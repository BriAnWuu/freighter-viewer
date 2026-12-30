// Keeps shareable state in the query string (ADR 0003: no router), e.g.
//   ?aircraft=a330-200f&node=a330-200f.nose-landing-gear&engine=trent-700
//
// - `aircraft`, `node`, `isolate` (the isolated node), `explode` (what is
//   exploded: a node, or the aircraft's ID for the whole aircraft), `section`
//   (`<preset>:<metres>@<node>,slice,bare`, see state/section.ts), `doors`
//   (`open` when the doors are open),
//   `source` (the source open in the Sources tab) and `term` (the term open
//   in the Glossary tab) are reserved; every other parameter is read as an option
//   group. How far apart an explosion is, is not written: a link opens it
//   fully exploded.
// - Hidden parts are not written: they are a working state, and a long list
//   of them would make links unwieldy. Isolation is what a shared link needs. Unknown groups and choices are ignored (resolveSelection).
// - Options are written only when they differ from the default, so links stay
//   short and follow the default if it changes.
// - The URL is updated with replaceState: selecting parts does not fill the
//   browser history, and Back leaves the page rather than stepping through
//   selections.
import { defaultSelection } from '../data/options.ts'
import { formatSection } from './section.ts'
import type { LoadRequest, ViewerState, ViewerStore } from './store.ts'

const RESERVED = new Set([
  'aircraft',
  'node',
  'isolate',
  'explode',
  'section',
  'doors',
  'source',
  'term',
])

export function readQuery(search: string): LoadRequest {
  const params = new URLSearchParams(search)
  const options: Record<string, string> = {}
  for (const [key, value] of params) {
    if (!RESERVED.has(key)) options[key] = value
  }
  return {
    aircraftId: params.get('aircraft') ?? undefined,
    nodeId: params.get('node') ?? undefined,
    isolateId: params.get('isolate') ?? undefined,
    explodeId: params.get('explode') ?? undefined,
    section: params.get('section') ?? undefined,
    doorsOpen: params.get('doors') === 'open',
    sourceId: params.get('source') ?? undefined,
    termId: params.get('term') ?? undefined,
    options,
  }
}

/** The query string for a ready state, with its leading `?`; '' otherwise. */
export function writeQuery(
  state: Pick<
    ViewerState,
    | 'status'
    | 'bundle'
    | 'options'
    | 'selectedId'
    | 'visibility'
    | 'explode'
    | 'section'
    | 'doorsOpen'
    | 'panel'
    | 'sourcesTarget'
    | 'termId'
  >,
): string {
  if (state.status !== 'ready' || !state.bundle) return ''
  const params = new URLSearchParams({ aircraft: state.bundle.aircraft.id })
  if (state.selectedId !== null) params.set('node', state.selectedId)
  if (state.visibility.isolatedId !== null) {
    params.set('isolate', state.visibility.isolatedId)
  }
  if (state.explode !== null) {
    params.set('explode', state.explode.scopeId ?? state.bundle.aircraft.id)
  }
  if (state.section !== null) {
    params.set('section', formatSection(state.section))
  }
  if (state.doorsOpen) params.set('doors', 'open')
  const target = state.sourcesTarget
  if (state.panel === 'sources' && target !== null && 'source' in target) {
    params.set('source', target.source)
  }
  if (state.panel === 'glossary' && state.termId !== null) {
    params.set('term', state.termId)
  }
  const defaults = defaultSelection(state.bundle.aircraft)
  for (const [group, choice] of Object.entries(state.options)) {
    if (defaults[group] !== choice) params.set(group, choice)
  }
  return `?${params}`
}

/**
 * Loads what the current URL asks for, then mirrors the store into the URL.
 * Returns a function that stops the mirroring.
 */
export function connectUrl(
  store: ViewerStore,
  win: Pick<Window, 'location' | 'history'> = window,
): () => void {
  const unsubscribe = store.subscribe((state) => {
    const search = writeQuery(state)
    if (search === '' || search === win.location.search) return
    const { pathname, hash } = win.location
    win.history.replaceState(win.history.state, '', pathname + search + hash)
  })
  void store.getState().load(readQuery(win.location.search))
  return unsubscribe
}
