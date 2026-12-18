# Architecture

How the parts of Freighter Viewer fit together. The decisions behind this design
are recorded in [docs/decisions/](decisions/). The product context is in
[CLAUDE.md](../CLAUDE.md).

> Status, 2026-12-18: the research layer and the viewer are built and checked
> in CI, through Phase 2 (visibility, search and filter, relationships,
> sources and glossary), and `main` is deployed to GitHub Pages.

## Layers

```text
 ┌──────────────────────────── browser (static site) ────────────────────────────┐
 │  Visualization (React, R3F, drei)          UI (React)                          │
 │  canvas · camera · select · highlight  ◄─► tree · search · filter · options    │
 │  hide · isolate · dim · zoom to            tabs: details · sources · glossary  │
 │                 ▲                 shared store (Zustand)        ▲              │
 │                 │                                               │              │
 │      models/<id>.glb  (node name = node ID)        data/<id>.json (Zod-checked) │
 └─────────────────┼───────────────────────────────────────────────┼──────────────┘
                   │                                               │
     assets/3d-models/  (Blender → glTF,              data/dist/  (aircraft-research build)
     gltf-transform compression)                                    ▲
                                                                    │
                 data/aircraft/<id>/*.yaml + data/references/{sources,glossary}.yaml
                                                     (authored research, validated in CI)
```

1. **Research (Python, `scripts/data-processing/`):** collects and checks the
   sourced facts, then compiles one JSON bundle per aircraft. See
   [research/pipeline.md](research/pipeline.md) and ADR 0001.
2. **Data (static JSON):** `index.json` lists the aircraft, and `<id>.json`
   holds an aircraft, its nodes, relationships, the shared glossary (ADR 0006)
   and the sources they cite. The format is described in [data-model.md](data-model.md).
3. **Visualization (TypeScript, `src/frontend/`):** loads a bundle and a GLB,
   then links each mesh to its data by ID. ADR 0003 covers the stack, tooling
   and hosting.

**Geometry and knowledge are loosely coupled.** Each layer depends only on
the IDs, never on the other layer's internals. A mesh can be remodelled without
touching the data, and the data can grow without re-exporting the mesh.

## Runtime flow

1. **Load the data:** fetch `data/index.json`, pick the aircraft from
   `?aircraft=` or take the first one, fetch its bundle, and validate it with
   the Zod validator built from the JSON Schema. If the schema major version doesn't match, show
   an error and stop.
