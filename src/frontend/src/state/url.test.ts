// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { makeBundle } from '../data/test-fixtures.ts'
import { createViewerStore } from './store.ts'
import type { Explode } from './explode.ts'
import { newSection, type Section } from './section.ts'
import { NOTHING_HIDDEN } from './visibility.ts'
import { connectUrl, readQuery, writeQuery } from './url.ts'

describe('readQuery', () => {
  it('reads the aircraft, the node and every other key as an option', () => {
    expect(
      readQuery(
        '?aircraft=test-plane&node=test-plane.engine&isolate=test-plane.engine&explode=test-plane&section=wing:12.5&doors=open&source=test-source&term=bogie&engine=beta&x=1',
      ),
    ).toEqual({
      aircraftId: 'test-plane',
      nodeId: 'test-plane.engine',
      isolateId: 'test-plane.engine',
      explodeId: 'test-plane',
      section: 'wing:12.5',
      doorsOpen: true,
      sourceId: 'test-source',
      termId: 'bogie',
      options: { engine: 'beta', x: '1' },
    })
  })

  it('reads an empty query', () => {
    expect(readQuery('')).toEqual({
      aircraftId: undefined,
      nodeId: undefined,
      isolateId: undefined,
      explodeId: undefined,
      section: undefined,
      doorsOpen: false,
      sourceId: undefined,
      termId: undefined,
      options: {},
    })
  })
})

describe('writeQuery', () => {
  const ready = {
    status: 'ready' as const,
    bundle: makeBundle(),
    options: { engine: 'alpha' },
    selectedId: null,
    visibility: NOTHING_HIDDEN,
    explode: null as Explode | null,
    section: null as Section | null,
    doorsOpen: false,
    panel: 'details' as const,
    sourcesTarget: null,
    termId: null as string | null,
  }

  it('writes open doors, and nothing for closed ones', () => {
    expect(writeQuery(ready)).not.toContain('doors')
    expect(writeQuery({ ...ready, doorsOpen: true })).toBe(
      '?aircraft=test-plane&doors=open',
    )
  })

  it('writes what is exploded: a node, or the aircraft for all of it', () => {
    expect(
      writeQuery({
        ...ready,
        explode: { scopeId: 'test-plane.landing-gear', factor: 0.3 },
      }),
    ).toBe('?aircraft=test-plane&explode=test-plane.landing-gear')
    expect(
      writeQuery({ ...ready, explode: { scopeId: null, factor: 1 } }),
    ).toBe('?aircraft=test-plane&explode=test-plane')
  })

  it('writes the section: its preset, and where it is if moved', () => {
    expect(writeQuery({ ...ready, section: newSection('wing') })).toBe(
      '?aircraft=test-plane&section=wing',
    )
    expect(
      writeQuery({
        ...ready,
        section: { ...newSection('fuselage-cross'), value: 20.4567 },
      }),
    ).toBe('?aircraft=test-plane&section=fuselage-cross%3A20.46')
  })

  it('writes what the section cuts, a slice, and no ghosts', () => {
    const section = (more: Partial<Section>) =>
      decodeURIComponent(
        writeQuery({
          ...ready,
          section: { ...newSection('wing'), value: 9, ...more },
        }),
      ).replace('?aircraft=test-plane&section=', '')
    expect(section({ scopeId: 'test-plane.engine' })).toBe(
      'wing:9@test-plane.engine',
    )
    expect(section({ style: 'slice' })).toBe('wing:9,slice')
    expect(section({ style: 'slice', ghosts: false })).toBe('wing:9,slice,bare')
  })

  it('writes the aircraft and leaves out default options', () => {
    expect(writeQuery(ready)).toBe('?aircraft=test-plane')
  })

  it('writes the selected node and non-default options', () => {
    expect(
      writeQuery({
        ...ready,
        selectedId: 'test-plane.nose-gear',
        options: { engine: 'beta' },
      }),
    ).toBe('?aircraft=test-plane&node=test-plane.nose-gear&engine=beta')
  })

  it('writes the isolated node, but not hidden ones', () => {
    expect(
      writeQuery({
        ...ready,
        visibility: {
          hiddenIds: new Set(['test-plane.nose-gear']),
          isolatedId: 'test-plane.landing-gear',
        },
      }),
    ).toBe('?aircraft=test-plane&isolate=test-plane.landing-gear')
  })

  it('writes the open source while the Sources tab shows', () => {
    const target = { source: 'test-source' }
    expect(
      writeQuery({ ...ready, panel: 'sources', sourcesTarget: target }),
    ).toBe('?aircraft=test-plane&source=test-source')
    expect(writeQuery({ ...ready, sourcesTarget: target })).toBe(
      '?aircraft=test-plane',
    )
    expect(
      writeQuery({
        ...ready,
        panel: 'sources',
        sourcesTarget: { confidence: 'estimated' },
      }),
    ).toBe('?aircraft=test-plane')
  })

  it('writes the open term while the Glossary tab shows', () => {
    expect(writeQuery({ ...ready, panel: 'glossary', termId: 'bogie' })).toBe(
      '?aircraft=test-plane&term=bogie',
    )
    expect(writeQuery({ ...ready, panel: 'glossary' })).toBe(
      '?aircraft=test-plane',
    )
    expect(writeQuery({ ...ready, termId: 'bogie' })).toBe(
      '?aircraft=test-plane',
    )
  })

  it('writes nothing until the data is ready', () => {
    expect(writeQuery({ ...ready, status: 'loading' })).toBe('')
    expect(writeQuery({ ...ready, status: 'error', bundle: null })).toBe('')
  })
})

