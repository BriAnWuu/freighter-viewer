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

The stack and tooling are fixed in ADR 0003; the runtime flow is described in
`docs/architecture.md`.

## Status at plan start (2026-12-09)

| Deliverable | Status |
|---|---|
| Research data | 45 nodes, all `draft` and sourced: 15 systems, 6 subsystems, 23 assemblies, 1 component. Schema 1.1.0. CI runs `validate --strict`. |
| Frontend | `src/frontend/` is empty |
| 3D model | `assets/3d-models/` is empty. Blender is installed (`/Applications/Blender.app`) |
| Hosting | Decided (ADR 0003: GitHub Pages via Actions); not set up |
| Tooling | Node 24 (nvm) and pnpm 10 installed; no `gh` CLI (PRs are opened in the web UI) |

## Decisions needed before or during the work

- [ ] **D1. How the low-poly model is built.** *Owner decision.*
  - **Recommended:** a Blender Python script (`assets/3d-models/build_a330_200f.py`), run headless (`Blender --background --python …`). It places simple low-poly shapes using the sourced dimensions and exports the GLB. It is reproducible and reviewable in git, I can write and run it, and you can refine the result by hand in Blender later.
  - **Alternative:** you model it by hand in Blender. The viewer starts on placeholder shapes until the GLB is ready.
- [ ] **D2. Which nodes must have a mesh.** The gate's "data without a mesh" rule needs a definition, because systems such as `hydraulic-power` are abstract.
  - **Proposal:** a node needs a mesh if it has no children, is an `assembly`, `component` or `part`, and applies under the default options. Systems and subsystems are shown through their descendants' meshes.
  - Nodes without geometry in Phase 1 (internal systems, and the cargo compartments, which are interior and come in Phase 3) are listed in an explicit allowlist checked into the repo. This avoids adding a new schema field now.
  - The Trent 700 children are exempt, as ADR 0002 allows.
- [ ] **D3. Repository visibility for GitHub Pages.** *Owner action.* The repo must be public, or you need a paid GitHub plan, and the Pages source must be set to "GitHub Actions". This is needed only for step 7.

## Plan

### 1. Scaffold the frontend (ADR 0003)
- [ ] `src/frontend/`: Vite + React + TypeScript (`strict`), with `.nvmrc` (Node 24) and `packageManager` (pnpm)
- [ ] ESLint (flat config, typescript-eslint, react-hooks), Prettier, Vitest and Testing Library
- [ ] Folders: `scene/`, `data/`, `ui/`, `state/`
- [ ] `predev`/`prebuild` script: copy `data/dist/*.json` and the compressed GLBs into `public/` (git-ignored)
- [ ] CI workflow `frontend.yml`: install, lint, typecheck, test and build. The build step builds the research data with Python first.

### 2. Data layer
- [ ] Generate Zod from `data/schema/aircraft-bundle.schema.json`, commit it, and add a CI check that it is current
- [ ] Loader: `index.json` → bundle → Zod parse. Reject a bundle with a different schema major version, with a clear error.
- [ ] Option filtering: effective `when`, including conditions inherited from ancestors. Unit tests mirror the Python semantics (`effective_when`).
- [ ] Lookups: nodes by ID, children, and the ancestors of a node, so a click resolves to the nearest node; also sources by ID
- [ ] Zustand store: selected node, hovered node, option selection. Sync the selection and options with the query string.

### 3. Low-poly model (after D1)
- [ ] Geometry for the default configuration (PW4000). Object names equal the node IDs.
- [ ] Main parts:
  - fuselage with the nose-gear fairing
  - wings, stabilizers, pylons and engines (the `-pw4000` children)
  - landing gear
  - cargo doors
  - control surfaces: ailerons, spoilers, slats, flaps, elevators and rudder
- [ ] Placed with the sourced dimensions: length, span, height, wheelbase, track, nose-to-gear distances, engine positions, door sill height
- [ ] Pivots on hinge lines and gear trunnions where it is cheap to do so (CLAUDE.md §5.1)
- [ ] gltf-transform with meshopt compression. Size budget: under 5 MB.

