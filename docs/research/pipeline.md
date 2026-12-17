# Aircraft research pipeline

Turns research on any aircraft into schema-validated, sourced JSON for the viewer.
The same pipeline and the same commands serve every aircraft. Adding one is a
data task, not a code change.

```text
  source register        authored research           compiled output
  data/references/  ──►  data/aircraft/<id>/   ──►   data/dist/<id>.json      (git-ignored)
  sources.yaml           aircraft.yaml               data/dist/index.json
                         nodes/*.yaml                data/schema/*.schema.json (committed)
                         relationships.yaml
        ▲
        │  fetch / extract / search
  research-cache/<source-id>/   (local document copies, git-ignored, never committed)
```

Code: `scripts/data-processing/aircraft_research/`. The Pydantic models in
`models.py` are the data contract; the JSON Schema is generated from them.

## Setup

```sh
cd scripts/data-processing
python3 -m venv .venv && source .venv/bin/activate
pip install -e '.[dev]'          # '.[pdf]' is enough if you don't run tests
aircraft-research --help
```

Commands discover the repository root from the current directory; pass `--root` otherwise.

**macOS note:** if `aircraft-research` fails with
`ModuleNotFoundError: aircraft_research`, macOS has set the `hidden` flag on the
venv's editable-install `.pth` file, which Python 3.13 and later skip. Run the
package directly instead:

```sh
cd scripts/data-processing
PYTHONPATH=. .venv/bin/python -m aircraft_research --help
PYTHONPATH=. .venv/bin/python -m pytest -q
```

## Workflow for one aircraft

This follows CLAUDE.md §4.2.

| Step | Command / file | Result |
|---|---|---|
| 1. Scaffold | `aircraft-research new-aircraft 747-8f --name "Boeing 747-8F" --manufacturer Boeing --family 747 --variant 747-8F` | `data/aircraft/747-8f/` with the standard top-level systems as `planned` nodes, plus `docs/research/747-8f.md` for notes |
| 2. Register sources | `data/references/sources.yaml` | One entry per document, with tier and licence terms |
| 3. Obtain documents | `aircraft-research fetch <source-id>` | Local copy in `research-cache/` and its sha256; record `retrieved` and `sha256` |
| 4. Make PDFs searchable | `aircraft-research extract <source-id>` (`--file x.pdf` for a manual download) | One text file per page |
| 5. Find locators | `aircraft-research search <source-id> "wing ?span"` | Page numbers to cite |
| 6. Author | `nodes/*.yaml`, `relationships.yaml`, `aircraft.yaml` | Nodes move `planned` → `draft` → `reviewed` |
| 7. Check | `aircraft-research validate [<id>] [--strict]` | Errors block; warnings flag weak traceability |
| 8. Track | `aircraft-research report [<id>] [--gate]` | Coverage, Phase 0 gate, work list |
| 9. Compile | `aircraft-research build` | `data/dist/*.json` for the viewer |
| 10. Model | Edit `assets/3d-models/<id>/geometry.yaml`, then `pnpm model` in `src/frontend` | `layout.json` and the GLB (see [assets/3d-models](../../assets/3d-models/README.md)) |

When a re-fetched document's hash changes, the source was revised. Re-check every
fact that cites it, then update `revision`, `retrieved` and `sha256`.

## Records

YAML keys are camelCase, matching the JSON the viewer receives.

### Source (`data/references/sources.yaml`)

| Field | Required | Notes |
|---|---|---|
| `id` | yes | kebab-case, e.g. `airbus-a330-ac` |
| `title`, `publisher` | yes | |
| `tier` | yes | `manufacturer`, `regulatory`, `educational`, `general-engineering`, `classification`, `asset` |
| `documentType` | yes | e.g. `aircraft-characteristics`, `type-certificate-data-sheet`, `handbook` |
| `license` | yes | Terms as they apply to this project (cite only? redistribute?) |
| `documentNumber`, `revision`, `revisionDate` | | Revision is expected for manufacturer and regulatory sources |
| `url`, `retrieved`, `sha256` | | Filled when the document is fetched |
| `appliesTo` | | Aircraft IDs. Empty means generic (e.g. the FAA handbook) |

### Node (`data/aircraft/<id>/nodes/*.yaml`)

Split nodes across files however is convenient (one per system works well).
Files load in name order.

