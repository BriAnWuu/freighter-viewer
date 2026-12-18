# Phase 2 tracker: Data depth

> **Archived 2026-12-18.** The gate passed: every node can be found by search,
> with its source shown, by test (`src/gate.test.tsx`) and on the live site
> (step 8). Kept as a record of the plan, pivots and decisions; it is no
> longer updated. Earlier phases: [phase-0.md](phase-0.md),
> [phase-1.md](phase-1.md).

**Gate:** any component can be found by search, with its source shown.

**Scope** (CLAUDE.md §7):
- visibility and isolate
- client-side search, and filter by ATA chapter or zone
- relationships
- sources panel
- glossary

Carried over from Phase 1: antennas, probes and exterior lights; a tab icon;
the GitHub Actions versions.

## Status at plan start (2026-12-15)

| Deliverable | Status |
|---|---|
| Research data | 49 nodes, all `draft`: 15 systems, 6 subsystems, 25 assemblies, 3 components. 49 specifications, 13 relationships (7 types), 5 sources. Every node has an ATA chapter; **no node has a zone**. 5 nodes have aliases. There is no glossary record type. |
| Viewer | Live at https://brianwuu.github.io/freighter-viewer/. Hierarchy tree, info panel (with citations and confidence), preset views, dimensions overlay, engine option; selection and options in the URL. No search, filter, visibility controls, relationships, sources or glossary UI. |
| 3D model | 28 mesh nodes (26 shown per engine option), 412 kB GLB. Every drawn part can be clicked from a preset view (`pick-coverage.test.ts`). |
| CI and deploy | `research-data.yml`, `frontend.yml`; `deploy.yml` publishes after `frontend.yml` passes on `main`. Four actions still target Node 20 (forced onto Node 24 by GitHub, with a warning). |

## Problems found while planning

- **P1. Zones have no usable source.** The Airbus AC has no zone diagram
  (the word appears 3 times, never as a zone number). Manufacturer zone
  numbers come from the AMM, which the project must not use (CLAUDE.md
  §4.1). The schema describes `zone` as a "manufacturer zone number". See D1.
- **P2. No glossary in the data model.** `docs/research/pipeline.md` lists
  glossary records as Phase 2 work, but the schema has no type for them.
  See D2.
- **P3. Exterior lights are ATA 33**, which CLAUDE.md §3.3 does not list.
  See D3.

## Decisions needed before or during the work

- [x] **D1. What "filter by zone" means.** Decided 2026-12-16: (a), a separate `areas` field. Options:
  - **(a) Coarse areas from the generic iSpec 2200 major zones**: 100 lower
    fuselage, 200 upper fuselage, 300 empennage, 400 powerplant, 500 and 600
    left and right wing, 700 landing gear, 800 doors. Widely published and
    not aircraft-specific, so `general-engineering` confidence. Needs the
    schema's `zone` description changed, or a separate `area` field.
  - **(b) Defer zones;** filter by ATA chapter only, and record why.
  - *Recommendation:* (a) with a separate `area` field, so `zone` stays free
    for real manufacturer numbers if a usable source ever turns up. Decide
    before step 3.
- [x] **D2. Where glossary terms live.** Decided 2026-12-17: (a), one shared file; citations kept in the data but not shown in the glossary (ADR 0006). Options:
  - **(a) One shared file, `data/references/glossary.yaml`**, like
    `sources.yaml`. Each term has an ID, a definition in our own words,
    optional aliases, citations and confidence, and optionally the ATA
    chapter. Copied into each bundle, or emitted as its own JSON file.
  - **(b) Per aircraft**, under `data/aircraft/<id>/`.
  - *Recommendation:* (a). Terms such as "bogie", "slat" or "ULD" don't
    depend on the aircraft. Record it in an ADR (0006), with the schema bump.
    Decide before step 6.
