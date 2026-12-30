// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { DataLoadError, type LoadedAircraft } from '../data/loader.ts'
import type { AircraftBundle } from '../data/schema.ts'
import { makeBundle, makeNode, makeTerm } from '../data/test-fixtures.ts'
import { createViewerStore, parseSection } from './store.ts'

// test-plane, option engine: alpha (default) | beta, with
//   engine
//   ├── engine-alpha   (engine: alpha)
//   │   └── fan-alpha
//   └── engine-beta    (engine: beta)
function bundle(): AircraftBundle {
  return {
    ...makeBundle(),
    nodes: [
      makeNode('test-plane.engine', null),
      makeNode('test-plane.engine-alpha', 'test-plane.engine', {
        when: { engine: 'alpha' },
      }),
      makeNode('test-plane.fan-alpha', 'test-plane.engine-alpha'),
      makeNode('test-plane.engine-beta', 'test-plane.engine', {
        when: { engine: 'beta' },
      }),
    ],
    relationships: [],
  }
}

function loaded(b = bundle()): LoadedAircraft {
  const entry = {
    id: b.aircraft.id,
    name: b.aircraft.name,
    file: `${b.aircraft.id}.json`,
    nodeCount: b.nodes.length,
    contentHash: b.contentHash,
  }
  return {
    index: { schemaVersion: b.schemaVersion, aircraft: [entry] },
    entry,
    bundle: b,
  }
}

async function readyStore(request = {}) {
  const store = createViewerStore(vi.fn(async () => loaded()))
  await store.getState().load(request)
  return store
}

const shownIds = (store: Awaited<ReturnType<typeof readyStore>>) =>
  store.getState().lookups!.bundle.nodes.map((n) => n.id)

describe('load', () => {
  it('starts idle, then loading, then ready with the default options', async () => {
    const load = vi.fn(async () => loaded())
    const store = createViewerStore(load)
    expect(store.getState().status).toBe('idle')
    const done = store.getState().load({ aircraftId: 'test-plane' })
    expect(store.getState().status).toBe('loading')
    await done
    const s = store.getState()
    expect(load).toHaveBeenCalledWith('test-plane')
    expect(s.status).toBe('ready')
    expect(s.options).toEqual({ engine: 'alpha' })
    expect(s.bundle?.nodes).toHaveLength(4)
    expect(shownIds(store)).not.toContain('test-plane.engine-beta')
  })

  it('applies requested options and ignores invalid ones', async () => {
    expect(
      (await readyStore({ options: { engine: 'beta' } })).getState().options,
    ).toEqual({ engine: 'beta' })
    expect(
      (await readyStore({ options: { engine: 'nope', x: 'y' } })).getState()
        .options,
    ).toEqual({ engine: 'alpha' })
  })

  it('selects the requested node if it is shown', async () => {
    const store = await readyStore({ nodeId: 'test-plane.fan-alpha' })
    expect(store.getState().selectedId).toBe('test-plane.fan-alpha')
  })

  it('ignores a requested node that is hidden or unknown', async () => {
    expect(
      (await readyStore({ nodeId: 'test-plane.engine-beta' })).getState()
        .selectedId,
    ).toBeNull()
    expect(
      (await readyStore({ nodeId: 'nope' })).getState().selectedId,
    ).toBeNull()
  })

  it('keeps the kind and message of a data error', async () => {
    const store = createViewerStore(async () => {
      throw new DataLoadError(
        'version',
        '/data/x.json',
        'schema 2.0.0 vs 1.2.1',
      )
    })
    await store.getState().load()
    expect(store.getState()).toMatchObject({
      status: 'error',
      error: { kind: 'version', message: 'schema 2.0.0 vs 1.2.1' },
      bundle: null,
      lookups: null,
    })
  })

  it('reports any other failure as unexpected', async () => {
    const store = createViewerStore(async () => {
      throw new Error('boom')
    })
    await store.getState().load()
    expect(store.getState().error).toEqual({
      kind: 'unexpected',
      message: 'Error: boom',
    })
  })

  it('drops the result of an older load that finishes last', async () => {
    let finishFirst!: (value: LoadedAircraft) => void
    const first = new Promise<LoadedAircraft>(
      (resolve) => (finishFirst = resolve),
    )
    const second = loaded({ ...bundle(), contentHash: 'second' })
    const load = vi
      .fn()
      .mockReturnValueOnce(first)
      .mockResolvedValueOnce(second)
    const store = createViewerStore(load)

    const a = store.getState().load()
    await store.getState().load()
    finishFirst(loaded({ ...bundle(), contentHash: 'first' }))
    await a
    expect(store.getState().bundle?.contentHash).toBe('second')
  })
})

