# Freighter Viewer: frontend

The 3D viewer: Vite, React, TypeScript, Three.js with React Three Fiber and
drei. The stack and tooling are set in
[ADR 0003](../../docs/decisions/0003-frontend-stack-and-hosting.md), and the
3D model conventions in
[ADR 0005](../../docs/decisions/0005-3d-model-conventions.md).

## Setup

Requires Node 24 (`.nvmrc`) and pnpm (version pinned in `package.json`
`packageManager`; `corepack enable` provides it).

```sh
nvm use
pnpm install
```

The app reads the compiled research data, so build it first (see
[docs/research/pipeline.md](../../docs/research/pipeline.md)):

```sh
cd ../../scripts/data-processing && aircraft-research build
```

## Scripts

| Script                          | What it does                                                                                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                      | Copies the data and models into `public/`, then starts the dev server                                                                                  |
| `pnpm build`                    | Copies the data and models, typechecks, and builds into `dist/`                                                                                        |
| `pnpm preview`                  | Serves `dist/`                                                                                                                                         |
| `pnpm assets`                   | Only the copy step: `data/dist/*.json` to `public/data/`, `assets/3d-models/**/*.glb` to `public/models/`. Both are git-ignored and rebuilt each time. |
| `pnpm gen:schema`               | Regenerates `src/data/schema.gen.ts` from `data/schema/aircraft-bundle.schema.json`. Run it after the Python schema changes, and commit the result.    |
| `pnpm gen:schema:check`         | Fails if `src/data/schema.gen.ts` is out of date (CI)                                                                                                  |
| `pnpm model`                    | Rebuilds the placeholder GLBs with Blender and gltf-transform; see [assets/3d-models](../../assets/3d-models/README.md). Commit the result.            |
| `pnpm model:check`              | Fails if a mesh in a GLB has no node in the data, or a node that should have a mesh has none (ADR 0005). Needs the compiled research data.             |
| `pnpm lint`                     | ESLint, then Prettier's format check                                                                                                                   |
| `pnpm format`                   | Formats every file with Prettier                                                                                                                       |
| `pnpm typecheck`                | `tsc -b` over the app, the config and `scripts/`                                                                                                       |
| `pnpm test` / `pnpm test:watch` | Vitest, with Testing Library and jsdom                                                                                                                 |

## Dev loop

**Data change** (YAML under `data/`):

```sh
cd ../../scripts/data-processing && aircraft-research validate --strict && aircraft-research build
cd ../../src/frontend && pnpm dev       # or restart it: `pnpm assets` re-copies the bundle
```

**Model change** (`assets/3d-models/<aircraft-id>/geometry.yaml`, or the
layout and build scripts):

```sh
pnpm model          # layout.json, then Blender, then gltf-transform
pnpm model:check    # every mesh has a node, and every mesh node has a mesh
pnpm assets         # copy the new GLB into public/, then reload the page
```

`pnpm model` looks for Blender in `/Applications` on macOS, then on `PATH`;
set `BLENDER` to use another one. Commit `layout.json` and the `.glb` with the
change.

**Before a commit:** `pnpm lint`, `pnpm typecheck`, `pnpm test` and
`pnpm build`, which are what CI runs below.

## Trying it by hand

With `pnpm dev` running, open the URL Vite prints (normally
`http://localhost:5173/`). The query string holds the state, so these links
can be pasted directly:

| URL                                                     | Shows                                                                                                            |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `/?node=a330-200f.nose-gear-fairing`                    | A selected part: highlighted, in the tree and the info panel                                                     |
| `/?node=a330-200f.landing-gear`                         | A system: all of its parts highlighted                                                                           |
| `/?engine=trent-700`                                    | The non-default engine option                                                                                    |
| `/?aircraft=a330-200f`                                  | A given aircraft (the first in `index.json` by default)                                                          |
| `/?isolate=a330-200f.landing-gear`                      | Only that node and its descendants drawn, framed                                                                 |
| `/?explode=a330-200f.nose-landing-gear`                 | That node's parts apart (`explode=a330-200f`: all of it)                                                         |
| `/?section=fuselage-cross:20`                           | A section: preset and metres (`fuselage-cross`, `fuselage-long`, `wing`, `wing-cross`, `engine`, `engine-cross`) |
| `/?section=wing@a330-200f.main-landing-gear-left,slice` | A slice of the left main gear leg, alone (`,bare`: no ghost)                                                     |
| `/?doors=open`                                          | The cargo doors that swing up and out, open                                                                      |
| `/?source=airbus-a330-ac`                               | The Sources tab, with that source open and what cites it                                                         |
| `/?term=bogie`                                          | The Glossary tab, with that term highlighted                                                                     |

