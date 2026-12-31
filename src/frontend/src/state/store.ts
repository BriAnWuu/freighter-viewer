// The shared viewer state (ADR 0003): which aircraft is loaded, the option
// selection, and the selected and hovered nodes. The 3D scene and the React UI
// both read it, so neither passes selection through props.
//
// The data it holds is always one configuration: `lookups` is rebuilt from
// applyOptions whenever the option selection changes.
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import {
  DataLoadError,
  loadAircraft,
  type AircraftIndex,
  type DataLoadErrorKind,
} from '../data/loader.ts'
import { buildLookups, type AircraftLookups } from '../data/lookups.ts'
import {
  applyOptions,
  resolveSelection,
  type OptionSelection,
} from '../data/options.ts'
import type { AircraftBundle, Confidence } from '../data/schema.ts'
import { viewPreset, type ViewPresetId } from '../model/camera.ts'
import type {
  SectionPresetId,
  SectionRanges,
  SectionStyle,
} from '../model/section.ts'
import {
  NO_FILTER,
  toggled,
  type Filter,
  type FilterDimension,
} from './filter.ts'
import { explodeScope, type Explode } from './explode.ts'
import {
  newSection,
  parseSection,
  sectionScopeFor,
  type Section,
} from './section.ts'
import { drawnIds, NOTHING_HIDDEN, type Visibility } from './visibility.ts'

export interface LoadRequest {
  aircraftId?: string
  /** Node to select once loaded; ignored if it is not in the configuration. */
  nodeId?: string
  /** Requested choices, e.g. from the query string; invalid ones are ignored. */
  options?: Partial<Record<string, string>>
  /** Node to isolate once loaded; ignored if it is not in the configuration. */
  isolateId?: string
  /**
   * What to explode once loaded: a node in the configuration, or the
   * aircraft's ID for the whole aircraft; anything else is ignored.
   */
  explodeId?: string
  /**
   * The section to show once loaded (see state/section.ts `parseSection`);
   * an unknown preset is ignored, and so is a node not in the configuration.
   */
  section?: string
  /** Open the doors once loaded. */
  doorsOpen?: boolean
  /** Source to open in the Sources tab once loaded; ignored if not cited. */
  sourceId?: string
  /** Glossary term to open once loaded; ignored if unknown. */
  termId?: string
}

/** Which tab the right-hand column shows. */
export type Panel = 'details' | 'sources' | 'glossary'

/** What the Sources tab opens at: one source, or one confidence level. */
export type SourcesTarget =
  { source: string } | { confidence: Confidence | null } | null

/** A camera move for the 3D view to make (see `ViewerState.viewRequest`). */
export type ViewRequest =
  | { preset: ViewPresetId | 'refit'; seq: number }
  | { preset: 'zoom'; nodeId: string; seq: number }
  | { preset: 'section'; seq: number }

