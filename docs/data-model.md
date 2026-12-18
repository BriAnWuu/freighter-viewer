# Data model

What the viewer receives and how the entities relate. This is an overview; the
exact contract is defined in two other places:

- **Field-level reference and authoring rules:** [research/pipeline.md](research/pipeline.md)
- **The data contract:** the Pydantic models in
  `scripts/data-processing/aircraft_research/models.py`, and the JSON Schema
  generated from them, `data/schema/aircraft-bundle.schema.json` (schema
  version 1.5.0)

Keys are camelCase in both the YAML and the JSON.

## Entities

```text
Aircraft 1 ── * OptionGroup 1 ── * OptionChoice
    │
    ├── * Specification ──► Evidence
    │
    └── * Node ── parentId ──► Node (recursive tree)
           ├── * Specification ──► Evidence
           ├── geometry        (mesh | none: has its own 3D object or not)
           ├── * modelObjects  (glTF node names; default: the node ID)
           └── ◄── Relationship (from, to, type) ──► Node

GlossaryTerm ── seeAlso ──► GlossaryTerm      (shared by every aircraft, ADR 0006)
    └── Evidence

Evidence = confidence + citations[] (+ basis)      Citation ──► Source (shared register)
```

Each aircraft's records are authored under `data/aircraft/<id>/`. The source
register (`data/references/sources.yaml`) and the glossary
(`data/references/glossary.yaml`) are shared by all aircraft.

| Entity | What it is | Key fields |
|---|---|---|
| **Aircraft** | One aircraft type, such as `a330-200f` | `id`, `name`, `manufacturer`, `family`, `variant`, `summary`, `options`, `specifications` |
| **Node** | Anything in the hierarchy, from a system down to a part | `id`, `parentId`, `kind`, `ata`, `zone`, `areas`, `status`, `name`, `description`, `function`, `when`, `specifications`, `geometry`, `modelObjects` |
| **Specification** | One published value | `key`, `label`, `value`, `unit`, `condition`, `when`, `notes` |
| **Relationship** | A typed link between two nodes | `from`, `to`, `type`, `when`, `description` |
| **Source** | A document in the shared register | `id`, `title`, `tier`, `revision`, `url`, `license`, `appliesTo` |
| **OptionGroup** | A configuration the user can choose, such as the engine | `id`, `label`, `default`, `choices` |
| **GlossaryTerm** | A word the descriptions use, defined once for every aircraft (ADR 0006) | `id`, `term`, `aliases`, `definition`, `ata`, `seeAlso`, `notLinkedIn` |

Every aircraft, node, specification, relationship, option group and glossary
term carries evidence: a `confidence` level, plus `citations` (or a `basis` for estimates).

CLAUDE.md §6.3 also names `ModelAsset` and `ModelObject`. They are not separate
records yet: the GLB for an aircraft is found by convention
(`models/<aircraft-id>.glb`), and mesh mapping is the node ID plus optional
`modelObjects`. Add a `ModelAsset` record when one aircraft needs several GLBs,
for example lazily loaded assemblies.

## Hierarchy

- A **recursive tree** built from `parentId`. Top-level systems have no parent.
- `kind` ranks the levels: `system` > `subsystem` > `assembly` > `component` >
  `part`. A child may not rank above its parent. The same kind may nest, for
  example a sub-assembly inside an assembly.
- **The ATA chapter, zone and areas are attributes, not tree levels.**
  Filtering by them is a query, not a different tree.
- `areas` are generic major zones (100 to 800), the same scheme for every
  aircraft, with one shared piece of evidence: the bundle's `areaScheme`.
  `zone` is kept for a manufacturer's own zone number, which needs a source
  the project can use.
- In the viewer, the filter matches a node on its own `ata` and `areas`, not
  its parent's, and dims the meshes outside it.
- `status` (`planned`, `draft`, `reviewed`) records how far research has got. A
  `planned` node has an ID and an ATA chapter but no evidence yet.

## IDs and meshes

- IDs are flat and scoped to the aircraft: `<aircraft-id>.<slug>`, e.g.
  `a330-200f.main-landing-gear-left`. They are never paths, so moving a node to
  a new parent never changes its ID.