describe('select and hover', () => {
  it('selects and clears a node', async () => {
    const store = await readyStore()
    store.getState().select('test-plane.engine')
    expect(store.getState().selectedId).toBe('test-plane.engine')
    store.getState().select(null)
    expect(store.getState().selectedId).toBeNull()
  })

  it('clears the selection for an ID that is not shown', async () => {
    const store = await readyStore({ nodeId: 'test-plane.engine' })
    store.getState().select('test-plane.engine-beta')
    expect(store.getState().selectedId).toBeNull()
  })

  it('hovers only shown nodes', async () => {
    const store = await readyStore()
    store.getState().hover('test-plane.fan-alpha')
    expect(store.getState().hoveredId).toBe('test-plane.fan-alpha')
    store.getState().hover('nope')
    expect(store.getState().hoveredId).toBeNull()
  })

  it('ignores select and hover before the data is loaded', () => {
    const store = createViewerStore(vi.fn())
    store.getState().select('test-plane.engine')
    store.getState().hover('test-plane.engine')
    expect(store.getState()).toMatchObject({
      selectedId: null,
      hoveredId: null,
    })
  })
})

describe('setOption', () => {
  it('rebuilds the lookups for the new choice', async () => {
    const store = await readyStore()
    store.getState().setOption('engine', 'beta')
    expect(store.getState().options).toEqual({ engine: 'beta' })
    expect(shownIds(store)).toEqual([
      'test-plane.engine',
      'test-plane.engine-beta',
    ])
  })

  it('moves a hidden selection to its nearest shown ancestor', async () => {
    const store = await readyStore({ nodeId: 'test-plane.fan-alpha' })
    store.getState().hover('test-plane.fan-alpha')
    store.getState().setOption('engine', 'beta')
    expect(store.getState().selectedId).toBe('test-plane.engine')
    expect(store.getState().hoveredId).toBeNull()
  })

  it('keeps a selection that is still shown', async () => {
    const store = await readyStore({ nodeId: 'test-plane.engine' })
    store.getState().setOption('engine', 'beta')
    expect(store.getState().selectedId).toBe('test-plane.engine')
  })

  it('ignores an invalid choice or group, and the current choice', async () => {
    const store = await readyStore()
    const before = store.getState().lookups
    store.getState().setOption('engine', 'gamma')
    store.getState().setOption('wing', 'long')
    store.getState().setOption('engine', 'alpha')
    expect(store.getState().options).toEqual({ engine: 'alpha' })
    expect(store.getState().lookups).toBe(before)
  })
})

describe('showView', () => {
  it('records each request with a new number', () => {
    const store = createViewerStore()
    expect(store.getState().viewRequest).toBeNull()
    store.getState().showView('top')
    store.getState().showView('top')
    expect(store.getState().viewRequest).toEqual({ preset: 'top', seq: 2 })
  })

  it('goes inside with an interior view, and out with any other move', async () => {
    const store = await readyStore()
    expect(store.getState().inside).toBeNull()
    store.getState().showView('main-deck')
    expect(store.getState().inside).toBe('main-deck')
    store.getState().showView('lower-deck')
    expect(store.getState().inside).toBe('lower-deck')
    store.getState().showView('side')
    expect(store.getState().inside).toBeNull()
    store.getState().showView('main-deck')
    store.getState().showView('refit')
    expect(store.getState().inside).toBeNull()
    store.getState().showView('main-deck')
    store.getState().zoomTo('test-plane.engine')
    expect(store.getState().inside).toBeNull()
  })

  it('leaves the interior when exploding, or loading again', async () => {
    const store = await readyStore()
    store.getState().showView('main-deck')
    store.getState().toggleExplode()
    expect(store.getState().inside).toBeNull()
    expect(store.getState().viewRequest).toMatchObject({ preset: 'refit' })
    store.getState().toggleExplode()
    store.getState().showView('main-deck')
    await store.getState().load()
    expect(store.getState().inside).toBeNull()
  })
})