2. **Apply options:** set each option group to its `default`, overridden by
   the query string (e.g. `?engine=trent-700`). Filter nodes, specifications
   and relationships by `when` (see [data-model.md](data-model.md#options)).
3. **Build lookups:** nodes by ID, children by `parentId`, relationships by
   endpoint, and sources by ID.
4. **Load the GLB:** walk the scene graph. Each object named after a node ID
   is linked to that node. The name is read from `userData.name`, because
   Three.js strips the `.` from `object.name` (ADR 0005). Objects of nodes
   hidden by the current options are hidden too. The viewer does not read
   `modelObjects`: ADR 0005 keeps it in the schema for a rare case, no node
   uses it yet, and the viewer must learn to read it before one does.
5. **Interact:** clicking or hovering a mesh resolves it to the nearest
   ancestor named with a node ID (ADR 0005), and
   that ID becomes the selection in the store. The tree, info panel and
   highlight all read the selection from the store. Selecting a node in the
   tree selects its mesh, or the meshes of its descendants for a system or
   assembly. Picking skips hidden objects, such as the engine option not
   shown, which sits where the shown one is. The selection, the isolated
   node (`isolate`), the open source or glossary term (`source`, `term`) and
   any non-default options are mirrored into the query string with
   `replaceState`, so a view can be shared as a link. Hidden parts and the
   filter are working state and stay out of it.
6. **Views:** the preset cameras are fitted to the visible model, or to one
   system's meshes, rather than stored as fixed positions, so they work for
   any aircraft in the ADR 0005 frame. The dimensions overlay draws its lines
   from the bundle's specifications (length, span, height, track, wheelbase,
   fuselage width). The mesh only decides where the lines go, so they stay
   correct on a coarse model. It measures the whole configured model, so it
   stays put when parts are hidden, and is off while a part is isolated.
   **Zoom to** flies to a close-up of the selected node with the rest of the
   aircraft still drawn, from a direction in which raycasts reach most of the
   part (`model/closeUp.ts`), so small antennas underneath are seen at an
   angle.
7. **Visibility:** the store holds a set of hidden node IDs and an optional
   isolated node (`state/visibility.ts`). Hiding a node hides its descendants;
   the scene hides each node's own part meshes rather than its object, because
   node objects nest (the windows sit inside the fuselage object). Picking,
   the preset views and the refit after isolating all follow what is drawn.
8. **Search and filter:** a plain normalised substring and token search over
   name, aliases, ID and description (`data/search.ts`), ranked by field; no
   fuzzy library was needed. The filter narrows the tree and the results by
   ATA chapter and area (`state/filter.ts`): values add up within a group,
   groups narrow each other, and a node matches on its own attributes, not
   its parent's. In 3D, parts outside the filter are dimmed rather than
   hidden, so the aircraft keeps its shape, and picking prefers a match
   behind a dimmed part.
9. **Knowledge panels:** the right-hand column has three tabs. *Details* is
   the info panel: specifications, areas and a Related section, which reads
   each relationship from both ends and lists ancestors' relationships under
   "Through". *Sources* lists every cited source and every record citing it,
   and explains the confidence levels; citations and confidence badges open
   it. *Glossary* lists the shared terms; the first mention of a term in a
   description links to it (`data/glossary.ts`, `ui/TermText.tsx`).

## Repository and build

| Path | Role | Built by |
|---|---|---|
| `data/aircraft/`, `data/references/` | Authored research (YAML) | Written by hand |
| `data/schema/` | JSON Schema for the bundle (committed) | `aircraft-research schema` |
| `data/dist/` | Compiled bundles (git-ignored) | `aircraft-research build` |
| `research-cache/` | Local copies of source documents (git-ignored, never committed) | `fetch`, `extract` |
| `assets/3d-models/` | `<aircraft-id>/geometry.yaml` (construction dimensions, ADR 0005), `layout.json` and the committed `.glb`. See its [README](../assets/3d-models/README.md). | `model-layout`, Blender, gltf-transform (`pnpm model`) |
| `src/frontend/` | Viewer app | `pnpm build` |
| `.github/workflows/` | CI | GitHub Actions |

**Research CI** (`research-data.yml`): pytest, `validate --strict`,
`schema --check`, `model-layout --check`, `build`, and a coverage report.

**Frontend CI** (`frontend.yml`): builds the research data, checks that
`src/data/schema.gen.ts` is current, then lint, typecheck, tests, the mesh ↔ data check and build.
The tests load the committed GLB and check it against its layout and the data.
The Phase 2 gate is a test too (`src/gate.test.tsx`): on the real bundle,
under each engine option, every node is found by typing its name in the
search box, and its info panel shows a cited source.
The mesh ↔ data check (`pnpm model:check`, ADR 0005) fails when a mesh has no
node-ID ancestor, a node with `geometry: mesh` has no mesh under the default
options, or an object is named after a `geometry: none` node. A non-default
option without a mesh is allowed (ADR 0002).

**Deploy** (`deploy.yml`, ADR 0003): when `frontend.yml` passes on `main`,
it builds the research data and the app at that commit and publishes
`src/frontend/dist/` to GitHub Pages, at
`https://brianwuu.github.io/freighter-viewer/`. Vite's `base` is
`/freighter-viewer/` for the build and `pnpm preview`; the dev server and the
tests stay at `/`. It can also be run by hand from the Actions tab.

## Development environment

| Tool | Version | Notes |
|---|---|---|
| Python | 3.12 in CI; 3.12 or later locally | Venv in `scripts/data-processing/.venv`. On macOS with Python 3.13 or later, if `import aircraft_research` fails, see the macOS note in [research/pipeline.md](research/pipeline.md#setup). |
| Node | 24 LTS (`.nvmrc`) | Installed with nvm |
| pnpm | pinned in `package.json` | Activated through Corepack |
| Blender | 4.3 or later | Builds the placeholder GLB headless (`pnpm model`); not needed in CI |

Typical loop (more in the [frontend README](../src/frontend/README.md#dev-loop)):

```sh
cd scripts/data-processing && aircraft-research validate --strict && aircraft-research build
cd ../../src/frontend && pnpm dev        # copies data/dist and models into public/, then starts Vite
```

## Extending

- **A new aircraft** is a data task: run `aircraft-research new-aircraft`, add
  its sources and research, then export a GLB whose node names are its IDs. No
  code fork is needed (Phase 5 gate).
- **A backend** (FastAPI with PostgreSQL) is deferred. If static JSON is ever
  outgrown, the same Pydantic models can feed a database load step instead of
  `build`, and the viewer's data layer can switch from files to an API without
  changing the scene.
