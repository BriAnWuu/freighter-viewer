# ADR 0003: Frontend stack, development environment and static hosting

- Status: accepted
- Date: 2026-12-08

## Context

CLAUDE.md §6.1 already fixes the main technologies: TypeScript, React + Vite,
Three.js with React Three Fiber (R3F) and drei, and static JSON validated by a
schema. Phase 1 must ship a deployed viewer. What is still open is how the
frontend is laid out and built, which tools support it day to day, how the
compiled research data and GLB files reach the browser, and where the site is
hosted. One developer maintains everything, so each choice should be the
smallest one that works and should be easy to replace later.

## Decision

### Layout

- **One Vite app in `src/frontend/`**, with no monorepo or workspace tooling.
  The Python pipeline stays in `scripts/data-processing/`. The two are
  connected only by files: `data/dist/*.json`, `data/schema/` and the GLB
  files.
- Inside the app, code is grouped by layer (CLAUDE.md §6.2):
  - `scene/`: R3F canvas, camera, selection and highlighting
  - `data/`: loading, Zod validation, option filtering, lookups
  - `ui/`: info panel, tree, options control
  - `state/`: the shared store

### Tooling

| Concern | Choice | Why |
|---|---|---|
| Node | Node 24 LTS, pinned in `.nvmrc` | Matches the local install (nvm) and CI (`actions/setup-node` reads `.nvmrc`). |
| Package manager | pnpm, pinned with `packageManager` in `package.json` (via Corepack) | Fast and strict about dependencies; already installed. Commit `pnpm-lock.yaml`. |
| Language | TypeScript in `strict` mode | Data and mesh IDs flow everywhere, and strict types catch mismatches early. |
| Lint and format | ESLint (flat config, typescript-eslint, react-hooks) and Prettier | Standard and well documented. |
| Unit tests | Vitest and Testing Library | Shares Vite's config and transforms. |
| Browser tests | Deferred. Add one Playwright smoke test (load the page, click a mesh, see the panel) once the viewer exists. | Only one end-to-end test is needed for the Phase 1 gate. |
| State | Zustand | Comes from the same maintainers as R3F (pmndrs). It lets the 3D scene and the React UI share selection, visibility and the options selection without passing props between them. |
| Routing | None in the MVP. State that can be shared goes in the query string, e.g. `?aircraft=a330-200f&node=a330-200f.nose-landing-gear&engine=trent-700`. | Deep links work on a static host without a 404 fallback. |
| Data validation | Zod, derived from `data/schema/aircraft-bundle.schema.json`. CI checks the frontend's copy is current, like `schema --check`. | One contract shared with Python (ADR 0001). **Amended in Phase 1 step 2:** no maintained code generator targets Zod 4 (`json-schema-to-zod` was deprecated in March 2026), so the validator is built at load time with Zod's own `z.fromJSONSchema`. The committed, CI-checked artifact is `src/frontend/src/data/schema.gen.ts`: the schema plus TypeScript types from `json-schema-to-typescript`. |

Library versions are not fixed here. The current major versions at scaffold
time are locked by `pnpm-lock.yaml`.

### Data and assets in the browser

- A script run before `dev` and `build` copies `data/dist/*.json` into
  `src/frontend/public/data/`. It also copies the compressed GLB files from
  `assets/3d-models/` into `public/models/`. Both copies are git-ignored and
  regenerated on each run.
- The app first loads `data/index.json`, then the bundle for one aircraft,
  validates it with Zod, and then loads the GLB. A bundle whose
  `schemaVersion` major version differs from the app's is rejected with a
  clear error, rather than rendered incorrectly.
- GLB files are optimized with gltf-transform (meshopt compression) before
  copying. Large assemblies can be lazy-loaded later (CLAUDE.md §5.3).

### Hosting: GitHub Pages, deployed by GitHub Actions

- A `deploy` workflow runs on pushes to `main`. (As built, 2026-12-15: it
  runs when the `frontend` workflow has passed on `main`, or by hand, so a
  commit that fails its checks is never deployed.) It:
  1. builds the research data with Python
  2. builds the app with pnpm
  3. uploads `src/frontend/dist/` with `actions/upload-pages-artifact`
  4. publishes it with `actions/deploy-pages`
- The site is a project page, served at
  `https://<owner>.github.io/freighter-viewer/`. Vite's `base` is set to
  `/freighter-viewer/`.
- Pull requests run the same build and tests but don't deploy.
- One-time manual step: in the repository's Pages settings, set the source to
  "GitHub Actions".

**Why GitHub Pages:** the code, CI and pull requests are already on GitHub. It
is free and needs no extra account. A static site with JSON and GLB files is
exactly what it serves well. The query-string state above avoids its one weak
point for single-page apps, which is returning a 404 on deep links.

**Limits and fallback:**
- GitHub Pages on a private repository needs a paid GitHub plan.
- It has soft limits of about 1 GB per site and 100 GB of bandwidth per month,
  and a hard limit of 100 MB per file.
- It has no preview deploys for pull requests.

If any of these becomes a problem, move to Vercel or Cloudflare Pages. The
build output is the same static folder, so only the deploy job changes.

## Consequences

- Python is required to build the site. CI already installs it, and locally
  `aircraft-research build` runs before `pnpm dev`.
- Hosting can be postponed without blocking anything: the dev environment
  (`pnpm dev` with data copied from `data/dist/`) is complete on its own. The
  deploy workflow is added when Phase 1 has something to show.
- With no router, there is no client-side page navigation. If guided tours
  (Phase 4) need separate pages, add a hash router then; it also works on
  GitHub Pages.
- The generated schema file plus a check in CI means a schema change breaks
  the frontend build instead of failing at runtime.
