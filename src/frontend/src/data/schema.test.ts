// @vitest-environment node
/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { aircraftBundleSchema, SCHEMA_VERSION } from './schema.ts'
import { makeBundle } from './test-fixtures.ts'

const realBundlePath = fileURLToPath(
  new URL('../../../../data/dist/a330-200f.json', import.meta.url),
)

const REMOVE = Symbol('remove')

// A copy of the fixture bundle with the value at `path` replaced or removed.
// Works on plain JSON so a test can build bundles the types forbid.
function mutated(path: string, value: unknown): unknown {
  const bundle: unknown = makeBundle()
  const keys = path.split('.')
  const last = keys.pop()!
  let target = bundle as Record<string, unknown>
  for (const key of keys) target = target[key] as Record<string, unknown>
  if (value === REMOVE) delete target[last]
  else target[last] = value
  return bundle
}

function firstIssuePath(input: unknown): string | null {
  const result = aircraftBundleSchema.safeParse(input)
  return result.success ? null : result.error.issues[0].path.join('.')
}

describe('aircraftBundleSchema', () => {
  it('accepts a valid bundle', () => {
    expect(aircraftBundleSchema.safeParse(makeBundle()).success).toBe(true)
  })

  // Zod applies JSON Schema `default`, which the standard treats as an
  // annotation: a missing field that has a default is filled in, not
  // rejected. The parsed bundle still matches the generated types.
  it('fills in a missing field that has a default', () => {
    const result = aircraftBundleSchema.safeParse(
      mutated('nodes.0.geometry', REMOVE),
    )
    expect(result.success).toBe(true)
    expect(result.data?.nodes[0].geometry).toBeNull()
  })

  it('exports the schema version as semver', () => {
    expect(SCHEMA_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })

  // These pin the JSON Schema keywords the validator relies on, because
  // z.fromJSONSchema is semi-experimental (see schema.ts).
  const oneChoice = makeBundle().aircraft.options[0].choices.slice(0, 1)
  it.each([
    [
      'an unknown enum value',
      'nodes.0.confidence',
      'guess',
      'nodes.0.confidence',
    ],
    ['a missing field without a default', 'nodes.0.id', REMOVE, 'nodes.0.id'],
    ['an ID that breaks the pattern', 'nodes.0.id', 'Not An ID', 'nodes.0.id'],
    ['an unknown key', 'sources.0.extra', 1, 'sources.0'],
    ['a wrong type', 'nodes', {}, 'nodes'],
    ['null where null is not allowed', 'aircraft.name', null, 'aircraft.name'],
    [
      'an option group with one choice',
      'aircraft.options.0.choices',
      oneChoice,
      'aircraft.options.0.choices',
    ],
    [
      'a when key that is not kebab-case',
      'nodes.2.when',
      { Engine: 'alpha' },
      'nodes.2.when',
    ],
    [
      'a when choice that is not kebab-case',
      'nodes.2.when',
      { engine: 'Alpha' },
      'nodes.2.when.engine',
    ],
  ])('rejects %s', (_name, path, value, issuePath) => {
    expect(firstIssuePath(mutated(path, value))).toBe(issuePath)
  })

  // CI builds the research data before the frontend tests, so this runs
  // there; locally it needs `aircraft-research build`.
  it.skipIf(!existsSync(realBundlePath))(
    'accepts the built A330-200F bundle',
    () => {
      const json: unknown = JSON.parse(readFileSync(realBundlePath, 'utf8'))
      const result = aircraftBundleSchema.safeParse(json)
      expect(result.error?.issues ?? []).toEqual([])
      expect(result.data?.schemaVersion).toBe(SCHEMA_VERSION)
    },
  )
})