| Field | Required | Notes |
|---|---|---|
| `id` | yes | `<aircraft-id>.<slug>`. Flat, never a path, so re-parenting never changes it. Equals the 3D node name. |
| `parentId` | | `null` for top-level systems |
| `kind` | yes | `system` > `subsystem` > `assembly` > `component` > `part`. A child may not outrank its parent; the same kind may nest (sub-assemblies). |
| `name` | yes | |
| `ata` | yes | `32`, `32-10` or `32-11-00` |
| `status` | | `planned` (default), `draft`, `reviewed` |
| `zone` | | Manufacturer zone number. None yet: they come from the AMM, which the project does not use. |
| `areas` | with `geometry: mesh` | Generic major zones the node lies in: `100` lower fuselage, `200` upper fuselage, `300` empennage, `400` engines, nacelles and pylons, `500` left wing, `600` right wing, `700` landing gear and gear doors, `800` doors. Their evidence is the shared scheme in `aircraft_research/areas.py` (FAA-H-8083-31B Fig. 1-92, `general-engineering`), not the node's own. A mesh node without areas is a warning. |
| `description`, `function` | from `draft` | |
| `confidence`, `citations` / `basis` | from `draft` | See evidence rules |
| `specifications` | | List of specifications |
| `when` | | Option conditions, e.g. `{engine: trent-700}`; inherited by children. See Options. |
| `aliases` | | Extra search terms |
| `geometry` | from `draft` | `mesh` (has its own object in the 3D model) or `none` (shown through its descendants, or not modelled yet). See ADR 0005. |
| `modelObjects` | | glTF node names, only when they differ from `id` |

### Specification

`key`, `label`, `value` (number, string or boolean), `unit`, `condition`
(e.g. `at MTOW`), `when`, `notes`, plus evidence. Record values in the units the source
uses; the viewer converts.

### Options (`aircraft.yaml`)

User-selectable configurations, such as the engine type (ADR 0002). Each group
has an `id`, `label`, `default`, at least two `choices` (`id`, `label`,
`description`, `models`) and evidence. Records opt in with `when`; records
without `when` apply to every configuration.

```yaml
options:
  - id: engine
    label: Engine
    default: pw4000
    confidence: regulatory
    citations: [{source: easa-tcds-a004, locator: "p. 19"}]
    choices:
      - {id: pw4000, label: Pratt & Whitney PW4000, models: [A330-223F]}
      - {id: trent-700, label: Rolls-Royce Trent 700, models: [A330-243F]}
```

Model a choice-dependent part as a neutral parent (`engine-left`) with one child
per choice (`engine-left-pw4000`, `engine-left-trent-700`), each with its own mesh.

### Relationship (`data/aircraft/<id>/relationships.yaml`)

`from`, `to`, `type`, `description`, plus evidence. Read as "*from* *type* *to*":
`attaches-to`, `houses`, `powers`, `feeds`, `drives`, `actuates`, `controls`,
`monitors`, `protects`, `connects-to`.

### Glossary term (`data/references/glossary.yaml`)

Shared by every aircraft (ADR 0006). `id`, `term`, `aliases`, `definition`,
`ata` (optional), `seeAlso` (other term IDs), `notLinkedIn` (phrases where the
word means something else, so the viewer does not link it there, such as
"bogie pitch" for pitch), plus evidence, which is required.
Write definitions in our own words and keep them generic: no aircraft figures,
which belong in specifications. The viewer shows the definition without its
citations; they are listed in the Sources tab.

### Evidence rules (enforced)

| Confidence | Needs |
|---|---|
| `manufacturer` | A citation of a `manufacturer`-tier source |
| `regulatory` | A citation of a `regulatory`-tier source |
| `educational`, `general-engineering` | At least one citation |
| `estimated` | A `basis` explaining the derivation. The UI shows it as estimated. |

A citation is `{source, locator, note}`. A missing `locator` on a manufacturer
or regulatory citation is a warning: give a section, page, table or figure.

## Checks

**Errors** (block `build`): schema violations; unknown or duplicate IDs; node ID
not prefixed by its aircraft; missing parent; parent cycle; kind above its
parent; unknown source; source scoped to a different aircraft; confidence not
backed by a source of that tier; `estimated` without a basis; `draft` or
`reviewed` node without description, function or evidence; duplicate or
self-referencing relationships; a source titled as a proprietary manual
(AMM, IPC, SRM, CMM, FCOM); an option default that is not a choice; a `when`
naming an unknown option group or choice; a node whose `when` contradicts an
ancestor's; a relationship whose `when` contradicts an endpoint's; a glossary
term without evidence, with a duplicate ID or name, with an unknown
`seeAlso`, or with a `notLinkedIn` phrase that does not contain the term.

**Warnings** (block only with `--strict`): a cited source without URL, revision
or retrieval date (uncited register entries are placeholders and are not
checked until data cites them); manufacturer or regulatory citation without a locator; numeric
specification without a unit; ATA chapter not in the chapter table; a glossary
definition that gives a measurement; locally, with `research-cache/` present, a
definition that repeats 8 or more words in a row of a source it cites.

**Phase 0 gate** (`report --gate`): every node has a confidence level and a
source (a citation, or a basis if estimated).

CI (`.github/workflows/research-data.yml`) runs the tests, `validate --strict`,
`schema --check`, `model-layout --check` and `build`, and posts the coverage report to the run summary.
The gate is a milestone, so CI does not enforce it.

## Changing the schema

1. Edit `aircraft_research/models.py`.
2. Bump `SCHEMA_VERSION` for breaking changes.
3. Run `aircraft-research schema` and commit `data/schema/aircraft-bundle.schema.json`.
4. Regenerate the frontend's Zod types from that file (Phase 1).

## Not covered yet

- OCR for scanned PDFs (CLAUDE.md §8). `extract` gives empty pages for them.
