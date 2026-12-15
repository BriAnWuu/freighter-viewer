# Phase 1 tracker: Viewer MVP, deployed

> Working plan for Phase 1 (CLAUDE.md §7). Update the checkboxes, the log and
> the pivots as work happens. Move to `archive/` when the gate passes.
> Phase 0 record: [archive/phase-0.md](archive/phase-0.md).

**Gate:** any mesh click shows sourced data; CI fails on a mesh without data or
data without a mesh.

**Scope** (CLAUDE.md §7):
- Vite + React + TS + R3F + drei
- a low-poly GLB whose node names are the node IDs
- orbit, zoom and pan, plus preset cameras
- hover and select highlight
- info panel and hierarchy tree
- dimensions overlay
- static deploy

The stack and tooling are fixed in ADR 0003, and the 3D model conventions in
ADR 0005. The runtime flow is described in `docs/architecture.md`.

## Status at plan start (2026-12-09)

| Deliverable | Status |
|---|---|
| Research data | 45 nodes, all `draft` and sourced: 15 systems, 6 subsystems, 23 assemblies, 1 component. Schema 1.2.0 (1.2.1 since step 2): every node declares `geometry` (23 `mesh`, 22 `none`). CI runs `validate --strict`. |
| Frontend | `src/frontend/` is empty |
| 3D model | No GLB yet. Construction dimensions in `assets/3d-models/a330-200f/geometry.yaml`. Blender is installed (`/Applications/Blender.app`) |
| Hosting | Decided (ADR 0003: GitHub Pages via Actions); not set up |
| Tooling | Node 24 (nvm) and pnpm 10 installed; no `gh` CLI (PRs are opened in the web UI) |

## Problems found while planning (fixed before step 1)

All five are recorded in ADR 0005.

- [x] **P1. Three.js strips `.` from object names.** Tested with three r187:
  `a330-200f.slats` loads as `a330-200fslats`, and duplicates get `_1`. The
  original name survives in `userData.name`, so the viewer reads IDs from
  there and never uses drei's `nodes` map.
- [x] **P2. Nodes with many meshes.** One object is named with the node ID,
  and its meshes hang under it as `<node-id>/<part>`. A hit resolves to the
  nearest ancestor named with a node ID.
- [x] **P3. Which nodes need a mesh (was D2).** The leaf-node rule missed
  the fuselage and the wings and needed 14 allowlist entries. It is replaced
  by a `geometry: mesh | none` field on each node (schema 1.2.0), with a
  warning for researched nodes that don't declare it.
- [x] **P4. Dimensions the model needs but the data lacks.** They are in
  `assets/3d-models/a330-200f/geometry.yaml`, read from the Airbus AC
  §2-2-0 and §2-7-0 with locators. Estimates carry a `basis`, unlabelled
  drawing readings are marked `confirm: true`, and four values are listed
  under `open`.
- [x] **P5. Frame and units.** Metres; glTF +Y up, +Z toward the nose,
  +X to the left; origin on the ground below the nose tip; built level. The
  Trent 700 nacelles are built too, so switching engines never leaves the
  wing bare.

## Decisions needed before or during the work

- [x] **D1. How the low-poly model is built.** *Decided 2026-12-09:* a Blender Python script (`assets/3d-models/build_a330_200f.py`), run headless (`Blender --background --python …`). It reads `geometry.yaml` and the compiled bundle, places simple low-poly shapes following ADR 0005, and exports the GLB. It is reproducible and reviewable in git, and the result can be refined by hand in Blender later. Not chosen: modelling by hand from the start.
- [x] **D2. Which nodes must have a mesh.** Resolved by P3: the `geometry` field.
- [ ] **D3. Repository visibility for GitHub Pages.** *Owner action, deferred to step 5 (2026-12-09).* The repo must be public, or you need a paid GitHub plan, and the Pages source must be set to "GitHub Actions". Until then, work is local only: `pnpm dev` with the data and GLB copied into `public/`.

## Plan

One PR per step. The placeholder model and the deploy come early, so the
naming conventions are tested on a real GLB and a live link exists from the
first viewer PR.

### 1. Scaffold the frontend (ADR 0003)
- [x] `src/frontend/`: Vite + React + TypeScript (`strict`), with `.nvmrc` (Node 24) and `packageManager` (pnpm)
- [x] ESLint (flat config, typescript-eslint, react-hooks), Prettier, Vitest and Testing Library
- [x] Folders: `scene/`, `data/`, `ui/`, `state/`
- [x] Copy script (`pnpm assets`, run by `dev` and `build`): `data/dist/*.json` and the GLBs into `public/` (git-ignored)
- [x] CI workflow `frontend.yml`: install, lint, typecheck, test and build. The build step builds the research data with Python first.

