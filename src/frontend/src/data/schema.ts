// Runtime validation of aircraft bundles (ADR 0003).
//
// The validator is built from the JSON Schema the Python pipeline writes,
// through Zod's own converter, z.fromJSONSchema. No maintained code generator
// targets Zod 4 (json-schema-to-zod was deprecated in March 2026), so there is
// no generated Zod source: the committed artifact is schema.gen.ts, which
// holds the schema and the TypeScript types generated from it.
//
// Zod calls fromJSONSchema "semi-experimental", so zod is pinned to a minor
// version in package.json, and schema.test.ts checks that the validator
// still rejects what the JSON Schema forbids. If it stops doing so, the
// fallback is Ajv against the same schema (docs/plan/phase-1.md, risks).
import { z } from 'zod'
import { bundleJsonSchema, type AircraftBundle } from './schema.gen.ts'

export { SCHEMA_VERSION } from './schema.gen.ts'
export type * from './schema.gen.ts'

// z.fromJSONSchema returns ZodType<unknown>. The cast to the generated type is
// sound because both come from the same JSON Schema; schema.test.ts parses
// a real bundle to back that up.
export const aircraftBundleSchema = z.fromJSONSchema(
  bundleJsonSchema,
) as z.ZodType<AircraftBundle>