- [x] **D3. Exterior lights and ATA 33.** Decided 2026-12-18: add ATA 33 to CLAUDE.md §3.3 and a `lights` system, as recommended. Options were: add ATA 33 (lights) to CLAUDE.md
  §3.3 and a `lights` system, or leave the lights out. *Recommendation:* add
  it; the AC documents the lights (§2-10-0). Decide before step 7.

## Plan

One PR per item, as in Phase 1. Steps 1 to 5 are mostly frontend work on the
data that already exists; steps 6 and 7 add data first.

### 0. Housekeeping
- [x] Tab icon: a small SVG favicon, so `/favicon.ico` stops returning 404
  _Done: `src/frontend/public/favicon.svg`, a generic twin-engine airliner from above (drawn for this project, not traced), white on the app's link blue so it shows on light and dark tabs. Linked from `index.html`; the build rewrites the link to `/freighter-viewer/favicon.svg`._
- [x] GitHub Actions: move `checkout`, `setup-python`, `setup-node` and `pnpm/action-setup` to their current majors (Node 24), in all three workflows
  _Done: checkout v7, setup-python v7, setup-node v7, pnpm/action-setup v6. Release notes checked: no input we use was removed. The deploy now also requires the frontend run to come from a push, so a pull request from a branch named `main` cannot trigger it._

### 1. Visibility and isolate
- [x] Store: a set of hidden node IDs, and an optional isolated node. Hiding a node hides its descendants; isolating shows only that node, its descendants and nothing else.
  _Done: `state/visibility.ts` (`drawnIds`, `lockedBy`, `drawableIds`) and `visibility` in the store, with `setHidden`, `isolate` and `showAll`. Isolating shows anything hidden before; an option change moves an isolated engine variant to its parent, as with the selection; loading resets both. The scene hides a node's own part meshes rather than its object, because node objects nest (the fairing and windows sit inside the fuselage object)._
- [x] Controls: hide and show on each tree row; "Isolate" and "Show all" in the info panel and the view toolbar
  _Done: an eye button on rows with geometry in their subtree (shown on hover, and always when hidden or locked). Rows that are not drawn are dimmed; rows under a hidden node or outside the isolated one are locked, with the reason as a tooltip. Hide, Isolate and Show all in the info panel; Isolate (on the selection) and Show all in the toolbar. Isolate does not move the camera yet; the preset views refit when pressed (item 3)._
- [x] Picking, highlight and the preset views follow what is drawn (they already skip hidden objects and fit to the visible model); tests for both
  _Done: `model/visibility.test.ts` on the real model: clicks pass through a hidden fuselage, reach an isolated fairing inside it, and miss everything else; the 3/4 view frames the isolated fairing; the landing-gear view has nothing to frame with the gear hidden (its button is then off). Isolating, or ending isolation, refits the camera from its current direction (`refit` request). The dimensions overlay measures the whole aircraft, so it stays placed on the whole configured model (`modelPoints`) when parts are hidden, and is off while a part is isolated, since its lines would pull the camera back out. Highlight needed no change: a hidden part's tint is not drawn._
- [x] Isolate goes in the URL (`?isolate=<id>`) so it can be shared; hidden parts do not
  _Done: `isolate` is read on load (ignored if the node is not in the configuration) and mirrored like `node`, so a link opens framed on the isolated part. Hidden parts stay out of the URL: a working state, and a long list would make links unwieldy._

### 2. Search
- [x] Client-side search over name, aliases, ID and description, in a box above the tree. A plain normalised substring and token match first; a fuzzy library only if that proves too weak (see pivots).
  _Done: `data/search.ts`. Case, accents and punctuation are folded; every word of the query must appear (as part of a word, in any field); ranked name, then alias, then ID, then description, with exact and leading matches first. The aircraft prefix of IDs is not searched. While a query is typed, the tree shows only the matches and the branches leading to them, with matched words marked, a note when the match is not in the name ("also called windshield", "in description"), and a match count. Escape clears it. A test finds every A330-200F node first by its own name, under both engine options. No fuzzy library needed so far._