export type ViewerState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: { kind: DataLoadErrorKind | 'unexpected'; message: string } | null
  index: AircraftIndex | null
  /** The whole bundle, every configuration. */
  bundle: AircraftBundle | null
  options: OptionSelection
  /** Lookups over the bundle under the current options. */
  lookups: AircraftLookups | null
  selectedId: string | null
  hoveredId: string | null
  /**
   * The last camera move asked for: a preset view, `refit` to frame what is
   * drawn from the current direction (after isolation changes), or `zoom` to
   * a close-up of node `nodeId`. `seq` grows with every request, so asking
   * for the same view again (after orbiting away) moves the camera.
   */
  viewRequest: ViewRequest | null
  /**
   * The interior view the camera is in (a preset with `inside`), or null
   * outside. Set by asking for that view; any other camera move, an
   * explosion or a new aircraft ends it.
   */
  inside: ViewPresetId | null

  /** Whether the dimensions overlay is drawn. */
  showDimensions: boolean

  /**
   * The exploded view, or null when the aircraft is together. Its scope is
   * fixed when it is turned on, so selecting a part while exploded does not
   * change what is exploded. Reset when an aircraft loads.
   */
  explode: Explode | null

  /**
   * The section view, or null: a preset, where its plane is, what it cuts
   * and how (state/section.ts). Reset when an aircraft loads; kept across
   * option changes.
   */
  section: Section | null
  /**
   * Each preset's value range and landmarks on the loaded model, for what
   * the section cuts, set by the 3D scene (null until it has loaded). The
   * section control reads it.
   */
  sectionRanges: SectionRanges | null

  /**
   * Whether the doors that can open (model/doors.ts) are open, or on their
   * way. Kept across option changes; set from the URL when an aircraft loads.
   */
  doorsOpen: boolean
  /**
   * The nodes whose objects can open on the loaded model, set by the 3D scene
   * (null until it has loaded). The doors control reads it.
   */
  doorIds: ReadonlySet<string> | null
  /**
   * The nodes the loaded model draws schematically (model/schematic.ts), set
   * by the 3D scene (null until it has loaded). The info panel reads it.
   */
  schematicIds: ReadonlySet<string> | null

  /** The text in the search box; kept across loads, not in the URL. */
  searchQuery: string

  /**
   * What the user chose to draw: hidden nodes and the isolated node (see
   * visibility.ts). Reset when an aircraft loads; kept across option changes.
   */
  visibility: Visibility

  /**
   * The ATA chapters the tree, the search results and the 3D emphasis are
   * narrowed to (see filter.ts). Reset when an aircraft loads; kept across
   * option changes. Not in the URL.
   */
  filter: Filter

  /** The right-hand column's tab. Selecting a node goes back to Details. */
  panel: Panel
  /** Where the Sources tab is opened at; only `source` goes in the URL. */
  sourcesTarget: SourcesTarget
  /** The glossary term the Glossary tab is opened at, if any. */
  termId: string | null

  load(request?: LoadRequest): Promise<void>
  /** Selects a node, or clears the selection. An unknown ID clears it. */
  select(id: string | null): void
  hover(id: string | null): void
  setOption(group: string, choice: string): void
  /** Moves the camera to a preset view, or refits the current one. */
  showView(preset: ViewPresetId | 'refit'): void
  /** Moves the camera to a close-up of a node, keeping the rest in view. */
  zoomTo(id: string): void
  toggleDimensions(): void
  /**
   * Explodes the selected assembly (see `explodeScope`), or the whole
   * aircraft with nothing selected; puts it back together if exploded.
   */
  toggleExplode(): void
  /** Opens the doors that can open, or closes them. */
  toggleDoors(): void
  setDoorIds(ids: ReadonlySet<string> | null): void
  setSchematicIds(ids: ReadonlySet<string> | null): void
  /** Sets how far apart the exploded view is, 0 to 1; ignored when off. */
  setExplodeFactor(factor: number): void
  /**
   * Shows a section preset at its start, or none, and faces the cut. Turned
   * on, it cuts the selection (see `sectionScopeFor`); a new preset keeps
   * what is cut and how.
   */
  setSection(preset: SectionPresetId | null): void
  /** Moves the section plane; ignored with no section. */
  setSectionValue(value: number): void
  /** Cuts something else (see `Section.scopeId`), from its start. */
  setSectionScope(scopeId: string | null): void
  /** Cuts or slices. */
  setSectionStyle(style: SectionStyle): void
  /** Keeps what is cut away as a ghost, or not. */
  setSectionGhosts(ghosts: boolean): void
  /** Moves the camera to look at the cut face. */
  faceSection(): void
  setSectionRanges(ranges: SectionRanges | null): void
  /** Hides or shows a node and its subtree. Unknown IDs are ignored. */
  setHidden(id: string, hidden: boolean): void
  /**
   * Draws only this node's subtree, and shows everything hidden before; null
   * ends isolation. Unknown IDs are ignored.
   */
  isolate(id: string | null): void
  /** Ends isolation and shows every hidden node. */
  showAll(): void
  setSearchQuery(query: string): void
  /** Adds a value to the filter, or removes it if it is there. */
  toggleFilter(dimension: FilterDimension, value: string): void
  clearFilter(): void
  /** Opens the Sources tab, at a source or confidence level if given. */
  showSources(target?: SourcesTarget): void
  showDetails(): void
  /** Opens the Glossary tab, at a term if given (unknown IDs are dropped). */
  showGlossary(termId?: string | null): void
}

export type { Section } from './section.ts'
export { parseSection } from './section.ts'

export type ViewerStore = ReturnType<typeof createViewerStore>

/** `id` if it is shown under these lookups, otherwise its nearest shown ancestor. */
function nearestShown(
  id: string | null,
  previous: AircraftLookups | null,
  next: AircraftLookups,
): string | null {
  if (id === null || next.node(id)) return id
  for (const ancestor of previous?.ancestors(id) ?? []) {
    if (next.node(ancestor.id)) return ancestor.id
  }
  return null
}

/** A requested section, with a node it cuts that is not configured dropped. */
function loadedSection(
  text: string | undefined,
  lookups: AircraftLookups,
): Section | null {
  const section = parseSection(text)
  const scopeId = section?.scopeId ?? null
  if (!section || scopeId === null) return section
  return lookups.node(scopeId) ? section : { ...section, scopeId: null }
}

