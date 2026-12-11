// @vitest-environment node
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  DataLoadError,
  loadAircraft,
  loadIndex,
  schemaMajor,
  type DataLoadErrorKind,
} from './loader.ts'
import { SCHEMA_VERSION } from './schema.ts'
import { makeBundle } from './test-fixtures.ts'

const base = '/app/data/'

function makeIndex(bundle = makeBundle()) {
  return {
    schemaVersion: SCHEMA_VERSION,
    aircraft: [
      {
        id: bundle.aircraft.id,
        name: bundle.aircraft.name,
        file: `${bundle.aircraft.id}.json`,
        nodeCount: bundle.nodes.length,
        contentHash: bundle.contentHash,
      },
    ],
  }
}

// A fetch that serves `files` (path without query string -> body). A string
// body is sent as is, so tests can serve broken JSON.
function fakeFetch(files: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input).split('?')[0]
    if (!(path in files)) return new Response('not found', { status: 404 })
    const body = files[path]
    return new Response(typeof body === 'string' ? body : JSON.stringify(body))
  })
}

function serve(
  bundle: unknown = makeBundle(),
  index: unknown = makeIndex(),
): ReturnType<typeof fakeFetch> {
  return fakeFetch({
    [`${base}index.json`]: index,
    [`${base}test-plane.json`]: bundle,
  })
}

async function loadError(
  fetchFn: typeof fetch,
  id?: string,
): Promise<DataLoadError> {
  const error: unknown = await loadAircraft(id, {
    baseUrl: base,
    fetch: fetchFn,
  }).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(DataLoadError)
  return error as DataLoadError
}

function expectKind(error: DataLoadError, kind: DataLoadErrorKind) {
  expect({ kind: error.kind, message: error.message }).toMatchObject({ kind })
}

const nextMajor = `${schemaMajor(SCHEMA_VERSION)! + 1}.0.0`

describe('schemaMajor', () => {
  it.each([
    ['1.2.1', 1],
    ['12.0.3', 12],
    ['1.2', null],
    ['v1.2.1', null],
    ['', null],
  ])('%s -> %s', (version, major) => {
    expect(schemaMajor(version)).toBe(major)
  })
})