describe('zoomTo', () => {
  it('asks for a close-up of a known node, numbered with the presets', async () => {
    const store = await readyStore()
    store.getState().showView('top')
    store.getState().zoomTo('test-plane.engine')
    expect(store.getState().viewRequest).toEqual({
      preset: 'zoom',
      nodeId: 'test-plane.engine',
      seq: 2,
    })
  })

  it('ignores an unknown node', async () => {
    const store = await readyStore()
    store.getState().zoomTo('test-plane.no-such-part')
    expect(store.getState().viewRequest).toBeNull()
  })
})

describe('visibility', () => {
  const hidden = (store: Awaited<ReturnType<typeof readyStore>>) => [
    ...store.getState().visibility.hiddenIds,
  ]

  it('starts with nothing hidden or isolated', async () => {
    const { visibility } = (await readyStore()).getState()
    expect(visibility.hiddenIds.size).toBe(0)
    expect(visibility.isolatedId).toBeNull()
  })

  it('hides and shows nodes, ignoring unknown ones', async () => {
    const store = await readyStore()
    const { setHidden } = store.getState()
    setHidden('test-plane.engine-alpha', true)
    setHidden('test-plane.fan-alpha', true)
    setHidden('nope', true)
    setHidden('test-plane.engine-beta', true) // not in this configuration
    expect(hidden(store)).toEqual([
      'test-plane.engine-alpha',
      'test-plane.fan-alpha',
    ])
    setHidden('test-plane.engine-alpha', false)
    expect(hidden(store)).toEqual(['test-plane.fan-alpha'])
  })

  it('leaves the state alone when nothing changes', async () => {
    const store = await readyStore()
    const before = store.getState().visibility
    store.getState().setHidden('test-plane.engine', false)
    store.getState().isolate(null)
    expect(store.getState().visibility).toBe(before)
  })

  it('isolates a node and shows what was hidden', async () => {
    const store = await readyStore()
    store.getState().setHidden('test-plane.fan-alpha', true)
    store.getState().isolate('test-plane.engine-alpha')
    expect(store.getState().visibility.isolatedId).toBe(
      'test-plane.engine-alpha',
    )
    expect(hidden(store)).toEqual([])
    store.getState().isolate('nope')
    expect(store.getState().visibility.isolatedId).toBe(
      'test-plane.engine-alpha',
    )
    store.getState().isolate(null)
    expect(store.getState().visibility.isolatedId).toBeNull()
  })

  it('shows everything with showAll', async () => {
    const store = await readyStore()
    store.getState().isolate('test-plane.engine')
    store.getState().setHidden('test-plane.fan-alpha', true)
    store.getState().showAll()
    expect(store.getState().visibility).toMatchObject({ isolatedId: null })
    expect(hidden(store)).toEqual([])
  })

  it('moves an isolated node the options leave out to its nearest shown ancestor, and keeps hidden IDs', async () => {
    const store = await readyStore()
    store.getState().isolate('test-plane.engine-alpha')
    store.getState().setHidden('test-plane.fan-alpha', true)
    store.getState().setOption('engine', 'beta')
    expect(store.getState().visibility.isolatedId).toBe('test-plane.engine')
    expect(hidden(store)).toEqual(['test-plane.fan-alpha'])
  })

  it('resets on load', async () => {
    const store = await readyStore()
    store.getState().isolate('test-plane.engine')
    store.getState().setHidden('test-plane.fan-alpha', true)
    await store.getState().load()
    expect(store.getState().visibility.isolatedId).toBeNull()
    expect(hidden(store)).toEqual([])
  })
})