`aircraft`, `node`, `isolate`, `explode`, `section`, `doors`, `source` and `term` are
reserved; any other parameter is an option group. Unknown groups and choices
are ignored. Hidden parts and the filter are not written to the URL.

The toolbar under the model has the preset views (3/4, front, side, top,
bottom, landing gear, and inside the main deck and lower deck), Isolate and Show all, Explode, Open doors, the section view, and
the dimensions overlay. Things to
try:

- **Search:** press `/`, type (for example `pitot` or `bogie`), use the arrows
  and Enter; Escape clears it and brings the tree back.
- **Filter:** open Filter under the search box and pick ATA chapters or areas;
  parts outside it fade in 3D.
- **Visibility:** the eye button on a tree row hides a node and its
  descendants; Hide, Isolate and **Zoom to** in the info panel act on the
  selection. Zoom to is the way to find a small antenna or light.
- **Schematic parts:** hydraulic reservoirs, the ram air turbine, the engine
  generators and ground connections are amber symbols at estimated positions;
  their info panel says so. Filter by ATA 21, 24 or 29 to see them through
  the faded skin.
- **Inside:** Main deck or Lower deck puts the camera at the aft end of the
  deck, looking forward. Drag to look around, scroll to walk along the deck,
  right-drag to move; the camera stays inside. The deck's own cargo space is
  not drawn there, so the floor, the skin and the doors can be clicked. Any
  other view takes the camera back out.
- **Doors:** Open doors swings the main deck, forward and aft cargo doors up
  on their hinges, to the angle the AC's door clearance figures draw them at
  (estimated); the holes behind them show the decks.
- **Explode:** select an assembly (a gear leg, the fuselage) or nothing for
  the whole aircraft, press Explode, and drag the slider; the parts stay
  clickable where they move to.
- **Section:** pick a section (fuselage cross-section or lengthwise; wing
  or engine, lengthwise or cross-section) and slide the plane; it snaps to
  landmarks such as the cargo doors and the wing box, and the arrows step
  between them. It cuts the selected assembly, or the preset's own part,
  with what lies inside it, and draws only that; the options above switch to
  a slice of a fixed thickness, or hide the faint ghost of what is cut away.
  Cut faces show in red, the camera turns to face the cut, and clicks reach
  what is behind it.
- **Tabs:** Details (with Related), Sources and Glossary. A citation opens its
  source, a confidence badge opens the explanation of the levels, and an
  underlined word in a description opens its glossary term.

CI runs `gen:schema:check`, `lint`, `typecheck`, `test`, `model:check` and `build` in
`.github/workflows/frontend.yml`. When that passes on `main`,
`.github/workflows/deploy.yml` publishes the build to GitHub Pages. The
build and `pnpm preview` are served under `/freighter-viewer/`, as on Pages;
the dev server stays at `/`.

## Layout

| Folder       | Holds                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `src/scene/` | The R3F canvas, the model, camera presets and the dimensions overlay                                             |
| `src/data/`  | Loading, Zod validation, option filtering, lookups, search, relationships, citations, glossary matching          |
| `src/ui/`    | Tree, search, filter, visibility controls, the Details, Sources and Glossary tabs, and other React UI            |
| `src/state/` | The shared Zustand store, visibility, the filter and the URL mirror                                              |
| `src/model/` | Scene logic without React: node IDs, picking, highlight and dimming, preset views, close-ups and dimension lines |
| `scripts/`   | Build helpers run with Node (TypeScript, run without a compile step)                                             |

Tests that load the A330-200F GLB or bundle (`src/model/`, some of
`src/data/`) skip themselves when `data/dist/` has not been built, so run the
research build first. `pick-coverage.test.ts` checks that every drawn part
can be clicked from at least one preset view; `interior.test.ts` that the
interior views stand inside their deck, walled in all round; `closeUp.test.ts` that every
drawn part is in sight from its Zoom to close-up. `src/gate.test.tsx` is the
Phase 2 gate: every node is found by typing its name in the search box, and
its info panel shows a cited source, under each engine option.

jsdom has no WebGL, so component tests replace the 3D scene with a stub (see
`src/App.test.tsx`).

## Version notes

- **TypeScript is pinned to 6.0** (`~6.0`). typescript-eslint 8.75 supports
  TypeScript below 6.1, and the Vite template's TypeScript 7 is outside that
  range. Move to 7 once typescript-eslint supports it.
- **React stays below 19.4**, the upper bound of `@react-three/fiber` 9's peer
  range.
- **Zod is pinned to 4.6** (`~4.6`). The bundle validator uses
  `z.fromJSONSchema`, which Zod calls semi-experimental. Before a Zod upgrade,
  run `src/data/schema.test.ts`: it checks the validator still rejects what
  the JSON Schema forbids.