### 4. Viewer
- [ ] R3F canvas with lighting, the GLB loaded, and orbit, zoom and pan
- [ ] Preset cameras: front, side, top, three-quarter, and landing gear close-up
- [ ] Hover and select highlight. A clicked mesh resolves to its node ID, and the selection is shared through the store.
- [ ] Hierarchy tree in sync with the selection. Selecting a system highlights its descendants.
- [ ] Info panel:
  - name, description and function
  - specifications with unit and condition
  - confidence badge (`estimated` shown clearly)
  - citations with locator and a source link
- [ ] Options control (engine). Switching it filters the data and toggles the engine meshes.
- [ ] Dimensions overlay: length, span, height, wheelbase and track, from the aircraft specifications

### 5. Mesh ↔ data check (after D2)
- [ ] Script that reads the GLB's node names and the bundle. It fails on a mesh with no node, and on a required node with no mesh.
- [ ] Unit test for the check, plus a CI step

### 6. Docs
- [ ] `src/frontend/README.md`: dev loop and scripts
- [ ] Update `docs/architecture.md` if the implementation departs from the design
- [ ] ADR only for decisions that differ from ADR 0003, or for D1 and D2 if they turn out to be significant

### 7. Deploy (after D3)
- [ ] `deploy.yml` on pushes to `main`: build the data, build the app, then `upload-pages-artifact` and `deploy-pages`. Vite `base: '/freighter-viewer/'`.
- [ ] Check the live site: deep link with `?node=…&engine=trent-700`, and the GLB loads

### 8. Exit
- [ ] Clicking any mesh shows sourced data. Checked by hand, plus one Playwright smoke test if it is cheap.
- [ ] CI's mesh ↔ data check passes, and fails on a deliberate mismatch
- [ ] Site deployed

## Out of scope (Phase 2 and later)
- Visibility and isolate
- Search and filter
- Relationships UI, sources panel and glossary (Phase 2)
- Exterior and interior views, exploded view, clipping, door animation (Phase 3)
- Trent 700 meshes: optional. The check must allow them to be missing.
- LOD and lazy loading (Phase 5)

## Pivots: if things don't go as planned

| Risk | Signal | Fallback |
|---|---|---|
| Library versions clash (React, R3F, drei majors) | Peer dependency errors or runtime hook errors | Pin to the last versions known to work together; note them in the frontend README |
| Zod generation from the JSON Schema is poor or unmaintained | Generated code fails to compile or loses constraints | Validate with Ajv directly against the committed JSON Schema; hand-write TypeScript types, or generate them with `json-schema-to-typescript` |
| Scripted Blender modelling is too slow or awkward | Script takes more than about two sessions or the shapes look wrong | Build the low-poly GLB from Three.js primitives in a Node script (`GLTFExporter`); refine in Blender later |
| GLB too large | Over the 5 MB budget | Fewer segments; meshopt quantization; drop interior parts |
| Mesh rule (D2) too strict or too loose | Many allowlist entries, or meshes missing unnoticed | Add an explicit `geometry` field to `Node` (schema 1.2.0, additive) |
| Raycasting hits the wrong part (nested meshes, thin surfaces) | Clicks select the parent or nothing | Resolve to the nearest ancestor that is a node; add invisible, slightly larger hit meshes for thin surfaces |
| GitHub Pages not available (private repo) | Deploy job fails or Pages is disabled | Vercel or Cloudflare Pages: same static folder, only the deploy job changes |
| Python step slows CI for the frontend | Builds take several minutes | Cache pip; or build data in one job and pass `data/dist` as an artifact |
| Phase 1 drags | Calendar | Deploy with placeholder geometry first; improve the model afterwards |

## Log

- 2026-12-09: Tracker written. Phase 0 closed (gate passed, PR #5; archived in PR #6). Waiting on D1 (how the model is built) before step 3; steps 1–2 can start now.
