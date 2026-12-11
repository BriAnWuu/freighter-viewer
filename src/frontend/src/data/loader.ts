// Loads compiled research data in the browser (docs/architecture.md, runtime
// flow step 1): data/index.json, then one aircraft bundle, validated against
// the JSON Schema the Python pipeline writes (schema.ts).
//
// The data is copied to public/data/ by `pnpm assets`, so it is served from
// the app's base URL, which also works under a GitHub Pages subpath.
import { z } from 'zod'
import {
  aircraftBundleSchema,
  SCHEMA_VERSION,
  type AircraftBundle,
} from './schema.ts'

export type DataLoadErrorKind =
  /** The file could not be fetched (offline, 404, server error). */
  | 'network'
  /** The schema major version differs from the one the app was built for. */
  | 'version'
  /** The file is not valid JSON, or does not match the schema. */
  | 'invalid'
  /** The requested aircraft is not in the index. */
  | 'not-found'

export class DataLoadError extends Error {
  readonly kind: DataLoadErrorKind
  readonly url: string

  constructor(kind: DataLoadErrorKind, url: string, message: string) {
    super(message)
    this.name = 'DataLoadError'
    this.kind = kind
    this.url = url
  }
}

// index.json is written by build.py next to the bundles. It is not part of
// the bundle's JSON Schema, so its (small) shape is declared here.
const indexSchema = z.object({
  schemaVersion: z.string(),
  aircraft: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      file: z.string(),
      nodeCount: z.number(),
      contentHash: z.string(),
    }),
  ),
})

export type AircraftIndex = z.infer<typeof indexSchema>
export type AircraftIndexEntry = AircraftIndex['aircraft'][number]

export interface LoadOptions {
  /** Folder holding index.json and the bundles. Default: `<BASE_URL>data/`. */
  baseUrl?: string
  /** Injected in tests. Default: the global fetch. */
  fetch?: typeof fetch
}

export interface LoadedAircraft {
  /** Every aircraft in the index, for a picker. */
  index: AircraftIndex
  entry: AircraftIndexEntry
  bundle: AircraftBundle
}

const defaultBaseUrl = () => `${import.meta.env.BASE_URL}data/`

/** The major part of a semantic version, or null if it is not one. */
export function schemaMajor(version: string): number | null {
  const match = /^(\d+)\.\d+\.\d+$/.exec(version)
  return match ? Number(match[1]) : null
}

function checkVersion(version: unknown, url: string): void {
  const found = typeof version === 'string' ? version : String(version)
  const major = typeof version === 'string' ? schemaMajor(version) : null
  if (major === null) {
    throw new DataLoadError(
      'invalid',
      url,
      `${url} has no valid schemaVersion (found ${found}).`,
    )
  }
  if (major !== schemaMajor(SCHEMA_VERSION)) {
    throw new DataLoadError(
      'version',
      url,
      `${url} uses data schema ${found}, but this app reads schema ${SCHEMA_VERSION}. ` +
        'Rebuild the data and the app from the same commit.',
    )
  }
}

function describeIssues(issues: z.core.$ZodIssue[]): string {
  const shown = issues
    .slice(0, 5)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
  const more = issues.length > 5 ? ` (and ${issues.length - 5} more)` : ''
  return shown.join('; ') + more
}

async function fetchJson(
  url: string,
  fetchFn: typeof fetch,
  init?: RequestInit,
): Promise<unknown> {
  let response: Response
  try {
    response = await fetchFn(url, init)
  } catch (cause) {
    throw new DataLoadError(
      'network',
      url,
      `Could not fetch ${url}: ${cause instanceof Error ? cause.message : String(cause)}`,
    )
  }
  if (!response.ok) {
    const hint =
      response.status === 404
        ? ' Run `aircraft-research build`, then `pnpm assets`.'
        : ''
    throw new DataLoadError(
      'network',
      url,
      `Could not fetch ${url}: HTTP ${response.status}.${hint}`,
    )
  }
  try {
    return await response.json()
  } catch {
    throw new DataLoadError('invalid', url, `${url} is not valid JSON.`)
  }
}

/** Fetches and checks data/index.json. */
export async function loadIndex(
  options: LoadOptions = {},
): Promise<AircraftIndex> {
  const url = `${options.baseUrl ?? defaultBaseUrl()}index.json`
  // The index names the current bundles, so always revalidate it; the
  // bundles themselves are cache-busted by their content hash.
  const json = await fetchJson(url, options.fetch ?? fetch, {
    cache: 'no-cache',
  })
  checkVersion((json as { schemaVersion?: unknown } | null)?.schemaVersion, url)
  const result = indexSchema.safeParse(json)
  if (!result.success) {
    throw new DataLoadError(
      'invalid',
      url,
      `${url} does not match the expected index format: ${describeIssues(result.error.issues)}`,
    )
  }
  return result.data
}

/**
 * Loads one aircraft: the index, then its bundle. Without an ID, takes the
 * first aircraft in the index.
 */
export async function loadAircraft(
  aircraftId?: string,
  options: LoadOptions = {},
): Promise<LoadedAircraft> {
  const baseUrl = options.baseUrl ?? defaultBaseUrl()
  const index = await loadIndex({ ...options, baseUrl })
  const indexUrl = `${baseUrl}index.json`

  const entry =
    aircraftId === undefined
      ? index.aircraft[0]
      : index.aircraft.find((a) => a.id === aircraftId)
  if (!entry) {
    const known = index.aircraft.map((a) => a.id).join(', ') || 'none'
    throw new DataLoadError(
      'not-found',
      indexUrl,
      aircraftId === undefined
        ? `${indexUrl} lists no aircraft.`
        : `Aircraft "${aircraftId}" is not in ${indexUrl} (available: ${known}).`,
    )
  }

  const url = `${baseUrl}${entry.file}`
  const json = await fetchJson(
    `${url}?v=${encodeURIComponent(entry.contentHash)}`,
    options.fetch ?? fetch,
  )

  // Check the version before the full parse, so a bundle from another major
  // version reports that, not a list of schema errors.
  checkVersion((json as { schemaVersion?: unknown } | null)?.schemaVersion, url)

  const result = aircraftBundleSchema.safeParse(json)
  if (!result.success) {
    throw new DataLoadError(
      'invalid',
      url,
      `${url} does not match data schema ${SCHEMA_VERSION}: ${describeIssues(result.error.issues)}`,
    )
  }
  const bundle = result.data

  if (bundle.aircraft.id !== entry.id) {
    throw new DataLoadError(
      'invalid',
      url,
      `${url} holds aircraft "${bundle.aircraft.id}", but ${indexUrl} lists it as "${entry.id}".`,
    )
  }
  if (bundle.contentHash !== entry.contentHash) {
    throw new DataLoadError(
      'invalid',
      url,
      `${url} and ${indexUrl} come from different data builds (content hash ${bundle.contentHash} vs ${entry.contentHash}). Rebuild the data.`,
    )
  }

  return { index, entry, bundle }
}