describe('refit on isolation changes', () => {
  const request = (store: Awaited<ReturnType<typeof readyStore>>) =>
    store.getState().viewRequest

  it('refits when a node is isolated or isolation ends, not on hide', async () => {
    const store = await readyStore()
    store.getState().setHidden('test-plane.fan-alpha', true)
    expect(request(store)).toBeNull()
    store.getState().isolate('test-plane.engine-alpha')
    expect(request(store)).toEqual({ preset: 'refit', seq: 1 })
    store.getState().isolate('test-plane.engine-alpha') // already isolated
    expect(request(store)?.seq).toBe(1)
    store.getState().isolate(null)
    expect(request(store)).toEqual({ preset: 'refit', seq: 2 })
  })

  it('refits on showAll only when it ends an isolation', async () => {
    const store = await readyStore()
    store.getState().setHidden('test-plane.fan-alpha', true)
    store.getState().showAll()
    expect(request(store)).toBeNull()
    store.getState().isolate('test-plane.engine')
    store.getState().showAll()
    expect(request(store)).toEqual({ preset: 'refit', seq: 2 })
  })
})

describe('load with isolate', () => {
  it('isolates the requested node if it is shown', async () => {
    const store = await readyStore({ isolateId: 'test-plane.engine-alpha' })
    expect(store.getState().visibility.isolatedId).toBe(
      'test-plane.engine-alpha',
    )
  })

  it('ignores a requested node that is left out or unknown', async () => {
    for (const isolateId of ['test-plane.engine-beta', 'nope']) {
      const store = await readyStore({ isolateId })
      expect(store.getState().visibility.isolatedId).toBeNull()
    }
  })
})

describe('filter', () => {
  it('toggles values, clears, keeps across option changes and resets on load', async () => {
    const store = await readyStore()
    const { toggleFilter, clearFilter, setOption } = store.getState()
    toggleFilter('ata', '32')
    toggleFilter('ata', '27')
    toggleFilter('ata', '27')
    expect([...store.getState().filter.ata]).toEqual(['32'])
    setOption('engine', 'beta')
    expect([...store.getState().filter.ata]).toEqual(['32'])
    clearFilter()
    expect(store.getState().filter.ata.size).toBe(0)
    toggleFilter('ata', '32')
    await store.getState().load()
    expect(store.getState().filter.ata.size).toBe(0)
  })
})

describe('panel', () => {
  it('opens Sources at a cited source, and drops an unknown one', async () => {
    const store = await readyStore()
    expect(store.getState().panel).toBe('details')
    store.getState().showSources({ source: 'test-source' })
    expect(store.getState().panel).toBe('sources')
    expect(store.getState().sourcesTarget).toEqual({ source: 'test-source' })
    store.getState().showSources({ source: 'nope' })
    expect(store.getState().sourcesTarget).toBeNull()
    store.getState().showSources({ confidence: 'estimated' })
    expect(store.getState().sourcesTarget).toEqual({ confidence: 'estimated' })
  })

  it('opens the Glossary at a known term, and drops an unknown one', async () => {
    const store = createViewerStore(
      vi.fn(async () => loaded({ ...bundle(), glossary: [makeTerm('bogie')] })),
    )
    await store.getState().load()
    store.getState().showGlossary('bogie')
    expect(store.getState().panel).toBe('glossary')
    expect(store.getState().termId).toBe('bogie')
    store.getState().showGlossary('nope')
    expect(store.getState().termId).toBeNull()
    store.getState().showGlossary('bogie')
    store.getState().showGlossary()
    expect(store.getState().termId).toBeNull()
    store.getState().select('test-plane.engine')
    expect(store.getState().panel).toBe('details')
  })

  it('goes back to Details on select or showDetails', async () => {
    const store = await readyStore()
    store.getState().showSources()
    store.getState().select('test-plane.engine')
    expect(store.getState().panel).toBe('details')
    store.getState().showSources()
    store.getState().showDetails()
    expect(store.getState().panel).toBe('details')
  })

  it('opens a source requested on load if it is cited', async () => {
    const opened = await readyStore({ sourceId: 'test-source' })
    expect(opened.getState().panel).toBe('sources')
    expect(opened.getState().sourcesTarget).toEqual({ source: 'test-source' })
    const ignored = await readyStore({ sourceId: 'nope' })
    expect(ignored.getState().panel).toBe('details')
  })

  it('opens a glossary term requested on load if it exists', async () => {
    const withTerm = () => ({ ...bundle(), glossary: [makeTerm('bogie')] })
    const opened = createViewerStore(vi.fn(async () => loaded(withTerm())))
    await opened.getState().load({ termId: 'bogie', sourceId: 'test-source' })
    expect(opened.getState().panel).toBe('glossary')
    expect(opened.getState().termId).toBe('bogie')
    const ignored = createViewerStore(vi.fn(async () => loaded(withTerm())))
    await ignored.getState().load({ termId: 'nope' })
    expect(ignored.getState().panel).toBe('details')
    expect(ignored.getState().termId).toBeNull()
  })
})