function fakeWindow(search: string) {
  const win = {
    location: { pathname: '/app/', search, hash: '#top' },
    history: {
      state: null,
      replaceState: vi.fn((_state: unknown, _title: string, url: string) => {
        win.location.search = url.slice('/app/'.length).replace('#top', '')
      }),
    },
  }
  return win
}

describe('connectUrl', () => {
  async function connect(search: string) {
    const b = makeBundle()
    const load = vi.fn(async () => ({
      index: { schemaVersion: b.schemaVersion, aircraft: [] },
      entry: {
        id: b.aircraft.id,
        name: b.aircraft.name,
        file: '',
        nodeCount: 0,
        contentHash: '',
      },
      bundle: b,
    }))
    const store = createViewerStore(load)
    const win = fakeWindow(search)
    const stop = connectUrl(store, win as unknown as Window)
    await vi.waitFor(() => expect(store.getState().status).toBe('ready'))
    return { store, win, load, stop }
  }

  it('loads what the URL asks for', async () => {
    const { store, load } = await connect(
      '?aircraft=test-plane&node=test-plane.nose-gear&engine=beta',
    )
    expect(load).toHaveBeenCalledWith('test-plane')
    expect(store.getState()).toMatchObject({
      selectedId: 'test-plane.nose-gear',
      options: { engine: 'beta' },
    })
  })

  it('rewrites a URL with invalid values to what is shown, keeping path and hash', async () => {
    const { win } = await connect('?node=nope&engine=gamma&x=1')
    expect(win.history.replaceState).toHaveBeenLastCalledWith(
      null,
      '',
      '/app/?aircraft=test-plane#top',
    )
  })

  it('mirrors selection and option changes', async () => {
    const { store, win } = await connect('?aircraft=test-plane')
    store.getState().select('test-plane.nose-gear')
    expect(win.location.search).toBe(
      '?aircraft=test-plane&node=test-plane.nose-gear',
    )
    store.getState().setOption('engine', 'beta')
    expect(win.location.search).toBe(
      '?aircraft=test-plane&node=test-plane.nose-gear&engine=beta',
    )
  })

  it('loads and mirrors isolation', async () => {
    const { store, win } = await connect(
      '?aircraft=test-plane&isolate=test-plane.landing-gear',
    )
    expect(store.getState().visibility.isolatedId).toBe(
      'test-plane.landing-gear',
    )
    store.getState().isolate('test-plane.nose-gear')
    expect(win.location.search).toBe(
      '?aircraft=test-plane&isolate=test-plane.nose-gear',
    )
    store.getState().setHidden('test-plane.nose-gear', true)
    expect(win.location.search).toBe(
      '?aircraft=test-plane&isolate=test-plane.nose-gear',
    )
    store.getState().showAll()
    expect(win.location.search).toBe('?aircraft=test-plane')
  })

  it('loads and mirrors the exploded view', async () => {
    const { store, win } = await connect(
      '?aircraft=test-plane&explode=test-plane.landing-gear',
    )
    expect(store.getState().explode).toEqual({
      scopeId: 'test-plane.landing-gear',
      factor: 1,
    })
    store.getState().toggleExplode()
    expect(win.location.search).toBe('?aircraft=test-plane')
    store.getState().toggleExplode()
    expect(win.location.search).toBe('?aircraft=test-plane&explode=test-plane')
  })

  it('loads the whole aircraft exploded, and drops an unknown explode value', async () => {
    const whole = await connect('?explode=test-plane')
    expect(whole.store.getState().explode).toEqual({ scopeId: null, factor: 1 })
    const { store, win } = await connect('?explode=nope')
    expect(store.getState().explode).toBeNull()
    expect(win.location.search).toBe('?aircraft=test-plane')
  })

  it('loads and mirrors the section', async () => {
    const { store, win } = await connect('?section=fuselage-cross:21.5')
    expect(store.getState().section).toEqual({
      ...newSection('fuselage-cross'),
      value: 21.5,
    })
    store.getState().setSectionValue(30)
    expect(win.location.search).toBe(
      '?aircraft=test-plane&section=fuselage-cross%3A30',
    )
    store.getState().setSectionStyle('slice')
    expect(decodeURIComponent(win.location.search)).toBe(
      '?aircraft=test-plane&section=fuselage-cross:30,slice',
    )
    store.getState().setSection(null)
    expect(win.location.search).toBe('?aircraft=test-plane')
  })

  it('drops an unknown section preset', async () => {
    const { store, win } = await connect('?section=nacelle:3')
    expect(store.getState().section).toBeNull()
    expect(win.location.search).toBe('?aircraft=test-plane')
  })

  it('drops an isolate value that is not shown', async () => {
    const { win } = await connect('?isolate=nope')
    expect(win.location.search).toBe('?aircraft=test-plane')
  })

  it('does not rewrite a URL that already matches', async () => {
    const { store, win } = await connect('?aircraft=test-plane')
    store.getState().hover('test-plane.nose-gear')
    expect(win.history.replaceState).not.toHaveBeenCalled()
  })

  it('stops mirroring when disconnected', async () => {
    const { store, win, stop } = await connect('?aircraft=test-plane')
    stop()
    store.getState().select('test-plane.nose-gear')
    expect(win.history.replaceState).not.toHaveBeenCalled()
  })
})