### 2. Data layer
- [x] Pick the Zod generator: check that it is maintained and targets the Zod major we install. Otherwise use the Ajv fallback below. *No maintained generator targets Zod 4; using Zod's own `z.fromJSONSchema` plus `json-schema-to-typescript` (see pivots).*
- [x] Generate from `data/schema/aircraft-bundle.schema.json`, commit it, and add a CI check that it is current. *`src/data/schema.gen.ts` (schema, `SCHEMA_VERSION`, types) by `pnpm gen:schema`; CI runs `pnpm gen:schema:check`.*
- [x] Loader: `index.json` → bundle → Zod parse. Reject a bundle with a different schema major version, with a clear error. *`src/data/loader.ts`: `loadIndex`, `loadAircraft`, `DataLoadError` (`network`, `version`, `invalid`, `not-found`).*
- [x] Option filtering: effective `when`, including conditions inherited from ancestors. Unit tests mirror the Python semantics (`effective_when`). *`src/data/options.ts`: `effectiveWhen`, `isNodeVisible`, `applyOptions`, `defaultSelection`, `resolveSelection`.*
- [x] Lookups: nodes by ID, children, and the ancestors of a node; also sources by ID. *`src/data/lookups.ts`: `buildLookups(bundle)` → `node`, `roots`, `children`, `ancestors`, `source`.*
- [x] Zustand store: selected node, hovered node, option selection. Sync the selection and options with the query string. *`src/state/store.ts` and `src/state/url.ts`; the header shows the load status and an engine drop-down.*

### 3. Placeholder model (Blender script, D1)
- [x] Boxes and cylinders for every `geometry: mesh` node, placed in the ADR 0005 frame from `geometry.yaml` and the bundle. Includes multi-mesh nodes (slats, spoilers and so on) as an ID-named empty with `<id>/<part>` children. *Done 2026-12-11: placement is computed in Python (`aircraft-research model-layout` → committed `layout.json`) and Blender only builds it, with a generic `assets/3d-models/build_placeholder.py` rather than a per-aircraft script. All 24 `mesh` nodes, every one an ID-named empty with parts.*
- [x] Export the GLB, and check in a Vitest test that IDs resolve through `userData.name` and the nearest-ancestor rule. *Done 2026-12-11: `src/model/model.test.ts`, using the resolver step 4 needs (`src/model/nodeId.ts`), written now.*
- [x] gltf-transform with meshopt compression, run as part of the model build so `pnpm assets` copies the compressed GLB *Done 2026-12-11: `pnpm model`; 105 kB → 47 kB.*

### 4. Viewer
- [x] R3F canvas with lighting, the GLB loaded, and orbit, zoom and pan *Done 2026-12-11: `src/scene/AircraftModel.tsx`; framed from the front left on load; a failed model load shows a message and keeps the app.*
- [x] Error boundary around the canvas: without WebGL the canvas throws and, today, unmounts the whole app, header and data included (seen in headless Chrome without a GPU in step 2). Show a message in its place instead. *Done 2026-12-11: `Viewer` wraps the canvas in `ErrorBoundary`; checked in headless Chrome with `--disable-webgl`.*
- [x] ID resolver (ADR 0005): `userData.name`, nearest named ancestor. One function used by hover, click, highlight and the check. *Done 2026-12-11: `resolveNodeId` (step 3) is used by picking (`src/model/pick.ts`) and the highlight; step 6 reuses it.*
- [x] Preset cameras: front, side, top, three-quarter, and landing gear close-up *Done 2026-12-12: `src/model/camera.ts` and `src/scene/useCameraPresets.ts`; a toolbar under the view (`src/ui/ViewPresets.tsx`). Views are fitted to the model's vertices, so they work for any aircraft.*
- [x] Hover and select highlight (emissive tint on cloned materials; outlines can come later). The selection is shared through the store. *Done 2026-12-11: `src/model/highlight.ts`; a selection lights its whole subtree, so selecting a system already lights its assemblies (wanted by the tree item).*
- [x] Hierarchy tree in sync with the selection. Selecting a system highlights its descendants. *Done 2026-12-12: `src/ui/HierarchyTree.tsx` in a sidebar.*
- [x] Info panel:
  - name, description and function
  - specifications with unit and condition
  - confidence badge (`estimated` shown clearly)
  - citations with locator and a source link

  *Done 2026-12-12: `src/ui/InfoPanel.tsx` in a right-hand column. With nothing selected it shows the aircraft and its specifications.*
- [x] Options control (engine). Switching it filters the data and toggles the engine meshes. *The drop-down and the data filtering exist since step 2 (`src/ui/OptionsControl.tsx`); the mesh toggling since step 4 item 1 (`applyNodeVisibility`).*
- [x] Dimensions overlay: length, span, height, wheelbase and track, drawn from the aircraft specifications in the ADR 0005 frame *Done 2026-12-14: `src/model/dimensions.ts` and `src/scene/DimensionsOverlay.tsx`, with a Dimensions button beside the views.*

### 5. Deploy (decide D3 first)
- [ ] `deploy.yml` on pushes to `main`: build the data, build the app, then `upload-pages-artifact` and `deploy-pages`. Vite `base: '/freighter-viewer/'`.
- [ ] Check the live site: deep link with `?node=…&engine=trent-700`, and the GLB loads

### 6. Mesh ↔ data check (ADR 0005)
- [x] Script that reads the GLB and the bundle. It fails when:
  - an object has no node-ID ancestor
  - a `mesh` node in the default configuration has no object
  - an object is named after a `none` node

  *Done 2026-12-14: `src/frontend/scripts/check-model.ts`, run with `pnpm model:check`.*
- [x] Unit test for the check, plus a CI step *Done 2026-12-14: `scripts/check-model.test.ts`, and a step in `frontend.yml`.*

### 7. Refine the model
Same pipeline as step 3 (`geometry.yaml` → `layout.json` → Blender → GLB), with smoother shape types added to `shapes.py`. One item per branch. Each item ends with `pnpm model`, `pnpm model:check` and a look at every preset view. Pivots go on hinge lines and gear trunnions where it is cheap (CLAUDE.md §5.1).