describe('doors', () => {
  it('opens and closes, and starts closed', async () => {
    const store = await readyStore()
    expect(store.getState().doorsOpen).toBe(false)
    store.getState().toggleDoors()
    expect(store.getState().doorsOpen).toBe(true)
    store.getState().toggleDoors()
    expect(store.getState().doorsOpen).toBe(false)
  })

  it('opens on load when asked, keeps open across option changes, and closes on a new load', async () => {
    const store = await readyStore({ doorsOpen: true })
    expect(store.getState().doorsOpen).toBe(true)
    store.getState().setOption('engine', 'beta')
    expect(store.getState().doorsOpen).toBe(true)
    await store.getState().load()
    expect(store.getState().doorsOpen).toBe(false)
  })
})

describe('explode', () => {
  // engine (no mesh) ─ engine-alpha (mesh) ─ fan-alpha (mesh); engine-beta (mesh)
  function meshBundle(): AircraftBundle {
    const b = bundle()
    return {
      ...b,
      nodes: b.nodes.map((n) =>
        n.id === 'test-plane.engine' ? n : { ...n, geometry: 'mesh' },
      ),
    }
  }
  async function store() {
    const s = createViewerStore(vi.fn(async () => loaded(meshBundle())))
    await s.getState().load()
    return s
  }

  it('explodes the whole aircraft with nothing selected, and turns off', async () => {
    const s = await store()
    expect(s.getState().explode).toBeNull()
    s.getState().toggleExplode()
    expect(s.getState().explode).toEqual({ scopeId: null, factor: 1 })
    s.getState().toggleExplode()
    expect(s.getState().explode).toBeNull()
  })

  it('explodes the assembly of the selected part and keeps it on a new selection', async () => {
    const s = await store()
    s.getState().select('test-plane.fan-alpha')
    s.getState().toggleExplode()
    expect(s.getState().explode?.scopeId).toBe('test-plane.engine-alpha')
    s.getState().select(null)
    expect(s.getState().explode?.scopeId).toBe('test-plane.engine-alpha')
  })

  it('sets the factor within 0 to 1, only when on', async () => {
    const s = await store()
    s.getState().setExplodeFactor(0.5)
    expect(s.getState().explode).toBeNull()
    s.getState().toggleExplode()
    s.getState().setExplodeFactor(0.25)
    expect(s.getState().explode?.factor).toBe(0.25)
    s.getState().setExplodeFactor(3)
    expect(s.getState().explode?.factor).toBe(1)
    s.getState().setExplodeFactor(Number.NaN)
    expect(s.getState().explode?.factor).toBe(1)
  })

  it('moves a scope the options leave out to its nearest shown ancestor', async () => {
    const s = await store()
    s.getState().select('test-plane.engine-alpha')
    s.getState().toggleExplode()
    s.getState().setOption('engine', 'beta')
    expect(s.getState().explode?.scopeId).toBe('test-plane.engine')
  })

  it('resets on load', async () => {
    const s = await store()
    s.getState().toggleExplode()
    await s.getState().load()
    expect(s.getState().explode).toBeNull()
  })
})