- [x] Results list with each node's kind, ATA chapter and parent. Choosing one selects it: tree, highlight, info panel with its sources.
  _Done: `ui/SearchResults.tsx`. While a query is typed, a ranked list takes the tree's place (replacing item 1's narrowed tree, whose notes did not fit the sidebar): name with matched words marked, ATA chapter, kind, parent, and why it matched when the name does not show it. Choosing a result selects it (info panel, 3D highlight, URL) and keeps the list; hovering lights it up in 3D. Clearing the search brings the tree back, opened and scrolled to the selection._
- [x] Keyboard: focus with `/`, arrows through the results, Enter selects, Escape clears
  _Done: the box is a WAI-ARIA combobox over a listbox of results; focus stays in the box. `/` focuses it from anywhere but a text field. Down and Up move the active result (wrapping) and light it up in 3D; Enter selects it, or the first result when none is active; Escape clears the search. A new query starts with no result active._
- [x] Test that every node can be found by its name and that its info panel shows a citation (the gate, as a test)
  _Done: `src/gate.test.tsx`. On the real A330-200F bundle, under each engine option, it renders the app, types each node's name in the search box, presses Enter, and checks the info panel shows that node with at least one cited source. All 49 nodes pass. Checked that it fails when Enter picks the wrong result._

### 3. Filter by ATA chapter (and area, per D1)
- [x] Filter chips or a select for ATA chapter, from the chapters in the bundle; applies to the tree and the search results
  _Done: a folding "Filter" section under the search box, with a chip for each chapter the configuration uses, titled from the bundle's new `ataChapters` (schema 1.3.0: short UI labels from `ata.py`, written by the build). Chosen chapters add up, and a node matches on its own chapter, not its parent's (ATA 71 power plant does not bring in the ATA 72 engines). The tree shows the matches and the branches leading to them, opened, with the branch rows muted; search results keep only matches ("3 matches in the filter"). The summary line names the chosen chapters while folded. Reset on load, kept across option changes, not in the URL._
- [x] Meshes outside the filter are dimmed, not hidden, so the aircraft keeps its shape
  _Done: `applyDimming` fades each mesh whose nearest node is outside the filter to 15 % opacity, without depth writes, so the matches show through (filtering ATA 56 leaves the windows solid inside a faded fuselage). A selected or hovered part is never faded. Clicks and hover prefer a matching part behind dimmed ones (filtering ATA 32, a click from above reaches the main gear through the wing), and fall back to the nearest part. Tested on the real model; checked in a browser._
- [x] If D1 is (a): the `area` field in the schema, values on every node with a mesh, and the same filter for it
  _Done: `areas` on nodes (a list, since the fuselage spans 100 and 200 and the wing mesh both 500 and 600), and the bundle's `areaScheme` (schema 1.4.0): labels for 100 to 800 and one piece of evidence for all of them, `general-engineering`, citing FAA-H-8083-31B Ch. 1, Figure 1-92 (`aircraft_research/areas.py`). Pylons go in 400 with the nacelles, as nacelle struts; the citation note says so. All 28 mesh nodes have areas; a mesh node without them is a validation warning (so `--strict` fails). `zone` stays for manufacturer numbers. An "Area" chip group joins the filter (values add up within a group, groups narrow each other), and the info panel shows a node's areas with the scheme's own confidence and citation. Limit: both wings, and each control-surface set, are one mesh, so "500 Left wing" also keeps the right wing solid; splitting them is model work for later._

### 4. Relationships
- [x] "Related" section in the info panel: each relationship's type and the other node, in both directions, with its citation
  _Done: `data/relationships.ts` reads each relationship from both ends, with a wording per type and direction ("Actuates" / "Actuated by", "Attached to" / "Carries"; `connects-to` reads the same both ways). The info panel's Related section groups them by that wording, outgoing first, each with its description, confidence and citations. Only direct relationships: a link to the landing-gear system is not repeated on each gear leg. Relationships to nodes the options leave out are not shown._