- [x] **7.1 Readings.** Put the AC values below into `geometry.yaml`; close the `open` items and `confirm: true` flags. *Done 2026-12-14. The placeholder already uses them where its simple shapes can; the rest (winglets, fairings, nacelle sections, tailplane tip height) wait for 7.2–7.5.*
- [x] **7.2 Fuselage.** New `loft` shape (a skin through cross-section rings), smooth shading, shaped nose and tail cone, belly fairing (a part of `fuselage`), and the nose-gear fairing, which is the showcase detail (CLAUDE.md §5.1). *Done 2026-12-14: outlines in `geometry.yaml` under `profiles`.*
- [x] **7.3 Wings.** Aerofoil section, trailing-edge kink, winglets, flap-track fairings. Slats, flaps, ailerons and spoilers fitted to the new surface. *Done 2026-12-14. The flap-track fairings are part of the `wings` node.*
- [x] **7.4 Tail.** Aerofoil sections, dorsal fillet, tailplane dihedral, elevators and rudder. *Done 2026-12-14.*
- [x] **7.5 Engines and pylons.** A separate nacelle for the PW4000 and the Trent 700, open intakes with a fan face, shaped pylons. *Done 2026-12-14.*
- [x] **7.6 Landing gear.** Struts, axles, bogie beams and rounded tyres. *Done 2026-12-14.*
- [x] **7.7 Cargo doors.** Panels that follow the fuselage curve, with pivots on the hinge lines (wanted for the Phase 3 door animation). *Done 2026-12-14.*
- [x] **7.7a Fuselage width.** In the data and the dimensions overlay (added 2026-12-14 at the owner's request). *Done 2026-12-14.*
- [x] **7.7b Crew doors and windows.** Doors 1L and 1R, the cockpit windows and the small cabin windows, as parts with sourced data (added 2026-12-14; nothing had planned them). *Done 2026-12-14.*
- [x] **7.8 Final check.** Under 5 MB after compression (48 kB at the start of step 7); parts easy to pick; compare the side, front and top views with the AC drawings by eye. *Done 2026-12-14. The GLB is 412 kB. `pick-coverage.test.ts` aims rays along every preset direction at each drawn part, for both engines, and finds all 26 clickable from at least one view; the bulk cargo door only from below, and the right-side parts from the front, top or bottom. The side, front and top views match AC §2-2-0 (PDF pp. 71–72) by eye; no differences worth a change.*

**AC readings for 7.1** (read from the drawings 2026-12-14; PDF pages of the Dec 01/26 revision)

| Item | Reading | Where | Placeholder before 7.1 |
|---|---|---|---|
| Overall length | Ends at the fin tip trailing edge: 47.09 + 8.63 + 3.1 = 58.82 m. A separate 57.51 m dimension appears to end at the tail cone. | p. 71 | The tail cone is about 1.3 m too long |
| Fin root chord | 8.58 m | p. 71 | Replaces the 9.5 m guess |
| Wing tip and winglet | W2 = 7.46 m and W1 = 8.88 m above the ground, taken to be the winglet's base and top | p. 76 | The tip is about 1 m too low (6.4 m), and there are no winglets |
| Fuselage height above ground | Crown 7.87 m forward (F3) and 8.06 m aft (F4); keel 2.26 m forward (F1) | p. 76 | The keel is at 2.51 m, about 0.25 m too high at the front |
| Fairings | Belly fairing 1.89 m (BF1) and nose-gear fairing 2.06 m (BF2) above the ground | p. 76 | Replaces the fairing-depth guess |
| Lower-deck sills | Forward 2.93 m (C1), aft 3.15 m (C2), bulk 3.25 m (C3) | p. 76 | Replaces the sill guess |
| Lower-deck door openings | Forward 1.70 m and aft 1.68 m high; bulk 0.95 m wide and 1.07 m along the skin | pp. 129, 132, 134 | Confirms or replaces the placeholders |
| Nacelle, PW4000 | 6.17 m long, 3.16 m maximum width, with six sections | p. 206 | Replaces the shared 7.2 × 3.3 m nacelle |
| Nacelle, Trent 700 | 7.32 m long, 3.2 m high, 3.08 m wide, 1.89 m at the exhaust | p. 210 | Same |
| Flap-track fairings | 7.46, 10.88, 14.21 and 17.65 m from the centreline | p. 72 | New detail |

- The `confirm: true` readings all match their drawings: wing root chord, fin root and tip, tailplane root, main deck door width and height, aft door width.
- **The AC disagrees with itself** on the aft door centre: 39.03 m (p. 122) and 38.98 m (p. 132). Keep 39.03 m: it fits the bulk door's position and the 1.11 m gap between the two doors (p. 134).
- **Attitude.** The crown heights differ front to back because the aircraft sits slightly nose-down (about 0.3° from F3 and F4). The model stays level (ADR 0005), so no single keel height fits both ends. *Decided 2026-12-14 (owner): stay level.* The model uses the mean crown height, 7.97 m, which puts the keel at 2.33 m. The doors and fuselage are then within about 0.1 m, and the fin tip is about 0.2 m below the 16.95 m height line.
- The AC does not dimension the A330-200F's fuselage width, but Airbus's A330-200F web page gives 5.64 m (`airbus-a330-200f-web`, found 2026-12-14), so it is no longer an estimate.
- Row F2 (2.37 m) of the ground-clearance table is not used: it is drawn under the upswept tail, where the keel is higher than that.

### 8. Docs and exit
- [x] `src/frontend/README.md`: dev loop and scripts *Done 2026-12-14: added the data and model loops, links to try by hand, and which tests need the research build; the scripts table was already there.*
- [x] Update `docs/architecture.md` if the implementation departs from the design *Done 2026-12-14. One departure: the viewer does not read `modelObjects` (no node uses it). Also recorded: picking skips hidden objects, the URL mirrors the selection, and the preset views and dimension lines are computed from the model and data.*
- [x] Clicking any mesh shows sourced data. Checked by hand, plus one Playwright smoke test if it is cheap. *Done 2026-12-14. A scripted sweep of clicks over the six preset views in headless Chrome reached all 28 mesh nodes (the Trent 700 pair with `?engine=trent-700`). Each showed its name, a confidence level and at least one citation, and every specification shown was cited (estimated values show their basis). No Playwright test: it would add a browser download to CI and WebGL through SwiftShader, while `pick-coverage.test.ts` and `model:check` already cover picking and the mesh ↔ data match. Revisit if the UI grows (Phase 2).*
- [x] CI's mesh ↔ data check passes, and fails on a deliberate mismatch *Done 2026-12-14, locally, with the commands CI runs (`validate --strict`, `build`, `pnpm model:check`). Renaming `crew-door-right` in the data failed with its two meshes without data and the renamed node without a mesh; setting the nose-gear fairing to `geometry: none` failed with an object named after a `none` node. Data validation passed both times, so `model:check` is the check that catches them. The data was restored; nothing broken was committed.*
- [ ] Site deployed

## Out of scope (Phase 2 and later)
- Visibility and isolate
- Search and filter
- Relationships UI, sources panel and glossary (Phase 2)
- Exterior and interior views, exploded view, clipping, door animation (Phase 3)
- Cargo compartment geometry (Phase 3; `geometry: none` until then)
- LOD and lazy loading (Phase 5)
- Antennas, probes and exterior lights (Phase 2): the AC locates antennas and probes, pitot probes included, in §2-11-0 (PDF pp. 192–198) and the exterior lights in §2-10-0 (from PDF p. 165). Each needs a node with sourced data; lights would add ATA 33, which CLAUDE.md §3.3 does not list yet. Decided 2026-12-14: none is needed for the Phase 1 gate, and most are under 30 cm.

## Pivots: if things don't go as planned

| Risk | Signal | Fallback |
|---|---|---|
| Library versions clash (React, R3F, drei majors) | Peer dependency errors or runtime hook errors | Pin to the last versions known to work together; note them in the frontend README. Already pinned: TypeScript ~6.0 (typescript-eslint), React <19.4 (R3F 9). |
| Zod generation from the JSON Schema is poor or unmaintained | Generated code fails to compile or loses constraints | **Hit in step 2:** `json-schema-to-zod` is deprecated, and no maintained generator targets Zod 4. Now: Zod's `z.fromJSONSchema` at load time, with types from `json-schema-to-typescript`. If `fromJSONSchema` (semi-experimental) regresses, as caught by `schema.test.ts`: validate with Ajv against the same schema, keeping the generated types. |
| Scripted Blender modelling is too slow or awkward | Script takes more than about two sessions or the shapes look wrong | Build the low-poly GLB from Three.js primitives in a Node script (`GLTFExporter`); refine in Blender later. *Step 3: not needed. Since `layout.json` holds every shape, the fallback would only replace `build_placeholder.py`.* |
| GLB too large | Over the 5 MB budget | Fewer segments; meshopt quantization; drop interior parts |
| A future three.js stops keeping `userData.name` | The ID-resolution test fails after an upgrade | Have the exporter also write the ID to a custom property (glTF `extras.nodeId`, which lands in `userData`) and read that first |
| Raycasting hits the wrong part (thin surfaces) | Clicks select nothing or the part behind | Add invisible, slightly larger hit meshes under the same ID-named object |
| `geometry.yaml` readings turn out wrong | A part visibly misplaced against the AC drawings | Fix the value; the model is rebuilt from the file, so no hand edits are lost |
| GitHub Pages not available (private repo) | Deploy job fails or Pages is disabled | Vercel or Cloudflare Pages: same static folder, only the deploy job changes |
| Python step slows CI for the frontend | Builds take several minutes | Cache pip; or build data in one job and pass `data/dist` as an artifact |
| Phase 1 drags | Calendar | The placeholder model is already deployed (steps 3 and 5); refine the model afterwards |

## Log

- 2026-12-09: Tracker written. Phase 0 closed (gate passed, PR #5; archived in PR #6). Waiting on D1 (how the model is built) before step 3; steps 1–2 can start now.
- 2026-12-09: Planning found five problems (P1–P5) and fixed them before step 1: ADR 0005 (model conventions), schema 1.2.0 with `geometry` on all 45 nodes, and `assets/3d-models/a330-200f/geometry.yaml` from AC §2-2-0 and §2-7-0. D2 resolved. Steps reordered so the placeholder model and the deploy come before the mesh check and the refined model.
- 2026-12-09: D1 decided: Blender + Python script, run headless. D3 deferred to step 5; steps 1–4 are local development only.
- 2026-12-09: Step 1 done. Vite 8 + React 19.3 + R3F 9 / drei 10 / three r187; ESLint 10 with typescript-eslint, Prettier, Vitest 5. The Vite template now ships oxlint and TypeScript 7; kept ESLint per ADR 0003 and pinned TypeScript to ~6.0, the newest typescript-eslint supports (owner's choice). The copy step is an explicit `pnpm assets` called by `dev` and `build`, rather than `predev`/`prebuild` hooks, so the step is visible in each script and can be run alone. Bundle is about 1.16 MB (316 kB gzipped), mostly three.js; the warning limit is raised to 1.5 MB until Phase 5.
- 2026-12-10: Step 2 items 1–2 done. `json-schema-to-zod` is deprecated (March 2026), and no other maintained generator writes Zod 4 code; the npm alternatives convert at runtime. Took Zod's own `z.fromJSONSchema` (semi-experimental, so zod is pinned to ~4.6 and `schema.test.ts` checks rejections) and `json-schema-to-typescript` 16 for types; the committed artifact is `src/data/schema.gen.ts`. ADR 0003 amended. Testing the validator found two gaps in the JSON Schema itself, fixed in schema 1.2.1 (no data change): defaulted fields were optional although the bundle always writes them, and `when` allowed keys that were not kebab-case (`patternProperties` without `additionalProperties: false`). Zod fills in a JSON Schema `default` for a missing field rather than rejecting it; harmless, since the parsed bundle still matches the types.
- 2026-12-11: Step 2 item 3 done: `src/data/loader.ts`. The schema major version is checked before the Zod parse, so a bundle from another major version reports that rather than a list of schema errors. The index is fetched with `cache: 'no-cache'`; the bundle URL carries `?v=<contentHash>`, and the loader also rejects a bundle whose aircraft ID or content hash disagrees with the index (a partial deploy). `index.json` is not in the JSON Schema, so its small shape is declared in Zod in the loader. A newer-minor bundle fails as `invalid` because the schema forbids unknown keys; noted in `data-model.md` (the app and the data ship from one commit). Checked by hand against `pnpm dev`; the UI does not call the loader until the store (item 6).
- 2026-12-11: Step 2 item 4 done: `src/data/options.ts`. `effectiveWhen` is a line-for-line port of `effective_when` (the nearest value wins; the first contradiction is reported; stops at a missing parent or a cycle), and the tests repeat the Python cases. `applyOptions(bundle, selection)` returns a bundle of the same type with only the visible nodes and the specifications and relationships that apply, so the lookups (item 5) and the UI work on one configuration at a time. `resolveSelection` takes query-string values and ignores unknown groups and choices, so an old link still opens a valid configuration. A one-off cross-check against Python on the A330-200F gave identical effective conditions for all 45 nodes; only the 4 engine-variant nodes carry conditions and none has children yet, so inheritance is covered by the fixture tests, not the real data.
- 2026-12-11: Step 2 item 5 done: `src/data/lookups.ts`. `buildLookups` indexes one configured bundle (the output of `applyOptions`) once, so the lookups follow the option selection without knowing about options; rebuild when the selection changes. Roots and children keep bundle order (the authored order, not alphabetical). A node whose parent is missing is listed as a root so it stays reachable; `ancestors` stops at a cycle. Both cases are rejected by the validator. On the A330-200F: every node is reached once from the roots, and every cited source resolves.
- 2026-12-11: Step 2 item 6 done; step 2 complete. `src/state/store.ts` is a vanilla Zustand store (with `useViewer` for components) holding the load status, the bundle, the options, lookups over the configured bundle, and the selected and hovered IDs. Selecting or hovering an ID that is not shown clears it. Switching an option rebuilds the lookups and moves a selection that would be hidden to its nearest shown ancestor (`engine-left-trent-700` → `engine-left`). A slower, older load cannot overwrite a newer one. `src/state/url.ts` reads `?aircraft=&node=&<group>=` on start and mirrors the state back with `replaceState` (no history entries per click); options are written only when not the default, and invalid values are dropped from the URL. Connected once in `main.tsx`, outside React, so StrictMode does not load twice. The header shows loading, the error message, or the aircraft name, plus the engine drop-down. Checked in headless Chrome over the DevTools protocol: deep links, the option switch, cleanup of invalid values and an unknown aircraft all behave. Found there: the canvas crashes the whole app without WebGL (added to step 4) and three r187 logs a `THREE.Clock` deprecation from R3F (upstream, harmless). Zod 4 and its JSON Schema converter add about 156 kB (43 kB gzipped); the bundle is 1.31 MB, under the 1.5 MB warning limit. Testing Library cleanup is now explicit in `src/test/setup.ts`, as Vitest globals are off.
- 2026-12-11: Step 3 done: the placeholder model. `aircraft-research model-layout` reads `geometry.yaml` and the research data and writes `assets/3d-models/a330-200f/layout.json`, with every object, origin and shape (boxes, cylinders and flat panels) in the ADR 0005 frame. It also records which dimensions, specifications and proportions it used. The Blender script only builds that file, through a standard-library `shapes.py` that the tests share; `pnpm model` then compresses the result with meshopt. The GLB is committed (CI has no Blender) and rebuilds byte-identically. Staleness is checked in two links: `model-layout --check` (research CI) for the layout, and the layout's hash, stored in the GLB's scene extras, compared by a frontend test. `geometry.yaml` is now checked (evidence rules, known sources and keys; ADR 0005 amended). It gained door sides (AC §2-7-0 sheet 1: main deck door left, lower deck doors right), tyre sizes from the A330-200F footprint table (§7-2-0), and estimated placeholders (keel height derived from overall height, lower deck door heights, bulk door size). Visual proportions, such as the control-surface spans (one panel per side, not the real count), are kept in a separate `proportions` section. The layout cross-checks the data: wheelbase against both gears' nose-to-gear, outer gear width against track, axle spacing and tyre width (0.529 m against the 0.53 m tyre), and fin height against overall height. A tilted tail cone made the model 6.6 cm too long; caught by a test and fixed. Gltf-transform's dedup shares identical meshes (for example the four engine nacelles relative to their origins), and its quantization scales only the leaf part meshes, so the ID objects keep their pivots. Blender 4.3 cannot import meshopt GLBs; use `pnpm model -- --blend` to open the model in Blender.
- 2026-12-11: Step 4 item 1 done: the GLB in the canvas. It loads with three's own GLTFLoader and meshopt decoder through R3F's `useLoader`, not drei's `useGLTF`: the app then uses the loader the model tests check (drei uses three-stdlib's copy, which also keeps `userData.name`), and drei's default Draco decoder, fetched from a Google CDN, is never configured. Objects of nodes outside the current options are hidden (`applyNodeVisibility`), so the engine drop-down now switches the engine meshes too; that completes the options control item. The camera frames the visible model from the front left once per load, then belongs to the user; orbit stops just above the ground. A missing or broken model file is caught by `ErrorBoundary` inside the canvas and reported over the view, while the header and data stay. Checked in headless Chrome (SwiftShader) over the DevTools protocol: default and `?engine=trent-700` render, the drop-down updates the URL, and a blocked GLB request shows the message. The model URL has no cache-busting hash yet (GitHub Pages caches for 10 minutes); revisit with the deploy (step 5). The bundle grew by 80 kB to 1.39 MB, close to the 1.5 MB warning limit.
- 2026-12-11: Step 4 item 2 done: the error boundary around the canvas. R3F's `Canvas` rethrows a renderer failure while rendering, so `Viewer` now puts `ErrorBoundary` around an inner `Scene`. Without WebGL, a message takes the canvas's place, and the header, engine control and data stay usable. Two boundaries now: this outer one for WebGL, and the inner one from item 1 for the model file. A component test mocks `Canvas` to throw as R3F does. Checked in headless Chrome: with `--disable-webgl` the message shows and the header keeps the aircraft name and the engine drop-down; with SwiftShader the model renders as before.
- 2026-12-11: Step 4 items 3 and 5 done together: picking and the highlight. One pointer handler on the model root reads every hit (`e.intersections`) and resolves the nearest drawn one with `resolveNodeId` (`pickNodeId`). three's raycaster also hits hidden objects, and the hidden engine variant sits where the shown one is, so hits under a hidden ancestor are skipped. Hover and click write to the store; the highlight follows the store, so a `?node=` deep link lights up on load and the tree (item 6) will drive it the same way. Each mesh gets its own copy of its material once (`ownMaterials`), because the GLB shares five materials across all meshes; selected and hovered nodes get an emissive tint over their whole subtree (`lookups.subtree`, new), so selecting the fuselage lights the fairing, and selecting the landing-gear system lights all three gears. A press that moves more than 5 px is an orbit or pan, not a click, and a right click never clears the selection; a click on empty space does. The cursor uses drei's `useCursor` (React's lint forbids mutating the canvas from a hook value). Tests pick on the real GLB with a `Raycaster` (the drawn engine variant, a wing part, the fairing nested in the fuselage) and check the highlight levels. Checked in headless Chrome with synthetic mouse input: hover cursor, click selects and updates the URL, an orbit drag keeps the selection, an empty click clears it, and the landing-gear deep link tints the gear. While testing, a `pnpm dev` left running on port 5173 blocked a second dev server through Vite's command lock; ran mine with `--bypass-lock` on another port rather than stop it.
- 2026-12-12: Step 4 item 6 done: the hierarchy tree, in a sidebar beside the 3D view. It is built from the lookups, so it shows the current configuration (the other engine variant drops out when the option changes). A click on a row selects the node; hovering or focusing a row sets the hover, which the 3D highlight shows, so the tree also works as a "where is this part" tool; selecting a system lights its assemblies through the subtree highlight from item 5. Open state needs no effect: a node the user has not toggled is open when it is an ancestor of the selection, so a selection from the 3D view or a link is always visible, and the selected row scrolls into view. Rows are buttons in nested lists with `aria-expanded` on the toggles and `aria-current` on the selection; the full ARIA tree pattern (arrow-key navigation) is left for later rather than claimed half-done. Checked in headless Chrome: `?node=a330-200f.engine-left-pw4000` opens Powerplant and Engine, left and tints the engine; clicking Landing gear selects it and updates the URL.
- 2026-12-12: Step 4 item 7 done: the info panel (`src/ui/InfoPanel.tsx`, display rules in `src/ui/format.ts`), in a third column to the right of the view. A selected node shows its place in the hierarchy (each step selects that ancestor; the first clears the selection), name, kind, ATA chapter, zone and research status, its own evidence, description, function and specifications. Each specification shows its value and unit, condition, notes, confidence badge and citations. With nothing selected the panel shows the aircraft: summary and its specifications for the chosen engine (13 of 14), so the dimensions and weights are visible before any click. Confidence badges: manufacturer and regulatory in green, educational and general engineering in blue; `estimated` is amber with a border and a "≈" mark, and its basis is shown as "Basis of estimate". A node with no confidence (a `planned` node) shows "Not yet sourced"; missing description, function or specifications are said to be missing rather than left blank. A citation links the source title to the register's URL (new tab), followed by the locator and note. Numbers are grouped (233,000 kg) and keep their recorded decimals; `deg` is written as °. The current data has no estimated node or specification, so that style is covered by the tests only. Checked in headless Chrome: a mesh click (fuselage), a deep link (`?node=a330-200f.nose-landing-gear`) and no selection each show the right details.
- 2026-12-12: Step 4 item 4 done: preset cameras. Five views (three-quarter, front, side, top, landing gear) in a toolbar at the bottom of the 3D view. Each view is a direction only: `fitView` places the camera at the closest distance that keeps every visible vertex inside the view, for the camera's field of view and the canvas's aspect, with a margin per view. So the views follow the model and the window, and need nothing per aircraft. The landing gear view frames the meshes of `<aircraft-id>.landing-gear` and its descendants (shared slug), and the button is off when an aircraft has no such node. Its direction is low from the rear left: from the front, the wing-mounted engine hides the main gear. The side view is from the left, the main deck cargo door side. The top view has the nose up the screen. The level views sit just above the orbit limit (0.495π), which would otherwise clamp them. A preset asked for through the store (`showView`, numbered so the same button works twice) moves the camera in a 0.7 s eased flight, at once with `prefers-reduced-motion`; grabbing the view ends the flight. The load framing is now the three-quarter preset (fitted to the whole model, slightly wider than the earlier 0.6 bounding-sphere rule, which clipped a wingtip), and `overviewOf` is gone. A test with the real model projects each view through a three.js camera and checks that the framed subject reaches the margin and stays inside it. Checked in headless Chrome: every view, and a drag during a flight.
- 2026-12-14: Step 4 item 9 done; step 4 complete. The dimensions overlay draws overall length, wingspan, height, wheelbase and track as dimension lines, off by default, with a button beside the preset views. Each measured length is the aircraft specification (metres or millimetres; anything else is left out); the mesh only decides where lines and extension lines are put. The wheelbase and track are placed with the nose gear's `nose-to-gear`, and are left out without it. Labels show the value and its condition (height: at maximum ramp weight, forward CG) and mark an estimate with "≈"; sources are in the info panel with nothing selected. Lines are drawn over the model and stay on from every angle: hiding a line seen nearly end-on was tried, but dimensions then vanished while orbiting (owner's feedback). End-on, a line shrinks to almost nothing and its label carries the value. With the overlay on, the whole-aircraft views stand back to fit the lines and labels. In perspective, a line nearer the camera than the aircraft looks longer than it (length and wingspan from the top). The overlay state is not in the URL. Bundle 1.43 MB, close to the 1.5 MB warning limit. Checked in headless Chrome in all five views.
- 2026-12-14: Fixed: the whole page scrolled past the app when the info panel was taller than the window (worst with nothing selected: 2201 px in an 850 px window). The badges' screen-reader text (`.visually-hidden`, `position: absolute`) had no positioned ancestor, so it was laid out against the page instead of the scrolling panel. Both scrolling columns are now `position: relative`. Measured in headless Chrome before and after; jsdom has no layout, so no unit test covers it.
- 2026-12-14: The belly can be seen (owner's request). The floor grid is drawn 12 m below the wheels (`FLOOR_DROP` in `Viewer.tsx`), so the aircraft stands clear of it, and the orbit limit at the horizon (`maxPolarAngle`) is gone, so the camera can go right underneath. The floor moves rather than the model: the ADR 0005 frame (y = 0 at the ground under the wheels) still holds for dimensions, views and picking. The grid is one-sided and disappears from below. A light from below makes the underside readable. Checked in headless Chrome, including selecting the fuselage from underneath.
- 2026-12-14: Added a Bottom view beside Top (owner's request), straight up at the belly with the nose up the screen, as in the top view (so left and right swap sides). Flights between views now swing around the target the short way (`viewBetween`) instead of moving in a straight line, which from top to bottom went through the aircraft.
- 2026-12-14: The dimensions overlay's extension lines (aircraft to measured line) are dotted, to set them apart from the measured lines (owner's request).
- 2026-12-14: Step 6 item 1: `pnpm model:check` compares each GLB with its bundle. It loads the model with three's GLTFLoader and reuses `resolveNodeId` and `applyOptions`, so it matches meshes to nodes as the viewer does. Slightly stricter than ADR 0005 §3: an ID-named object with no mesh of its own counts as missing, because nothing could be clicked. An aircraft with data but no GLB, or the reverse, also fails.
- 2026-12-14: Step 6 item 2: unit tests for each rule of the check, and `pnpm model:check` runs in `frontend.yml` after the tests. Step 6 is complete.
- 2026-12-14: Planned step 7. Read the AC drawings for every `open` and `confirm: true` item in `geometry.yaml` (table in step 7) and split the work into 7.1–7.8. Main errors found in the placeholder: tail cone too long, wing tips too low with no winglets, and one nacelle size for both engines.
- 2026-12-14: Step 7.1: the readings are in `geometry.yaml`, with no `open` items or `confirm` flags left, and the model is rebuilt from them. The tail cone ends at 57.51 m, the wing tips are at 7.46 m, the two engine types have their own nacelle sizes, and the lower doors use their sourced sills and openings. The wing's height now comes from its tip height instead of an estimated dihedral. New check: the fin tip trailing edge must end at `overall-length`. The PW4000 nacelle looks like a plain cone until 7.5, because the placeholder tapers straight from the intake to its 1.0 m nozzle.
- 2026-12-14: Step 7.2: the fuselage, belly fairing and nose-gear fairing are smooth skins (`loft` in `shapes.py`) through outlines measured from the AC drawings. The outlines are estimates, kept in a new `profiles` section of `geometry.yaml`; the build checks them against the sourced length, height and ground clearances. Where the drawings hide the outline (the keel behind the nose-gear fairing, most of the belly fairing's width), it is interpolated or judged by eye, as their `basis` says. The GLB is 91 kB.
- 2026-12-14: Step 7.3: the wings have an aerofoil section, the trailing-edge kink, winglets and flap-track fairings (new `foil` shape). The planform and every control surface panel (7 slats, 6 spoilers, 2 flaps and 2 ailerons per side) are measured from the AC plan view and kept under `profiles`. Thickness and section are estimates: the AC gives neither. The AC's front view draws the wing tip about 1 m lower than its ground clearance table; the model uses the table (7.46 m). Panels lie 3.5 cm proud of an uncut wing, so moving them later will need cut-outs. The GLB is 204 kB.
- 2026-12-14: Step 7.4: the fin has its dorsal fillet, and the tailplane its rounded tips and upward slope (about 5.6°, judged from the front view, ending at the sourced 7.85 m). The elevators and rudder follow hinge lines measured from the AC views. All of them use the wing's `foil` shape, so the flat `slab` panels are gone from `shapes.py`. The build checks the outlines against the sourced fin dimensions and the tailplane's span, tip and height. Thicknesses are estimates. The GLB is 216 kB.
- 2026-12-14: Step 7.5: the PW4000 has a short fan cowl with its core behind it, and the Trent 700 one long cowl. Both have an open, raked intake with a fan and spinner, and a hollow nozzle with a plug. The build checks the outlines against the sourced lengths, heights, exhaust diameters and sections. The pylon outline is measured from the AC views and shared by both engines. Fan depth and blade count are placeholders, and the Trent 700's flattened bottom is not modelled. New `revolve` and `fan` shapes; a part can now have its own material. The GLB is 276 kB.
- 2026-12-14: Step 7.6: tyres have rounded shoulders and dished wheels, with rim diameters from the tyre size designations. The main gear has a stepped strut, side brace, lock link, bogie beam and two axles; the nose gear a strut, V brace, torque link and axle. Struts and braces are measured from the AC's side and front views to about 0.1 m; rod thicknesses are judged by eye. Gear doors, brakes and the main gear's torque links are left out. `revolve` can now turn around any axis. The GLB is 326 kB.
- 2026-12-14: Step 7.7: the four cargo doors follow the fuselage skin, with rounded corners, and each node's origin is the middle of its top edge. The AC sections show all four hinged there: the main deck, forward and aft doors open outward, the bulk door inward. The main deck door's top edge is now 0.1 m below the crown, measured from the side view; its sourced 2.58 m is the clear opening, not the panel. The bulk door's height is now measured along the skin, as sourced. Not modelled: the openings behind the doors, and the slight slope of the aft doors' lower edges. New `shell` shape; `box` is still in `shapes.py` but unused by the layout. The GLB is 348 kB.
- 2026-12-14: Step 7.7a: `fuselage-width` (5.64 m) is a specification of the fuselage, cited to Airbus's A330-200F web page, and the dimensions overlay draws it above the body, with the label to the side. The model's shape is unchanged. Planned 7.7b, crew doors and windows, before the final check.
- 2026-12-14: Step 7.7b: four new nodes with meshes: crew doors 1L and 1R, the cockpit windows and the cabin windows (28 mesh nodes now). The crew doors' position, sill height and clear opening are sourced from the AC. The window outlines are measured from its views, and labelled as estimates in `geometry.yaml`; the AC draws five cabin windows per side (three in its side views, the last two only in the perspective view on PDF p. 143) but does not name or dimension them; the last two are placed to about 1 m. The crew doors open out and forward, so their origin is the front edge; the real hinge arm is not modelled. The GLB is 398 kB.
- 2026-12-14: Step 7.8, final check. The GLB is 412 kB. A new test confirms that every drawn part can be clicked from at least one preset view, with either engine. The side, front and top views match the AC's general dimensions drawings by eye. Antennas, probes and exterior lights are deferred to Phase 2, with their AC pages noted under Out of scope.
- 2026-12-14: Step 8 docs. The frontend README gains the dev loop and links to try by hand; `docs/architecture.md` now describes the viewer as built; the root README points to the viewer. Still open in step 8: the click check by hand, the deliberate CI mismatch, and the deploy (step 5).
- 2026-12-14: Step 8 checks. A click sweep of the running app reached all 28 mesh nodes, each with sourced data; `model:check` failed on two deliberate mismatches and passed once they were undone. Playwright was not added. Only the deploy (step 5) is left in Phase 1.