describe('section', () => {
  const at = (preset: string, more = {}) => ({
    preset,
    value: null,
    scopeId: null,
    style: 'cut',
    ghosts: true,
    ...more,
  })

  it('shows a preset at its start, moves it, and turns off', async () => {
    const store = await readyStore()
    expect(store.getState().section).toBeNull()
    store.getState().setSectionValue(3)
    expect(store.getState().section).toBeNull()
    store.getState().setSection('wing')
    expect(store.getState().section).toEqual(at('wing'))
    store.getState().setSectionValue(12)
    store.getState().setSectionValue(Number.NaN)
    expect(store.getState().section).toEqual(at('wing', { value: 12 }))
    store.getState().setSection('engine')
    expect(store.getState().section).toEqual(at('engine'))
    store.getState().setSection(null)
    expect(store.getState().section).toBeNull()
  })

  it('cuts the selection, fixed when turned on, and keeps how across presets', async () => {
    // Nothing drawn under the selection: the preset's own part.
    const bare = await readyStore({ nodeId: 'test-plane.engine' })
    bare.getState().setSection('wing')
    expect(bare.getState().section?.scopeId).toBeNull()

    const b = bundle()
    const meshes = {
      ...b,
      nodes: b.nodes.map((n) => ({ ...n, geometry: 'mesh' as const })),
    }
    const store = createViewerStore(vi.fn(async () => loaded(meshes)))
    await store.getState().load({ nodeId: 'test-plane.engine' })
    store.getState().setSection('wing')
    expect(store.getState().section?.scopeId).toBe('test-plane.engine')
    store.getState().select(null)
    store.getState().setSectionStyle('slice')
    store.getState().setSectionGhosts(false)
    store.getState().setSectionValue(4)
    store.getState().setSection('engine')
    expect(store.getState().section).toEqual(
      at('engine', {
        scopeId: 'test-plane.engine',
        style: 'slice',
        ghosts: false,
      }),
    )
    store.getState().setSectionValue(4)
    store.getState().setSectionScope(null)
    expect(store.getState().section).toMatchObject({
      scopeId: null,
      value: null,
    })
  })

  it('faces the cut when turned on or changed, not when moved', async () => {
    const store = await readyStore()
    const seq = () => {
      const request = store.getState().viewRequest
      return request?.preset === 'section' ? request.seq : null
    }
    store.getState().faceSection()
    expect(seq()).toBeNull()
    store.getState().setSection('wing')
    const first = seq()
    expect(first).not.toBeNull()
    store.getState().setSectionValue(5)
    store.getState().setSectionGhosts(false)
    expect(seq()).toBe(first)
    store.getState().setSectionStyle('slice')
    expect(seq()).toBe(first! + 1)
    store.getState().setSectionScope(null)
    store.getState().faceSection()
    expect(seq()).toBe(first! + 3)
  })

  it('loads from the request and resets on the next load', async () => {
    const store = await readyStore({
      section: 'fuselage-long:-0.5@test-plane.engine,slice:1,bare',
    })
    expect(store.getState().section).toEqual(
      at('fuselage-long', {
        value: -0.5,
        scopeId: 'test-plane.engine',
        style: 'slice',
        ghosts: false,
      }),
    )
    await store.getState().load()
    expect(store.getState().section).toBeNull()
  })

  it('drops a node it cannot cut from the request', async () => {
    const store = await readyStore({ section: 'wing@test-plane.nope' })
    expect(store.getState().section).toEqual(at('wing'))
    // The whole aircraft is not a node: a section cuts one part.
    const whole = await readyStore({ section: 'wing@test-plane' })
    expect(whole.getState().section?.scopeId).toBeNull()
  })

  it('hands a cut variant left out by an option switch to its parent', async () => {
    const store = await readyStore({
      section: 'engine@test-plane.engine-alpha',
    })
    store.getState().setOption('engine', 'beta')
    expect(store.getState().section?.scopeId).toBe('test-plane.engine')
  })
})

describe('parseSection', () => {
  const at = (preset: string, more = {}) => ({
    preset,
    value: null,
    scopeId: null,
    style: 'cut',
    ghosts: true,
    ...more,
  })
  it.each([
    ['wing', at('wing')],
    ['wing:7.25', at('wing', { value: 7.25 })],
    ['wing:abc', at('wing')],
    ['wing:', at('wing')],
    ['wing@a.b', at('wing', { scopeId: 'a.b' })],
    [
      'wing:3@a.b,slice',
      at('wing', { value: 3, scopeId: 'a.b', style: 'slice' }),
    ],
    // A thickness from before slices were fixed is ignored.
    ['wing,slice:0.01', at('wing', { style: 'slice' })],
    ['wing,slice:x,bare,zzz', at('wing', { style: 'slice', ghosts: false })],
    ['nope:3', null],
    ['wing:3:4', null],
    ['wing@a@b', null],
    ['', null],
  ])('reads %j', (text, expected) => {
    expect(parseSection(text)).toEqual(expected)
  })
})