- [x] Clicking a related node selects it; hovering highlights its mesh
  _Done: each related node is a link-styled button. Click selects it (info panel, tree, 3D, URL); pointer or keyboard focus lights it up in 3D, as tree rows do. The hover is cleared on click, because the button goes with the old panel and no pointer-leave follows._
- [x] Review the 13 relationships for gaps the viewer makes obvious, and add sourced ones where the data supports them
  _Done: 9 added, 22 in all. From the AC: the fuselage houses the nose gear (§2-9-0 p. 6), and the forward, aft and bulk cargo doors connect to the lower-deck compartments (§2-7-0 p. 6, door identification figure). From FAA-H-8083-31B (`general-engineering`): the wings attach to the fuselage (pp. 1-5, 1-9); the ailerons, flaps, slats and spoilers attach to the wings (p. 1-23 and the secondary control surface table, pp. 1-27–1-29). The viewer showed one more gap: clicking an engine selects its variant, whose pylon link sits on the parent "Engine, left". The Related section now also lists each ancestor's relationships, folded under "Through <ancestor>", the nearest opened when the node has none of its own. Left out for want of a source that says so: main gear to wing (the AC only says "located under each wing"), stabilizers to fuselage, crew doors and windows._

### 5. Sources panel
- [x] A panel listing the bundle's sources: title, publisher, tier, revision, link, and the nodes and specifications that cite each one
  _Done: the right-hand column has two tabs, Details and Sources (WAI-ARIA tabs; arrows, Home, End). Sources lists every cited source, manufacturer first: publisher, tier, document type and number, revision, retrieval date, terms of use and notes, a link to the document, and "Cited by": every record citing it, grouped by part (each part selects it), with locator and note (`data/citations.ts`). Each source starts folded with its citation count. It follows the engine option. Selecting a part anywhere returns to Details. `?source=<id>` opens a source from a link, so `source` is now a reserved query name, not an option group._
- [x] From an info panel citation, open the source in the panel
  _Done: a citation's title is now a button that opens its source in the Sources tab, unfolded and scrolled into view (and in the URL). A ↗ beside it still opens the document in a new tab._
- [x] The confidence levels explained in one place (CLAUDE.md §4.3)
  _Done: the Sources tab opens with "Confidence levels": each level's badge, what it means, what the validator needs before accepting it (a manufacturer or regulatory citation, any citation, or a stated basis for estimates), and how many records carry it here (A330-200F, PW4000: 109 manufacturer, 3 regulatory, 5 educational, 12 general engineering, none estimated). Every confidence badge in the info panel is now a button that opens the tab at its level, so the explanation no longer depends on a hover tooltip. The tabs stay in view while the column scrolls._