export function createViewerStore(load: typeof loadAircraft = loadAircraft) {
  // Each load gets a number; a response for an older load is dropped, so a
  // slow first request cannot overwrite a newer one.
  let latestLoad = 0

  return createStore<ViewerState>()((set, get) => ({
    status: 'idle',
    error: null,
    index: null,
    bundle: null,
    options: {},
    lookups: null,
    selectedId: null,
    hoveredId: null,
    viewRequest: null,
    inside: null,
    showDimensions: false,
    explode: null,
    section: null,
    sectionRanges: null,
    doorsOpen: false,
    doorIds: null,
    schematicIds: null,
    visibility: NOTHING_HIDDEN,
    searchQuery: '',
    filter: NO_FILTER,
    panel: 'details',
    sourcesTarget: null,
    termId: null,

    async load(request = {}) {
      const ticket = ++latestLoad
      set({
        status: 'loading',
        error: null,
        hoveredId: null,
        visibility: NOTHING_HIDDEN,
        filter: NO_FILTER,
        explode: null,
        section: null,
        inside: null,
        doorsOpen: false,
      })
      try {
        const { index, bundle } = await load(request.aircraftId)
        if (ticket !== latestLoad) return
        const options = resolveSelection(bundle.aircraft, request.options ?? {})
        const lookups = buildLookups(applyOptions(bundle, options))
        const nodeId = request.nodeId ?? null
        const isolateId = request.isolateId ?? null
        const explodeId = request.explodeId ?? null
        const explode =
          explodeId === bundle.aircraft.id
            ? { scopeId: null, factor: 1 }
            : explodeId !== null && lookups.node(explodeId)
              ? { scopeId: explodeId, factor: 1 }
              : null
        const sourceId = request.sourceId ?? null
        const cited =
          sourceId !== null && bundle.sources.some((s) => s.id === sourceId)
        const termId = request.termId ?? null
        const known =
          termId !== null && bundle.glossary.some((t) => t.id === termId)
        set({
          status: 'ready',
          index,
          bundle,
          options,
          lookups,
          selectedId: nodeId !== null && lookups.node(nodeId) ? nodeId : null,
          visibility:
            isolateId !== null && lookups.node(isolateId)
              ? { ...NOTHING_HIDDEN, isolatedId: isolateId }
              : NOTHING_HIDDEN,
          explode,
          section: loadedSection(request.section, lookups),
          doorsOpen: request.doorsOpen === true,
          panel: known ? 'glossary' : cited ? 'sources' : 'details',
          sourcesTarget: cited ? { source: sourceId } : null,
          termId: known ? termId : null,
        })
      } catch (cause) {
        if (ticket !== latestLoad) return
        set({
          status: 'error',
          error:
            cause instanceof DataLoadError
              ? { kind: cause.kind, message: cause.message }
              : { kind: 'unexpected', message: String(cause) },
          index: null,
          bundle: null,
          options: {},
          lookups: null,
          selectedId: null,
        })
      }
    },

    // Choosing a part anywhere shows its details, so the choice is seen.
    select(id) {
      const { lookups } = get()
      set({
        selectedId: id !== null && lookups?.node(id) ? id : null,
        panel: 'details',
      })
    },

    hover(id) {
      const { lookups } = get()
      set({ hoveredId: id !== null && lookups?.node(id) ? id : null })
    },

    setOption(group, choice) {
      const {
        bundle,
        options,
        lookups,
        selectedId,
        visibility,
        explode,
        section,
      } = get()
      if (!bundle) return
      const next = resolveSelection(bundle.aircraft, {
        ...options,
        [group]: choice,
      })
      if (next[group] === options[group]) return
      const nextLookups = buildLookups(applyOptions(bundle, next))
      // A selected engine variant hidden by the switch hands the selection
      // to its parent (e.g. engine-left), so the panel keeps its place; so
      // does an isolated one. Hidden IDs are kept: one left out by the switch
      // is hidden again when it comes back.
      const isolatedId = nearestShown(
        visibility.isolatedId,
        lookups,
        nextLookups,
      )
      // So does an exploded one, which is replanned for the new model.
      const scopeId = explode
        ? nearestShown(explode.scopeId, lookups, nextLookups)
        : null
      set({
        options: next,
        lookups: nextLookups,
        selectedId: nearestShown(selectedId, lookups, nextLookups),
        explode: explode ? { ...explode, scopeId } : null,
        // A cut node the switch leaves out passes to its parent.
        section: section && {
          ...section,
          scopeId: nearestShown(section.scopeId, lookups, nextLookups),
        },
        hoveredId: null,
        visibility:
          isolatedId === visibility.isolatedId
            ? visibility
            : { ...visibility, isolatedId },
      })
    },

    showView(preset) {
      const seq = (get().viewRequest?.seq ?? 0) + 1
      const inside =
        preset !== 'refit' && viewPreset(preset).inside ? preset : null
      set({ viewRequest: { preset, seq }, inside })
    },

    zoomTo(id) {
      if (!get().lookups?.node(id)) return
      const seq = (get().viewRequest?.seq ?? 0) + 1
      set({ viewRequest: { preset: 'zoom', nodeId: id, seq }, inside: null })
    },

    toggleDimensions() {
      set({ showDimensions: !get().showDimensions })
    },

    toggleExplode() {
      const { lookups, visibility, selectedId, explode } = get()
      if (explode) {
        set({ explode: null })
        return
      }
      if (!lookups) return
      const drawn = drawnIds(lookups, visibility)
      // The parts move apart around the camera: it leaves the deck first.
      if (get().inside !== null) get().showView('refit')
      set({
        explode: {
          scopeId: explodeScope(lookups, drawn, selectedId),
          factor: 1,
        },
      })
    },

    toggleDoors() {
      set({ doorsOpen: !get().doorsOpen })
    },

    setDoorIds(ids) {
      set({ doorIds: ids })
    },

    setSchematicIds(ids) {
      set({ schematicIds: ids })
    },

    setExplodeFactor(factor) {
      const { explode } = get()
      if (!explode || !Number.isFinite(factor)) return
      set({ explode: { ...explode, factor: Math.min(1, Math.max(0, factor)) } })
    },

    setSection(preset) {
      const { section, lookups, visibility, selectedId, faceSection } = get()
      if (preset === null || !lookups) {
        set({ section: null })
        return
      }
      set({
        section: section
          ? { ...section, preset, value: null }
          : newSection(
              preset,
              sectionScopeFor(
                lookups,
                drawnIds(lookups, visibility),
                selectedId,
              ),
            ),
      })
      faceSection()
    },

    setSectionValue(value) {
      const { section } = get()
      if (!section || !Number.isFinite(value)) return
      set({ section: { ...section, value } })
    },

    setSectionScope(scopeId) {
      const { section, faceSection } = get()
      if (!section) return
      set({ section: { ...section, scopeId, value: null } })
      faceSection()
    },

    setSectionStyle(style) {
      const { section, faceSection } = get()
      if (!section || section.style === style) return
      set({ section: { ...section, style } })
      faceSection()
    },

    setSectionGhosts(ghosts) {
      const { section } = get()
      if (!section) return
      set({ section: { ...section, ghosts } })
    },

    faceSection() {
      if (!get().section) return
      const seq = (get().viewRequest?.seq ?? 0) + 1
      set({ viewRequest: { preset: 'section', seq }, inside: null })
    },

    setSectionRanges(ranges) {
      set({ sectionRanges: ranges })
    },

    setHidden(id, hidden) {
      const { lookups, visibility } = get()
      if (!lookups?.node(id) || visibility.hiddenIds.has(id) === hidden) return
      const hiddenIds = new Set(visibility.hiddenIds)
      if (hidden) hiddenIds.add(id)
      else hiddenIds.delete(id)
      set({ visibility: { ...visibility, hiddenIds } })
    },

    // A change of isolation also refits the camera to what is now drawn: a
    // small part isolated from a whole-aircraft view would be a speck.
    isolate(id) {
      const { lookups, visibility, showView } = get()
      if (id === null) {
        if (visibility.isolatedId !== null) {
          set({ visibility: { ...visibility, isolatedId: null } })
          showView('refit')
        }
        return
      }
      if (!lookups?.node(id)) return
      const changed = visibility.isolatedId !== id
      set({ visibility: { ...NOTHING_HIDDEN, isolatedId: id } })
      if (changed) showView('refit')
    },

    setSearchQuery(query) {
      set({ searchQuery: query })
    },

    toggleFilter(dimension, value) {
      set({ filter: toggled(get().filter, dimension, value) })
    },

    clearFilter() {
      set({ filter: NO_FILTER })
    },

    showSources(target = null) {
      const { bundle } = get()
      const known =
        target === null ||
        !('source' in target) ||
        bundle?.sources.some((s) => s.id === target.source) === true
      set({ panel: 'sources', sourcesTarget: known ? target : null })
    },

    showDetails() {
      set({ panel: 'details' })
    },

    showGlossary(termId = null) {
      const { bundle } = get()
      const known =
        termId !== null &&
        bundle?.glossary.some((t) => t.id === termId) === true
      set({ panel: 'glossary', termId: known ? termId : null })
    },

    showAll() {
      const { visibility, showView } = get()
      set({ visibility: NOTHING_HIDDEN })
      if (visibility.isolatedId !== null) showView('refit')
    },
  }))
}

/** The app's one store. */
export const viewerStore = createViewerStore()

/** Reads from the app's store in a component; re-renders when the slice changes. */
export function useViewer<T>(selector: (state: ViewerState) => T): T {
  return useStore(viewerStore, selector)
}
