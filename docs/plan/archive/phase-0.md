# Phase 0 tracker: Foundations

> **Archived 2026-12-09.** The gate passed (45/45 nodes sourced, PR #5) and
> Phase 0 is closed. Kept as a record of the plan, pivots and decisions; it is
> no longer updated.

**Gate:** every planned node has an ID, ATA chapter, source and confidence level.
Check with `aircraft-research report --gate` and `aircraft-research validate --strict`.

## Status at plan start (2026-12-07)

| Deliverable | Status |
|---|---|
| Research pipeline, tests, CI | Done: 20 tests pass, 0 validation errors, schema up to date |
| Source register | 4 sources listed, none fetched (11 warnings) |
| ADRs | 0001 only (pipeline, IDs, hierarchy, static JSON); no stack/hosting ADR |
| Hierarchy of about 30 nodes | 18 top-level `planned` nodes |
| Dimensions from Airbus AC | Not started |
| Gate | Fails: 0 of 18 nodes sourced |
| `docs/architecture.md`, `docs/data-model.md` | Missing |

## Plan

### 1. Housekeeping
- [x] `CLAUDE_v0.md` deleted; `CLAUDE_v1.md` merged into `CLAUDE.md` (2026-12-08)
- [x] PR #1 merged `research-pipeline` into `main` (2026-12-08)
- [x] Local venv: macOS keeps re-setting the `hidden` flag on `.venv` files and Python 3.13+ skips hidden `.pth` files. Workaround: run with `PYTHONPATH=scripts/data-processing .venv/bin/python -m aircraft_research …` (see Pivots)

### 2. Obtain sources (blocks everything below)
- [x] Airbus A330 AC: Rev Dec 01/26, fetched, sha256 recorded, 654 pages extracted
- [x] EASA TCDS A.004: Issue 70 (30/10/2026), fetched, sha256 recorded, 116 pages extracted
- [x] FAA-H-8083-31B: downloaded by hand (2023 edition), extracted (1052 pages; 3 without text), url/revision/retrieved/sha256 recorded. Extractor now tolerates pages pypdf cannot parse
- [ ] 747-8 ACAP: deferred to Phase 5
- [x] No warnings for AC and TCDS
- [x] Added `flightglobal-a330-200f-technical-description` (educational) for the nose-gear fairing; AC does not cover it

### 3. Engine choice — *owner decision*
- [x] Decided 2026-12-08: keep both as a user-selectable option, default PW4000 (ADR 0002). Schema 1.1.0 adds `options` and `when`; engine nodes have one child per option

### 4. Grow the hierarchy to about 30 nodes
Candidates chosen to match Phase 1 low-poly meshes (add only if sourceable):
- [x] Nose landing gear; main landing gear left/right
- [x] Nose-gear fairing (A330-200F showcase detail), educational source
- [x] Main-deck cargo door; also fwd, aft and bulk lower deck cargo doors
- [x] Engines left/right; pylons left/right
- [x] Vertical and horizontal stabilizers
- [x] Rudder and elevators added (general-engineering, FAA handbook), with attaches-to relationships to the stabilizers. Total 45 nodes
- [x] Ailerons, spoilers, slats, flaps (grouped)
- [x] Also: APU system (ATA 49), main deck and lower deck cargo compartments. Total 39 nodes

### 5. Source every node and add dimensions
- [x] 13 of 15 systems sourced from AC/TCDS
- [x] Auto flight (22) and indicating/recording (31): drafted from the FAA handbook (generic; A330 specifics open)
- [x] Exterior components: all sourced, with section, page and PDF-page locators
- [x] `aircraft.yaml`: length, span, height (with CG/weight condition), MTOW/MLW/MZFW per weight variant, payload per engine
- [x] Wheelbase 22.18 m and track 10.684 m from §7-2-0 footprint figure; gear specs added (nose-to-gear, wheel spacing, bogie wheelbase, tire size and pressure)
- [x] Source conflicts recorded (payload 64 vs 65 t resolved: depends on engine and weight variant)
- [x] 11 relationships, all source-stated

### 6. Docs and ADRs
- [x] ADR 0002: configuration options; engine default PW4000
- [x] ADR 0003: frontend layout, dev tooling (Node 24, pnpm, Vitest, Zustand, generated Zod), GitHub Pages via Actions (deploy job added in Phase 1)
- [x] ADR 0004: production A330-200F, not P2F
- [x] `docs/architecture.md`
- [x] `docs/data-model.md` (overview; field reference stays in `pipeline.md`)

### 7. Exit
- [x] `report --gate` passes: 45/45 nodes have a source and confidence level (2026-12-09)
- [x] `validate --strict` passes: source completeness warnings now apply only to cited sources (uncited 747 ACAP and FAA entries are placeholders)
- [x] `--strict` added to CI; a test also asserts the repository data has no warnings

## Out of scope (Phase 1)
Frontend scaffold, Blender model, GLB ↔ data cross-check (must allow a non-default option without a mesh yet; viewer needs an options control and `when` filtering).

## Pivots: if things don't go as planned

| Risk | Signal | Fallback |
|---|---|---|
| Airbus AC can't be downloaded by script (login, JS, bot blocking) | `fetch` fails or returns HTML | Download in a browser; `extract --file <pdf>`; set `url` to the landing page and record `sha256` by hand |
| AC is scanned / has no text layer | `extract` gives empty pages | Read pages manually and cite by page; note OCR as a pipeline task (§8) |
| AC has no A330-200F-specific data for a node | `search` finds nothing | Cite EASA TCDS (`regulatory`) or FAA handbook (`general-engineering`); else `estimated` with a `basis` |
| Fewer than ~30 nodes can be sourced | Work list stalls | Gate requires sourced nodes, not 30; ship fewer nodes rather than unsourced ones |
| Sources disagree | Two values for one spec | Manufacturer planning document wins; record the conflict in research notes |
| Engine option unclear | TCDS lists several | Model one, keep powerplant node generic, note the other as a variant |
| Venv `.pth` re-hidden by macOS | `ModuleNotFoundError: aircraft_research` | Use `PYTHONPATH=scripts/data-processing`; or move the venv outside `~/Documents` |
| Phase 0 drags past ~2 weeks | Calendar | Start Phase 1 scaffold in parallel with placeholder meshes; data can follow |

## Log

- 2026-12-07: Plan written. Venv fixed. Starting step 2 (sources).
- 2026-12-07: AC and TCDS fetched and extracted. Hierarchy grown 18 → 39 nodes; 37/39 sourced (59 manufacturer, 3 regulatory, 4 educational facts). Gate blocked on ATA 22 and 31, which need the FAA handbook (manual download). Waiting on owner: engine choice, CLAUDE_v0.md, PR.
- 2026-12-08: Committed Phase 0 data (870e5d1); no git remote or `gh`, so PR not opened yet. Engine kept as a selectable option, default PW4000 (ADR 0002); 43 nodes, 41 sourced.
- 2026-12-08: PR #1 merged. Validator scopes source warnings to cited sources; `validate --strict` passes (0 warnings) and runs in CI. Note: citing the FAA handbook will need its url, revision and retrieval date filled in, or strict CI fails.
- 2026-12-08: Wheelbase and track resolved from AC §7-2-0 (PDF p. 551); 12.61 m in the front view is width over the outer main-gear tires. Remaining: FAA handbook (gate), ADR 0003, architecture and data-model docs.
- 2026-12-08: ADR 0003, architecture.md and data-model.md written. Hosting decided (GitHub Pages) but not set up; needs a public repo or paid plan, and Pages source set to "GitHub Actions". Remaining: FAA handbook (gate); optional ADR 0004.
- 2026-12-09: FAA handbook obtained and extracted. ATA 22 and 31 drafted, elevators and rudder added, control-surface functions cited. **Phase 0 gate passes (45/45).** Only optional ADR 0004 remains; Phase 1 can start.
- 2026-12-09: ADR 0004 written. Phase 0 closed; tracker archived. Next: Phase 1 (viewer MVP, ADR 0003).