### 6. Glossary (after D2)
- [x] ADR 0006, schema bump, and the pipeline: validation, build, tests
  _Done: ADR 0006 (one shared `data/references/glossary.yaml`; definitions generic and in our own words; evidence required in the data, shown in the Sources tab rather than beside the definition). `GlossaryTerm` (`id`, `term`, `aliases`, `definition`, `ata`, `seeAlso`, evidence) and `glossary` in every bundle, sorted, with the sources it cites (schema 1.5.0). Validation: unique IDs and names (case-insensitive), `seeAlso` targets, citation and tier rules, a warning for a definition giving a measurement. A local "own words" check (`wording.py`, run by `validate` when `research-cache/` has the source's text) warns when a definition repeats 8+ words in a row of a source it cites. 12 tests._
- [x] A first set of terms, from the words the descriptions already use (for example bogie, slat, spoiler, nacelle, pylon, ULD, CG, MRW), each with a source and confidence
  _Done: 30 terms in `data/references/glossary.yaml`, each checked against the page it cites and written in our own words. Airframe (fuselage, empennage, horizontal and vertical stabilizer, fairing); engines (nacelle, pylon, APU, bleed air); flight controls and motion (aileron, elevator, rudder, flap, slat, spoiler, fly-by-wire, pitch, roll, yaw, attitude, center of gravity); landing gear (bogie, oleo strut, trunnion, drag strut); cargo and doors (ULD, LD3, pallet, bulk cargo, door sill). 24 are `general-engineering` from FAA-H-8083-31B (text and its glossary); the pylon and the cargo terms are `manufacturer` from the AC. The own-words check passes on all 30 and flags a copied handbook sentence. Left out: turbofan (no cached powerplant source), wheelbase and track (no source defines them), MRW and the other weights (abbreviations of specifications, not words the descriptions use), BSCU (an Airbus unit, better as a component)._
- [x] Glossary panel with search; terms in descriptions link to it
  _Done: a third tab, Glossary: every term alphabetically with its other names, ATA chapter, definition and See also, searchable by name, other name or definition, and no citations (ADR 0006). In node descriptions and functions, relationship descriptions, the aircraft summary and definitions, the first mention of each term per paragraph is a dotted-underline link (`TermText`, matcher in `data/glossary.ts`): whole words, plurals in -s or -es, longest name first, abbreviations such as APU only in capitals, never in names or headings. The definition is its tooltip, and clicking opens the entry, highlighted and kept in view whatever the search. `?term=<id>` opens a term from a link, so `term` is reserved. In the Sources tab, "Cited by" lists the glossary terms each source backs, each opening its entry. The real data showed one wrong sense: "bogie pitch trimmer" linked pitch to the aircraft's pitch. Terms now take `notLinkedIn` phrases (the validator checks each contains the term), and pitch lists "bogie pitch". 25 frontend tests (matcher, search, tab, links, URL, store, a real-data check), 1 pytest; checked in headless Chrome on the built app._

### 7. Antennas, probes and exterior lights (after D3)
What the AC gives, and what it does not:
- **§2-10-0** (A330-200F sheets, PDF pp. 171–176) names 17 lights, with
  colours for the navigation, beacon and strobe lights, and draws where they
  are. **§2-11-0** (A330-200F sheets, PDF pp. 195–196) names about 30 antennas
  and probes and marks them on side views. Neither gives a dimension.
- So **positions are not specifications.** They go into `geometry.yaml` as
  `estimated` model inputs, read from the AC's vector drawing (the marker dots'
  coordinates, scaled by the drawn overall length and height), with that as
  their basis. Light colours are specifications (`manufacturer`).
- Functions come from FAA-H-8083-31B (lights Ch. 9, air data Ch. 10, radios
  Ch. 11), cited with the note "Function.", as for the flight controls.
- Left out: the ice detector (ATA 30, not in CLAUDE.md §3.3); the cargo
  compartment flood lights and the gear bay lights (inside; Phase 3). The
  weather radar and the localizer and glide slope antennas sit under the
  radome, so they get nodes but no mesh.

Nodes (one per kind of light or antenna; each lamp or antenna is a part of its mesh):
- **Lights (ATA 33)**, a new system: navigation, anti-collision beacons, strobes, logo, wing and engine scan, landing, nose gear (taxi, take-off and runway turn-off).
- **Air data probes (ATA 34)**, a subsystem of navigation: pitot probes, static ports, angle-of-attack sensors, TAT probe.
- **Communications (ATA 23):** VHF, HF, SATCOM and ELT antennas.
- **Navigation (ATA 34):** GPS, TCAS, ATC transponder, DME, radio altimeter, marker, VOR and ADF antennas; ILS antennas and weather radar (no mesh).