- **The glTF node name equals the node ID.** A node with several meshes has
  one object named with its ID, and the meshes hang under it with free names
  (`<node-id>/<part>`). A click resolves to the nearest ancestor named with a
  node ID. List `modelObjects` only when a node's objects cannot share a
  parent. The full conventions, including the model's frame and units, are in
  ADR 0005.
- **`geometry` says whether a node has its own 3D object:** `mesh` (the model
  must contain one under the default options) or `none` (shown through its
  descendants, or not modelled yet). It is required once a node is researched;
  the mesh ↔ data check in CI relies on it.
- Slugs come from a shared system template, so the same system has the same
  slug on every aircraft (`landing-gear`, `hydraulic-power` and so on). The
  comparison view relies on this.

## Options

An aircraft can declare option groups (ADR 0002). The A330-200F has one,
`engine`: `pw4000` (the default) or `trent-700`.

- A record without `when` applies to every configuration.
- A record with `when: {engine: trent-700}` applies only when that group is set
  to that choice. If it names several groups, all of them must match.
- **Nodes inherit their ancestors' conditions.** The validator rejects a child
  that contradicts its parent, and a relationship that contradicts either of
  its endpoints.
- A part that depends on the choice is modelled as a neutral parent with one
  child per choice: `engine-left` has the children `engine-left-pw4000` and
  `engine-left-trent-700`. Each child has its own mesh, so switching options
  only toggles visibility.

How the viewer filters: a node is visible when its effective `when` (its own
conditions merged with its ancestors') matches the current selection. A
specification or relationship is shown when its own `when` matches and its
owning node or endpoints are visible.

## Confidence

| Value | Meaning | Needs |
|---|---|---|
| `manufacturer` | From Airbus or Boeing documents | A citation of a manufacturer-tier source |
| `regulatory` | From a type certificate data sheet or authority publication | A citation of a regulatory-tier source |
| `educational` | From public educational sources | At least one citation |
| `general-engineering` | General knowledge, not specific to this aircraft | At least one citation |
| `estimated` | Estimated or reconstructed | A `basis`; the UI shows it as estimated |

## Compiled output (`data/dist/`)

- `index.json` contains `schemaVersion` and, for each aircraft, its `id`,
  `name`, `file`, `nodeCount` and `contentHash`.
- `<aircraft-id>.json` contains `schemaVersion`, `contentHash`, `aircraft`,
  `nodes`, `relationships`, `sources`, `ataChapters`, `areaScheme` and
  `glossary`. `sources` holds only
  the sources that this aircraft's data cites. `ataChapters` gives a short
  title for each ATA chapter the nodes use (`"32": "Landing gear"`), for the
  viewer's filter; the titles are UI labels, not the spec's wording.
  `areaScheme` holds the major-zone labels and their evidence (confidence and
  citations), or `null` when no node has `areas`. `glossary` is the shared
  glossary (ADR 0006), the same in every bundle, sorted by term; the sources it
  cites are in `sources`. A glossary definition is generic and in the
  project's own words; its citations are kept in the data and shown in the
  viewer's Sources tab, not beside the definition.
- Nodes are in tree order. Optional fields are present with a value of `null`
  or an empty list, so the viewer never has to check whether a key exists.
- `contentHash` changes whenever the content changes. Use it to bust caches.

## Versioning

`schemaVersion` follows semantic versioning.
- **Additive changes**, such as a new optional field, bump the minor version.
  1.1.0 added `options` and `when`; 1.2.0 added `geometry`; 1.3.0 added
  `ataChapters`; 1.4.0 added `areas` and `areaScheme`; 1.5.0 added
  `glossary`.
- **Corrections** to how the schema describes bundles, with no change to the
  data, bump the patch version. 1.2.1 marks fields that have a default as
  required, because the built bundle always writes them, and makes `when`
  reject keys that are not kebab-case, as the Python models already did.
- **Breaking changes** bump the major version. The viewer refuses a bundle
  whose major version differs from its own.
- Within a major version, the viewer reads bundles of its own or an older
  minor version: a field added since is filled in from its default. A bundle
  from a *newer* minor version fails validation, because the schema forbids
  unknown keys. The app and the data are built from the same commit, so this
  only shows up if they get out of step.
- The committed JSON Schema is checked in CI with `schema --check`. The
  frontend's generated copy of it (`src/frontend/src/data/schema.gen.ts`) is
  checked with `pnpm gen:schema:check`.
