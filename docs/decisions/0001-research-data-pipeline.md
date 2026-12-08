# ADR 0001: Research data authored in YAML, compiled to validated JSON

- Status: accepted
- Date: 2026-12-07

## Context

The viewer loads static JSON (CLAUDE.md §6.1). Every fact needs a source and a
confidence level (§4.3), and the pipeline must work unchanged for the A330-200F,
the 747-8F and later aircraft (§7, Phase 5). One developer writes and reviews
the research by hand.

## Decision

- **Authoring format: YAML** in `data/aircraft/<id>/`, split into several files
  per aircraft. YAML allows comments and multi-line prose and produces clean
  diffs, which hand-written JSON does not.
- **One shared source register** in `data/references/sources.yaml`. Generic
  sources (FAA handbook) are shared; aircraft-specific ones are scoped with
  `appliesTo`.
- **Contract: Pydantic models** in `scripts/data-processing/aircraft_research/models.py`.
  The JSON Schema in `data/schema/` is generated from them and committed. The
  frontend derives its Zod validation from that schema, so there is one source
  of truth across Python and TypeScript.
- **Compiled output**: one bundle per aircraft in `data/dist/` (git-ignored,
  rebuilt in CI), plus an `index.json`, so aircraft can load lazily.
- **Flat, aircraft-scoped node IDs** (`a330-200f.main-landing-gear-left`). The
  hierarchy lives in `parentId`, never in the ID.
- **Every aircraft starts from the same system template**, so slugs match
  across aircraft for the comparison view.
- **Source documents are cached locally** (`research-cache/`, git-ignored) with
  a sha256 to detect silent revisions. They are never committed.

## Consequences

- A YAML or schema mistake fails CI before it reaches the viewer.
- Rules such as "manufacturer confidence needs a manufacturer source" and the
  ban on proprietary manuals are enforced by code, not by memory.
- Python is needed to build the data. This was already the decided language for
  data processing.
- `data/components/` from the original file structure was dropped: nodes of
  every kind live under `data/aircraft/<id>/nodes/`.
- If data volume later outgrows static JSON (§8), the same models can feed a
  database load script instead of `build`.