- [x] D3 recorded: ATA 33 in CLAUDE.md §3.3; the nodes above from AC §2-10-0 and §2-11-0, light colours as specifications, glossary terms where descriptions need them
  _Done: 28 nodes (77 in all): the `lights` system with 8 assemblies, the `air-data-probes` subsystem with 4, 4 communications and 10 navigation antenna nodes. Descriptions say where each one is, from the AC; functions are from the FAA handbook (Ch. 9–11), except the logo and runway turn-off lights (AC figure only) and SATCOM (name only; no public source). Five light colors are specifications. New glossary terms: angle of attack, pitot tube, static port, transponder, instrument landing system (35 in all). Open questions in `docs/research/a330-200f.md`: which static port is which, the side of pitot probes 1 and 3. The nodes are `geometry: none` until their meshes exist._
- [x] Small meshes from estimated positions in `geometry.yaml` and the layout; `model:check` and `pick-coverage.test.ts` updated. Sizes are typical, not measured, and labelled so. Larger invisible hit meshes only if picking fails (Phase 1 pivot).
  _Done: 24 objects, 62 parts (50 drawn nodes in all; GLB 412 → 474 kB). Positions come from the coordinates of the marker dots in the AC's vector drawing, scaled by the drawn length and height, in one profile per node, with the basis stated; the layout puts each part on the model's skin at that distance from the nose, on the lowest of the fuselage and its fairings for parts underneath. Sizes are typical proportions, at least about 0.1 m across. New materials for antennas, probes and lights, with the navigation lights red and green as the data says. Pick coverage passes for every part, so no hit meshes were needed. 4 pytest (parts reach from inside the skin to outside, both sides mirrored, light colors match the data, tip and tail lights at the extremities); the skin test fails if parts float off the surface._
- [x] Visibility (step 1) and search (step 2) make them usable despite their size: checked by a test that isolating a small part and choosing a preset view frames it
  _Done, differently: isolating a part and choosing a preset frames the part alone, which hides where it is. Instead, a **Zoom to** button beside Hide and Isolate flies the camera to a close-up of the selected node with the rest of the aircraft still drawn (at least 8 m around it). The direction is chosen by raycasting the part's points, as the pick-coverage test does: the current view if it shows at least half as much of the part as the best of 11 standard views, otherwise the first of those that does, so blade antennas underneath are seen at an angle rather than edge-on from below. Search or the tree, then Zoom to, finds any part. Tests: every one of the 50 drawn parts is in sight from its close-up and framed closer than the whole aircraft (fails, with parts under the fuselage unseen, if the current direction is always kept); parts underneath turn the view to below; a part that is not drawn gives no move; store and button tests. Checked in headless Chrome on the built app._

### 8. Docs and exit
- [x] `docs/architecture.md`, `docs/data-model.md` and the frontend README updated
  _Done: architecture: status, the layer diagram (glossary file, new UI), runtime-flow steps for visibility, search and filter, and the three tabs; the URL state; Zoom to; the gate test in CI. Data model: the glossary in the entity diagram, where shared records are authored, every bundle key listed. Frontend README: the new URL parameters with working examples, things to try (search, filter, visibility, tabs), the folder table, the gate and close-up tests. The top-level README's roadmap marks Phases 0–2 done._
- [x] Gate: every node can be found by search, with its source shown. Checked by the test in step 2 and by hand on the live site.
  _Done: `src/gate.test.tsx` passes under both engine options (390 frontend tests pass; `validate --strict` clean). On the live site, whose bundle is byte-identical to the local build (77 nodes, hash `7902928baa239fda`), a scripted sweep in headless Chrome typed each node's name in the search box and pressed Enter: under each engine option 75 of 75 nodes (77 less the other option's two engines) were selected, in the URL, with their name in the Details panel and at least one cited source._
- [x] Archive this tracker
  _Done: moved to `docs/plan/archive/phase-2.md`._

## Out of scope (Phase 3 and later)
- Exterior and interior views, exploded view, clipping planes, cargo door animation, system highlighting (Phase 3)
- Cargo compartment geometry (Phase 3)
- Guided tours (Phase 4)
- Second aircraft, comparison view, LOD and lazy loading (Phase 5)

## Pivots: if things don't go as planned