describe('loadAircraft', () => {
  it('loads the first aircraft when no ID is given', async () => {
    const fetchFn = serve()
    const loaded = await loadAircraft(undefined, {
      baseUrl: base,
      fetch: fetchFn,
    })
    expect(loaded.entry.id).toBe('test-plane')
    expect(loaded.bundle.aircraft.name).toBe('Test Plane')
    expect(loaded.index.aircraft).toHaveLength(1)
  })

  it('loads an aircraft by ID', async () => {
    const loaded = await loadAircraft('test-plane', {
      baseUrl: base,
      fetch: serve(),
    })
    expect(loaded.bundle.nodes).toHaveLength(3)
  })

  it('revalidates the index and cache-busts the bundle by content hash', async () => {
    const fetchFn = serve()
    await loadAircraft(undefined, { baseUrl: base, fetch: fetchFn })
    expect(fetchFn).toHaveBeenNthCalledWith(1, `${base}index.json`, {
      cache: 'no-cache',
    })
    expect(fetchFn).toHaveBeenNthCalledWith(
      2,
      `${base}test-plane.json?v=test`,
      undefined,
    )
  })

  it('uses the app base URL by default', async () => {
    const fetchFn = serve()
    await loadIndex({ fetch: fetchFn }).catch(() => {})
    expect(fetchFn).toHaveBeenCalledWith(
      `${import.meta.env.BASE_URL}data/index.json`,
      { cache: 'no-cache' },
    )
  })

  it('reports an unknown aircraft ID with the available ones', async () => {
    const error = await loadError(serve(), 'b747-8f')
    expectKind(error, 'not-found')
    expect(error.message).toContain('available: test-plane')
  })

  it('reports an empty index', async () => {
    const error = await loadError(
      serve(undefined, { schemaVersion: SCHEMA_VERSION, aircraft: [] }),
    )
    expectKind(error, 'not-found')
  })

  it('reports a missing index with a hint to build the data', async () => {
    const error = await loadError(fakeFetch({}))
    expectKind(error, 'network')
    expect(error.url).toBe(`${base}index.json`)
    expect(error.message).toContain('HTTP 404')
    expect(error.message).toContain('aircraft-research build')
  })

  it('reports a fetch that throws (offline)', async () => {
    const error = await loadError(
      vi.fn(async () => {
        throw new TypeError('Failed to fetch')
      }),
    )
    expectKind(error, 'network')
    expect(error.message).toContain('Failed to fetch')
  })

  it('reports a bundle that is not JSON', async () => {
    const error = await loadError(serve('{ not json'))
    expectKind(error, 'invalid')
    expect(error.url).toBe(`${base}test-plane.json?v=test`)
  })

  it('rejects an index from another schema major version', async () => {
    const error = await loadError(
      serve(undefined, { ...makeIndex(), schemaVersion: nextMajor }),
    )
    expectKind(error, 'version')
    expect(error.message).toContain(nextMajor)
    expect(error.message).toContain(SCHEMA_VERSION)
  })

  it('rejects a bundle from another schema major version before parsing it', async () => {
    // Also broken in other ways: the version error must win.
    const error = await loadError(
      serve({ schemaVersion: nextMajor, nodes: 'not a list' }),
    )
    expectKind(error, 'version')
    expect(error.url).toBe(`${base}test-plane.json`)
  })

  it('accepts a bundle from an older minor version of the same major', async () => {
    const bundle = { ...makeBundle(), schemaVersion: '1.0.0' }
    const loaded = await loadAircraft(undefined, {
      baseUrl: base,
      fetch: serve(bundle),
    })
    expect(loaded.bundle.schemaVersion).toBe('1.0.0')
  })

  it.each([undefined, 'one', '1.2'])(
    'rejects a bundle whose schemaVersion is %s',
    async (version) => {
      const error = await loadError(
        serve({ ...makeBundle(), schemaVersion: version }),
      )
      expectKind(error, 'invalid')
      expect(error.message).toContain('no valid schemaVersion')
    },
  )

  it('lists the schema issues of an invalid bundle', async () => {
    const bundle = makeBundle()
    ;(bundle.nodes[1] as { kind: string }).kind = 'widget'
    const error = await loadError(serve(bundle))
    expectKind(error, 'invalid')
    expect(error.message).toContain('nodes.1.kind')
  })

  it('rejects an index that does not match its format', async () => {
    const error = await loadError(
      serve(undefined, { schemaVersion: SCHEMA_VERSION, aircraft: [{}] }),
    )
    expectKind(error, 'invalid')
    expect(error.message).toContain('aircraft.0.id')
  })

  it('rejects a bundle that holds a different aircraft', async () => {
    const bundle = makeBundle()
    bundle.aircraft.id = 'other-plane'
    const error = await loadError(serve(bundle))
    expectKind(error, 'invalid')
    expect(error.message).toContain('other-plane')
  })

  it('rejects a bundle from a different data build than the index', async () => {
    const bundle = { ...makeBundle(), contentHash: 'stale' }
    const error = await loadError(serve(bundle))
    expectKind(error, 'invalid')
    expect(error.message).toContain('different data builds')
  })
})

// End to end against the files `aircraft-research build` writes. CI builds
// them before the frontend tests; locally this needs that build.
const distDir = fileURLToPath(
  new URL('../../../../data/dist/', import.meta.url),
)
describe.skipIf(!existsSync(`${distDir}index.json`))('built data', () => {
  const fsFetch = vi.fn(async (input: RequestInfo | URL) => {
    const file = String(input).split('?')[0].replace(base, distDir)
    return new Response(readFileSync(file, 'utf8'))
  })

  it('loads every aircraft in the index', async () => {
    const index = await loadIndex({ baseUrl: base, fetch: fsFetch })
    expect(index.aircraft.length).toBeGreaterThan(0)
    for (const entry of index.aircraft) {
      const loaded = await loadAircraft(entry.id, {
        baseUrl: base,
        fetch: fsFetch,
      })
      expect(loaded.bundle.nodes).toHaveLength(entry.nodeCount)
    }
  })
})