| Risk | Signal | Fallback |
|---|---|---|
| Plain substring search misses obvious matches | Searching a common term or a typo finds nothing useful | Add a small fuzzy library (for example MiniSearch or Fuse.js) behind the same search function |
| Tree with visibility toggles, filters and search gets crowded | Hard to use at tablet width | Move filters into a collapsible bar; keep visibility on hover only |
| Tiny parts (antennas, probes, lights) are hard to click | `pick-coverage.test.ts` fails, or clicks select the fuselage | Invisible, slightly larger hit meshes under the same ID-named object |
| Glossary definitions drift into copying sources | Definitions read like a quoted manual | Write definitions in our own words from several sources; cite, don't quote |
| A useful relationship has no public source | Only proprietary manuals describe it | Leave it out, or record it as `general-engineering` with the basis stated; never imply an aircraft-specific source |
| Schema changes break the frontend | `gen:schema:check` or `schema.test.ts` fails | Additive, minor-version changes only; the loader already rejects a different major version |

## Log

- 2026-12-15: Tracker written after Phase 1 closed (gate passed; tracker archived). Problems P1–P3 found while planning: no usable source for zones, no glossary type, lights are ATA 33. Decisions D1–D3 open.
- 2026-12-15: Step 0: GitHub Actions moved to current majors; deploy limited to pushes to main.
- 2026-12-15: Step 0 done: tab icon added.
- 2026-12-15: Step 1: visibility store and controls (tree, info panel, toolbar).
- 2026-12-15: Step 1: picking, preset views and the dimensions overlay follow hide and isolate.
- 2026-12-15: Step 1 done: isolate in the URL.
- 2026-12-16: Step 2: search box over the tree (name, aliases, ID, description).
- 2026-12-16: Step 2: search results list (kind, ATA chapter, parent) in place of the narrowed tree.
- 2026-12-16: Step 2: search keyboard (`/`, arrows, Enter, Escape).
- 2026-12-16: Step 2 done: the gate as a test (every node found by name, with a source shown).
- 2026-12-16: Step 3: ATA chapter filter for the tree and the search results (schema 1.3.0 adds `ataChapters`).
- 2026-12-16: Step 3: parts outside the filter dimmed in 3D; picking prefers matches.
- 2026-12-16: D1 decided: (a), a separate `areas` field of generic major zones.
- 2026-12-16: Step 3 done: `areas` on every mesh node (schema 1.4.0), area filter, areas in the info panel.
- 2026-12-16: Step 4: Related section in the info panel, both directions, with sources.
- 2026-12-16: Step 4: related nodes select on click and light up on hover.
- 2026-12-16: Step 4 done: 9 sourced relationships added (22 in all); ancestors' relationships shown under "Through".
- 2026-12-17: Step 5: Sources tab listing every cited source and what cites it; `?source=` in the URL.
- 2026-12-17: Step 5: citations open their source in the Sources tab.
- 2026-12-17: Step 5 done: confidence levels explained in the Sources tab; badges link to them.
- 2026-12-17: D2 decided: one shared glossary; citations in the data, not in the glossary view (ADR 0006).
- 2026-12-17: Step 6: glossary schema (1.5.0), validation, build and the own-words check.
- 2026-12-17: Step 6: first 30 glossary terms, sourced and checked for own wording.
- 2026-12-17: Step 6 done: Glossary tab, term links in descriptions, glossary terms in the Sources tab.
- 2026-12-18: D3 decided: ATA 33 and a `lights` system. Step 7 planned: positions from the AC's drawings are estimated model inputs, not specifications.
- 2026-12-18: Step 7: lights, air data probes and antennas as nodes; five glossary terms.
- 2026-12-18: Step 7: meshes for 24 light, antenna and probe nodes from estimated positions.
- 2026-12-18: Step 7 done: Zoom to, a close-up of the selected part from a direction it can be seen from.
- 2026-12-18: Step 8 done: docs updated; gate checked by test and on the live site. Phase 2 closed; tracker archived.
