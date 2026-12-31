# Phase 3 tracker: Advanced visualization

> Active tracker. Tick items, add a one-line *Done:* note under each, append to
> the log, and use the pivot table when something blocks. Archive to
> `archive/phase-3.md` when the gate passes. Earlier phases:
> [phase-0.md](archive/phase-0.md), [phase-1.md](archive/phase-1.md),
> [phase-2.md](archive/phase-2.md).

**Gate:** exploded and section views work on the fuselage and the landing gear.

**Scope** (CLAUDE.md §7):
- exterior and interior views
- exploded view
- clipping planes (section view)
- cargo door animation
- system highlighting

Carried over from Phase 2: the cargo compartments have no geometry
(`geometry: none` since Phase 1); both wings, and each control-surface set,
are one mesh, so the area filter cannot separate left from right.

## Status at plan start (2026-12-18)

| Deliverable | Status |
|---|---|
| Research data | 77 nodes, all `draft`: 16 systems, 7 subsystems, 44 assemblies, 10 components; 52 declare `geometry: mesh`, 25 `none`. 22 relationships (7 types), 6 sources, 35 glossary terms. Every node has an ATA chapter; every mesh node has areas. The two cargo compartment nodes have volumes from the AC but no geometry. |
| Viewer | Live at https://brianwuu.github.io/freighter-viewer/. Tree, search, ATA and area filter (dims the rest), hide and isolate, Zoom to, info panel with Related, Sources and Glossary tabs, preset views, dimensions overlay, engine option; selection, isolate, source and term in the URL. Exterior only. |
| 3D model | 486 kB GLB, 50 drawn nodes per engine option. Built from `layout.json` by `build_placeholder.py`. The fuselage is a **closed loft** with no inside; doors are panels on the skin with no opening behind them (cargo door origins on their top hinge line). Each gear leg is one node whose parts (`strut`, `bogie`, `brace`, `lock-link`, axles, wheels, hubs; the nose gear also `torque-link-1/2`) are meshes, not nodes. |
| CI and deploy | Unchanged from Phase 2: `research-data.yml`, `frontend.yml`, `deploy.yml`; `src/gate.test.tsx` is the Phase 2 gate. |

## Problems found while planning

- **P1. Nothing to see inside.** The fuselage is a closed solid: an interior
  view, a section through the fuselage, or an open cargo door would show an
  empty shell or nothing at all. Phase 3 needs an inner skin, the main deck
  floor, the lower deck floor and the compartment boundaries. The AC has what
  the public can get: §2-6-1 (lower deck compartments, location and
  dimensions), §2-6-2 (main deck, FR19 to FR80, 41.04 m), §2-6-3 (main and lower deck cross-sections with ULD contours) and
  §2-5-0. See D3.
- **P2. The gear has nothing to explode into.** An exploded view moves nodes
  apart, but each gear leg is a single node. Its parts exist as meshes
  (`<id>/<part>`, ADR 0005 §2), so they could move, but a click on any of them
  selects the whole leg. See D2.
- **P3. Exploded offsets have no home.** CLAUDE.md §3.1 asks for "per-node
  offset vectors". They are presentation, not research facts, so they should
  not go in the research data (§6.2: geometry and knowledge loosely coupled).
  See D1.
- **P4. System highlighting has no system geometry.** The functional
  relationships (`actuates`, `powers`, `drives`, `feeds`) link systems that
  have no meshes (hydraulic power, electrical power, air conditioning). No
  pump, pipe or wire is modelled, and no public source gives A330 hydraulic or
  electrical routing (the AMM is off limits, §4.1). The CLAUDE.md example
  ("select a hydraulic pump, highlight the circuits it feeds") cannot be done
  honestly yet. See D4.
- **P5. Opening a door needs an opening.** The door panels sit on the skin; a
  door that swings up leaves solid fuselage behind it. The main deck door
  needs a hole cut in the fuselage loft (or an inner skin that stops at the
  door frame). The AC's section A-A (§2-7-0 p. 15, PDF p. 130) draws the door
  open, its outer edge 4.60 m from the centreline and 3.36 m above the main
  deck floor; no source gives the opening angle, so it will be `estimated`
  from those values. (The planning draft misread "PW 8.45 m, RR 8.13 m" on the
  same page as the open door's height; it is the door-to-engine clearance.)

## Decisions needed before or during the work

- [x] **D1. Where exploded-view offsets live.** Decided 2026-12-18: (a) computed at runtime, with (b) overrides in `geometry.yaml` where the computed direction is wrong, as recommended. Options:
  - **(a) Computed at runtime:** each node moves away from its parent's
    centre (or the aircraft's) along the line between the two centres, scaled
    by one explode factor. No new data.
  - **(b) Authored in `geometry.yaml`:** an `explode` direction and distance
    per node, carried into `layout.json` and the GLB as node extras
    (`userData.explode`), read by the viewer.
  - **(c) In the research data.** Ties presentation to knowledge; rejected
    by §6.2.
  - *Recommendation:* (a) as the default, with (b) as an override for the
    nodes where the computed direction is wrong (likely the gear: parts should
    move down and out, not toward the gear's own centre). Model-side only, so
    a hand-built Blender model can carry the same extras. Decide before
    step 3.
- [x] **D2. Gear detail for the gate.** Decided 2026-12-18: (a), the drawn gear pieces become component nodes, as recommended. Options:
  - **(a) Promote the gear parts to nodes:** for each leg, `kind: component`
    nodes for the shock strut, bogie beam, side brace (drag brace on the nose
    gear), lock link, torque links, and wheels and tyres (one node per axle
    pair, or one for all wheels of a leg). Functions from FAA-H-8083-31B Ch. 13
    (`general-engineering`); tyre sizes and wheel spacing already from the AC
    (`manufacturer`). The meshes keep their place; only their names move under
    new ID-named objects.
  - **(b) Explode mesh parts without new nodes;** a click on any part still
    selects the leg.
  - *Recommendation:* (a). An exploded gear whose pieces cannot be selected or
    explained misses the point of the app, and the Phase 1 gate ("any mesh
    click shows sourced data") still holds. Keep it to parts the placeholder
    already draws; brakes, gear doors and actuators wait for a source and a
    mesh. About 12–15 nodes. Decide before step 2.
- [x] **D3. How much interior.** Decided 2026-12-18: (a) structure only. ULD outlines (b) and the cargo loading system (c) go to [ideas.md](ideas.md) as future improvements. Options:
  - **(a) Structure only:** inner skin of the fuselage, main deck floor, lower
    deck floor, the main deck compartment (FR19–FR80) and the forward, aft and
    bulk compartments as nodes with meshes, from AC §2-5-0, §2-6-1, §2-6-2 and
    §2-6-3. Positions from the AC (`manufacturer` where given, `estimated`
    where read off a figure without a dimension).
  - **(b) (a) plus ULD and pallet outlines** for the AC's reference loading
    (§2-6-3 "reference cargo configuration layout"), drawn as ghosted boxes,
    not nodes.
  - **(c) (b) plus the cargo loading system** (rollers, PDUs, locks, the
    cargo control panel). No public A330-200F source for their layout beyond
    the control panel's location (AC §5-4-11).
  - *Recommendation:* (a) now; (b) only if time allows (it makes the
    interior legible); (c) is the Advanced "cargo operations" feature
    (CLAUDE.md §3.1), not Phase 3. Decide before step 1.
- [x] **D4. What "system highlighting" means in Phase 3.** Decided 2026-12-18: try (b) first, then fall back to (a) if it does not look right, and keep looking for public sources. Guardrails for (b): a component is drawn only if a public source supports that the A330 has it (A330-specific facts need an A330 source; generic handbook facts are `general-engineering`); positions and routing are `estimated` with a stated basis; schematic parts get their own look (and say "schematic, estimated" in the info panel) so they are never mistaken for modelled structure. Fall back to (a) if the drawing implies routing no source supports, or reads as cluttered or misleading. Options:
  - **(a) Highlight a system and its neighbours:** choosing a system (from
    the tree, the info panel, or a selected part's system) lights up every
    drawn node in its subtree and the drawn nodes of its directly related
    nodes, in a second colour, and dims the rest with the Phase 2 filter
    dimming. Works on the data there is.
  - **(b) Model system components schematically** (pumps, reservoirs,
    generators, main lines) as `estimated` geometry. Needs sources for which
    components exist and roughly where; generic FAA handbook knowledge cannot
    place them on an A330.
  - *Recommendation:* (a), and record that the pump-to-circuit example waits
    for a public source. A few component nodes could come in later if a
    public Airbus source (e.g. FAST magazine) places them. Decide before
    step 6.

- [x] **D5. What a scoped section cuts.** Decided 2026-12-30: (b), the subtree plus objects lying inside the scope's bounds, as recommended. A section now cuts its scope only (design A), but the data tree does not hold everything inside a part: the cargo compartments are under cargo handling, not the fuselage, and the only sourced `houses` link from the fuselage is the nose gear. Options:
  - **(a) The scope's subtree only.** Simple and data-led, but a fuselage
    cross-section would leave the cargo spaces whole inside the cut skin.
  - **(b) The subtree, plus objects lying inside the scope's bounds**
    (each drawn object whose bounds fall within the scope object's bounds,
    with a small tolerance): the fuselage takes in its cargo spaces, doors,
    windows, probes and antennas; the wing its slats, flaps, spoilers and
    ailerons; not the engines or gear legs, which hang out of it. Geometric,
    so it works for any aircraft without new data.
  - **(c) The subtree, plus nodes the scope `houses`** (relationships).
    Data-led, but needs new sourced links (the AC's fuselage description
    supports "houses the main and lower deck compartments"), and pulls in the
    nose gear leg, most of which hangs below the fuselage.
  - *Recommendation:* (b). It is what the eye expects a cut through the
    fuselage to show, and needs no new data. Decide before step 4b.

## Plan

One PR per item, as before. Step 1 builds the model content the other steps
need; steps 2 to 5 are mostly frontend; step 6 starts with research (D4).

### 0. Housekeeping
- [x] Confirm the AC figures P1 and P5 rely on (main deck length and frames,
  deck heights, cross-section contours, open-door clearance) from the rendered
  pages, and record the readings in `docs/research/a330-200f.md`
  _Done: main deck 41.04 m, FR19–FR80; lower deck forward 11.82 m (FR20–FR39.1), aft 10.19 m (FR53.2–FR65), bulk 4.04 m (FR65–FR73); main deck contour 96 in (2.44 m); open door 4.60 m out and 3.36 m up from section A-A. No frame-to-metre table and no floor heights are public: frames and floors will be placed from the figures as `estimated`. The 8.45/8.13 m on p. 130 is the door-to-engine clearance, not a height (P5 corrected). Also closed the stale "main deck door side" question (left)._
- [x] Layout format: an `openings` entry (a rectangle cut out of a loft) and an
  inner-skin option for lofts, in `model-layout` and `build_placeholder.py`,
  with tests; the build stays deterministic
  _Done in `shapes.py`, which both `model-layout` and the Blender script use, so neither needed changes: a loft takes `hollow` (fore and aft z) and `wall` (thickness), which add an inner skin capped at both ends, and `openings` (`side`, `z`, `y`) cut through both skins with a rim joining them. Sections are added at the hollow's and openings' stations by linear interpolation, which lies exactly on the skin. The hole follows whole faces, so the door panel drawn over it must be larger (it already is). 11 new tests: the shell is closed and consistently wound with 0, 1 or 2 openings; its volume is the solid less the cavity; the wall has the given thickness; the hole cuts both skins on its side only; bad input is refused. Existing shapes are unchanged (`model-layout --check` passes, the GLB is untouched). A trial build in Blender 4.3 with the fuselage hollowed and a cut at the main deck door showed a clean hole with its rim, hidden by the closed door. Applying it to the fuselage is step 1._

### 1. Interior structure (after D3)
- [x] Data: the main deck and lower deck compartment nodes switch to
  `geometry: mesh`; new nodes for the main deck floor and lower deck floor
  (ATA 53), with sources; any dimension the viewer should show becomes a
  specification
  _Done: new `nodes/30-interior-structure.yaml` with `main-deck-floor` and `lower-deck-floor` (assemblies under the fuselage, ATA 53). Their construction is generic (FAA-H-8083-31B: floor beams and panels), and their heights come from the AC ground clearances (§2-3-0 p. 4, rows C1–C4 at MRW, forward CG), which the AC measures at the door sill "from floor level": main deck 4.88 m; lower deck 2.93 / 3.15 / 3.25 m at the forward, aft and bulk doors. So the floor heights are `manufacturer`, not `estimated` as the step 0 note expected. The compartments gained their lengths (main 41.04 m; lower 11.82 / 10.19 / 4.04 m, frames in the condition) and the 96 in (2.44 m) loading contour. All four nodes stay `geometry: none` for now: the layout check refuses a `mesh` node with no object, so the switch moves to the model item below._
- [x] Model: inner skin (or a wall thickness) for the fuselage; floors and
  compartment volumes (ghosted material) from `geometry.yaml`; the main deck
  cargo door opening cut into the loft (P5). The two compartments and the two
  floors switch to `geometry: mesh` here, with their objects
  _Done: the fuselage is hollow (0.2 m wall) from 8.0 m to just past the main deck compartment's aft end (49.12 m), with the main deck door's clear opening cut through both skins, inset so the closed door's rounded corners still cover it. A new `prism` shape (flat cross-sections along z) draws the floors (0.12 m slabs, top at the sourced heights, raised where the tail narrows) and the cargo spaces (up the inner skin, 2.44 m contour on the main deck, up to the main deck floor below it), on a new one-sided see-through `cargo-space` material. Compartments are placed from the doors, `estimated`: FR19 and FR20 at the main deck and forward doors' forward edges, FR65 at the aft door's aft edge. Lower door sills now read the floor heights from the data instead of copying them in `geometry.yaml`. Three shapes reached into the cavity and were fixed: the belly fairing is now a panel outside the skin (same outline), the fin root row moved up to sit within the wall, and the cavity starts behind the nose gear fairing. Left as is: the wing roots' flat end caps reach up to 0.3 m into the cavity beside the forward compartment's aft end (step 5). GLB 486 → 523 kB, 56 objects._
- [x] `model:check`, `pick-coverage.test.ts` and the mesh ↔ data check
  extended: interior nodes are pickable from an interior view, not from the
  exterior presets
  _Done in two parts. With the model item, which CI needed: pick coverage and the close-up test assert the four interior nodes cannot be clicked from any exterior preset and can be once isolated; the counts (54 drawn per engine option) and the fuselage hide and highlight tests were updated. Then: pick coverage also clicks them from an interior view, taken as the presets with the fuselage's own skin hidden (the floors nested under it stay drawn), for both engine options; step 5 builds that view in the viewer and can reuse the test. `model.test.ts` checks the GLB draws the cargo spaces see-through and one-sided and the floors solid. `model:check` (mesh ↔ data) needed no change: it treats interior nodes like any other `mesh` node, and passes._
- [x] If D3 (b): ULD outlines for the reference loading, as unnamed meshes
  under the compartment node
  _Not needed: D3 chose structure only (a). ULD outlines are in `docs/plan/ideas.md`._

### 2. Landing gear parts (after D2)
- [x] Gear component nodes under each leg, with functions from FAA-H-8083-31B
  Ch. 13 and AC data where it exists; glossary terms where descriptions need
  them (side brace, lock link, torque link)
  _Done: new `nodes/40-landing-gear-parts.yaml`, 14 component nodes, one per piece the model draws: nose gear shock strut, dragstay, torque link, wheels and tyres; per main gear shock strut, bogie beam, sidestay, lockstay, wheels and tyres. Named as the AC names them (§2-9-0 p. 6: "folding sidestay", "lockstay", "two-piece dragstay"), so they are `manufacturer` with the FAA handbook for how they work; the nose torque link is not in the AC and is `general-engineering`. The tyre size and pressure moved from the legs to the wheel nodes; spacings stay on the legs, where the layout reads them. Glossary: side brace, lock link and torque link (35 → 38 terms). All 14 stay `geometry: none` until the model item gives them objects (the layout check refuses a `mesh` node without one). 93 nodes._
- [x] Layout: the gear parts regrouped under their new ID-named objects, origins
  on their pivots (strut on the trunnion, bogie on its pivot, braces on their
  attach points)
  _Done: each leg stays an object, now an empty on its trunnion with no meshes of its own, holding one object per part node; the 14 nodes switch to `geometry: mesh`. Origins: shock strut on the trunnion; bogie beam and wheels at the beam's middle, between the axles (the beam carries both axles; the nose axle stays with the strut, whose piston carries it); sidestay where it meets the wing; nose dragstay across the tops of its two arms; lockstay and torque link where they meet the strut. The 38 gear shapes are unchanged, only regrouped and some parts renamed (`bogie` → `beam`, `lock-link` → `link`, `torque-link-1/2` → `link-1/2`); every other object is identical. The layout now allows an object without parts if objects nest under it, and refuses one with neither; `model:check` counts the meshes under an object for its node (ADR 0005 §2 updated; its test of the opposite rule rewritten). New layout tests: each leg is an empty holding its parts, and each part's origin is on its axis. GLB 523 → 524 kB, 70 objects._
- [x] Gate test (Phase 2) and pick coverage pass on the new nodes
  _Done with the layout, as CI needs both: counts updated (68 drawn per engine option; 65 with meshes, the legs being empties), the ATA 32 highlight lists the 14 parts, and the filtered pick through the wing lands on a part of the leg. Pick coverage: every part can be clicked from a preset except the right lockstay, which lies above its sidestay and under the wing, so only a view from the right shows it; the presets look from the left. It is listed as out of sight, clickable once isolated, and Zoom to reaches it (close-up test). The Phase 2 gate (search finds every component with its source) passed unchanged._

### 3. Exploded view (after D1)
- [x] `model/explode.ts`: offset per drawn node from D1, a single 0–1 factor,
  applied to object positions (not geometry), and undone exactly at 0
  _Done: each node object in scope with something drawn moves away from the nearest in-scope node object above it (or from the bounds of the whole scope), so offsets compound down the tree: a leg moves off the aircraft, then its parts off the leg. Worked out (D1 a): the direction is the object's centre measured from the parent's in units of the parent's half size (a long fuselage pushes its parts out sideways, not along its length), and the distance grows from none at the parent's centre to its full reach at its bounds (revised in item 2: straight out from the parent's core, with an anchor for the whole aircraft). Authored (D1 b): `explode` in `geometry.yaml`, carried by the layout into the node's glTF extras (`userData.explode`), replaces it. It is used for the 14 gear parts, which share centres (wheels and bogie beam, strut and torque link): the struts stay, the wheels and beam drop, the braces and links move off along their thin axis; no part's bounds overlap another's at full explode. The plan is taken with the model at rest; factor 0 copies every rest position back, so all matrices come back exactly. The whole aircraft spreads out evenly but its big bodies (fuselage, wings) share a centre and stay overlapped; how the whole-aircraft scope should look is left to item 2. ADR 0005 §4 documents the key._
- [x] Control: an "Explode" slider or toggle in the view toolbar; scope = the
  selected assembly and its descendants, or the whole aircraft with nothing
  selected; the camera refits to the exploded bounds
  _Done: an Explode toggle in the view toolbar, with a 0–100 % slider while on. The scope is fixed when it is turned on: the selection, or its nearest ancestor with at least two drawn nodes with meshes (a selected wheel explodes its leg), or the whole aircraft with nothing selected; the button's title names it. It survives a new selection, moves to the nearest shown ancestor on an option switch, and resets on load. Turning it on or off moves the parts over 0.6 s (at once with reduced motion), then frames them: a close-up of the assembly (as Zoom to) or, for the whole aircraft, a refit from the current direction; the slider moves them at once and leaves the camera alone. The explosion is planned again when what is drawn changes. Dimensions are off while exploded and until the parts are back. The whole-aircraft view was the open question: the union of everything has its centre high (the fin), so parts all dropped together. Now objects with nothing above them in scope move away from an anchor, the one whose bounds hold the centres of at least half of the others (the fuselage, for the whole aircraft), which stays put; without one (a group of doors) they spread from the group's centre. And an object moves straight out from its parent's core (the bounds shrunk on every axis by their smallest half size: a fuselage's centre line), by as far again as it is from it. An object whose parts lie on both sides of the centreline (both wings in one object, the horizontal stabilizer, the slats, a row of windows) also splits: each side's parts move out as one (a wing keeps its winglet), by as far again as the side's centre is from the centreline. Exploded, the wings move about 16 m to each side, clear of the fuselage, with the slats; the flaps, spoilers and ailerons each move by their own distance, so they end up a little along the span from their wing. The engines and pylons move about 9 m outboard, the main gear out and down, the fin up, doors and small parts off the skin, and the windows out sideways. Checked in a headless browser: the whole aircraft, an isolated main gear leg (all five parts apart) and the fuselage. Tests: scope rule, store actions, the control, dimensions while exploded, the anchor rule, the side split, and the whole aircraft on the real model (fuselage stays; engines, gear and fin move off; each wing clears the fuselage on its own side)._
- [x] Picking, highlight, Zoom to and the dimensions overlay follow the moved
  objects (dimensions off while exploded, as while isolated)
  _Done: they read the moved objects, as only positions change; the dimensions came with item 2 (off while exploded and until the parts are back). Tests on the real model, with a main gear leg exploded: a click from the side at a tyre's new place picks the wheels and one at its old place does not; the highlight lights the moved wheels and not the strut; Zoom to frames the wheels where they moved to._
- [x] Tests on the real model: exploding the fuselage separates the fairing,
  windows and doors without overlap; exploding a main gear leg separates its
  parts; factor 0 restores every matrix; explode in the URL (`?explode=<id>`)
  _Done (`model/explode-model.test.ts`): exploding the fuselage puts every vertex of the fairing and windows outside its skin (a ray from the middle of the skin's cross-section at each vertex's station reaches the skin first), and no two of them (each object's left and right sides as wholes) overlap. The doors are not in the fuselage's subtree (they are their own system, ATA 52), so they are tested with the whole aircraft exploded: every door, and the fairing and windows, outside the skin, no two doors overlapping. Each gear leg (both mains and the nose): its parts overlap at rest and not when exploded. Factor 0 after 0.63 gives every world matrix back exactly. The URL: `?explode=<node>`, or the aircraft's ID for the whole aircraft, opens fully exploded (the amount is not written); an unknown value is dropped. Checked in a headless browser with an exploded nose gear link._

### 4. Section view (clipping planes)
- [x] `model/section.ts`: a clipping plane (renderer local clipping) with
  presets: fuselage cross-section at a station (slider along z), fuselage
  longitudinal (centreline), wing (spanwise station), engine (through the
  nacelle axis)
  _Done: one plane on the model's own materials (not the renderer's global planes, so the floor grid and overlays are never cut; the Canvas turns on local clipping). Presets: fuselage cross-section (metres from the nose, keeps what is aft, so the cut faces the front views), fuselage lengthwise, wing and engine (metres left of the centreline, keeping what is right of it, so the cut faces the left-hand views). Each preset's range comes from the configured model, whatever is hidden: the fuselage's length or width, the left wing from the fuselage's side to the tip, across the left engine (its axis is the start). A toolbar menu picks one, and a slider moves it, labelled in words ("20.0 m from the nose", "9.4 m left of the centreline"); the store keeps the preset and value (none: the preset's start)._
- [x] Cut faces readable: back faces in a flat section colour; stencil caps
  only if that proves unreadable (see pivots)
  _Done without caps: a shader define colours back faces red on the meshes the plane cuts (checked every frame, as exploded parts move). The model's materials are double-sided already (Blender's export), so back faces show at silhouettes; colouring all of them speckled the whole model, so only cut meshes get it. A cut shell reads as a red band (the fuselage wall) or a red fill (the fin, the nose, the nacelles). See-through cargo spaces are clipped but not coloured. Checked in a headless browser for all four presets._
- [x] Picking ignores clipped-away geometry; the preset views and Zoom to
  still work with a section on
  _Done: hover and click drop hits on the cut-away side (three's raycaster ignores clipping); Zoom to samples only kept points and lets nothing cut away block its rays, so a part wholly cut away gives no close-up. The preset views frame the whole drawn model as before._
- [x] Tests: a fuselage cross-section shows the main deck floor and lower
  deck compartments; a section through a gear leg; clicks on the cut-away
  side miss; section in the URL (`?section=<preset>:<value>`)
  _Done (`model/section-model.test.ts`): half way along the forward lower deck compartment, the cross-section cuts the main deck floor and the compartment; from ahead, a ray at floor height picks the floor (the nose without the section), and one into the hold meets nothing before the cut. A wing-preset plane through the left main leg's strut cuts the strut and bogie beam, and a ray from outboard picks the strut's inside behind the cut. At 20 m, a ray at the cockpit from the side picks nothing (something without the section). Zoom to frames the floor on the kept side and gives nothing for the cockpit windows. URL: `?section=<preset>` or `<preset>:<metres>`, unknown presets dropped. Unit tests for the planes, ranges, hit filter, material changes and the control. The close-up test's limit went from 30 to 60 s: it took about 27 s alone and ran over with the new model tests beside it._

### 4b. Section view redesign (after D5)
Step 4 cuts the whole aircraft with one plane, deletes the far side, and
leaves the camera where it was. Planned 2026-12-30 with the user: designs A
(scoped cut), B (ghosted remainder) and C (slice), landmark stops, and a
camera that faces the cut. Caps, a 2D section panel and the other UX ideas
went to [ideas.md](ideas.md).
- Revised 2026-12-30 with the user, after a first pass: only what a section cuts is drawn; wing and engine each get the fuselage's two cuts, lengthwise (`wing`, `engine`) and cross-section (`wing-cross`, both wings at a station; `engine-cross`, across the nacelle); slices have a fixed thickness per preset. (Level cuts were tried first, a misreading of "horizontal", and replaced.)
- [x] **Scope (A):** a section cuts one assembly and what D5 adds to it;
  the rest of the aircraft stays whole. The scope is fixed when the section
  is turned on, as for Explode: the selected assembly (the same rule as
  `explodeScope`), or, with nothing selected, the preset's own part
  (fuselage, wing, left engine). A "Whole aircraft" choice keeps today's
  behaviour. The menu says what will be cut; the URL gains it
  (`?section=<preset>:<metres>@<node>`, the node left out for the preset's
  own part)
  _Done: a section cuts the node it was turned on with (the selection, if anything under it is drawn; a single part is enough, unlike Explode) or, with nothing selected, the preset's own part; the section options show a menu back to the preset's own part when a node was chosen (no label otherwise: the preset menu names the part). Revised 2026-12-30 with the user: only what is cut is drawn while a section is on (the scope joins hide and isolate in what is drawn), so there is no "Whole aircraft" choice, the camera has nothing else in its way, and the dimensions overlay is off, as when isolated. What else it takes in follows D5 (b), refined on the real model: an assembly is judged whole (up to, not including, a system), so a gear leg is in or out together, and it must fit the scope's bounds near it (within 2 m across the span), so the wing does not take in antennas on the fuselage between the wings. The fuselage takes in its floors, cargo spaces, doors, windows, probes, antennas and lights; the wing its slats, flaps, spoilers, ailerons, the pylons and landing lights; gear legs and engines stay whole. Ranges span a chosen node, from its middle, with its landmarks; a new preset keeps what is cut and how. URL: `section=<preset>[:<metres>][@<node>][,slice][,bare]`; a node not in the configuration (or the aircraft's ID) is dropped, and an option switch hands a left-out variant to its parent._
- [x] **Ghosted remainder (B):** the cut-away part of the scope stays as a
  faint, unlit ghost (one-sided, no depth write, drawn after the solid
  parts), so the cut keeps its context. Ghosts live in their own group
  beside the GLB scene, sharing its geometry, with their world matrices
  copied each frame, so picking, bounds, Explode, Zoom to and the mesh ↔ data
  checks never see them. A toggle hides them (cut-away gone, as in step 4)
  _Done: `SectionGhosts` in model/section.ts: one flat, see-through ghost per cut mesh (shared geometry, one material clipped to the cut-away side: the plane reversed, or for a slice outside the slab with `clipIntersection`), copying its source's world matrix and visibility every frame, so it follows Explode, hide and isolate. Drawn beside the model, not in it, and not raycastable. "Show what is cut away" in the options turns it off (`,bare` in the URL)._
- [x] **Slice (C):** a "Slice" style beside "Cut": two parallel planes a
  slab apart keep only the slab (`clipIntersection` off), with the scope
  ghosted on both sides. Thickness slider, default 0.5 m for the fuselage
  cross-section (enough to show the floors and the hold contours, thin enough
  to read as a profile), from 0.1 m to 5 m. Cut faces on both sides of the
  slab in the section colour
  _Done: Cut and Slice buttons in the options; a slice is two planes facing each other, a slab centred on the value. Revised with the user: the thickness is fixed per preset, shown on the button ("Slice 5 m"): fuselage cross-section 5 m, fuselage lengthwise 1.2 m, wing 2.5 m, engine 0.5 m (both cuts of each); `slice:<metres>` in an older link reads as a slice. Both faces show in the section colour._
- [x] **Landmark stops:** each preset lists landmarks by node slug, measured
  at the node's centre on the preset's axis, and kept if drawn in the
  configuration: for the cross-section, the nose gear, the crew door, the
  forward, main deck, aft and bulk cargo doors, the wing box (the wing's
  root chord middle) and the main gear; for the wing, the engine axis, the
  main gear, the flap-track fairings and the tip; for the lengthwise and
  engine planes, the centreline and the nacelle axis. Slider tick marks, a
  snap within 0.25 m, previous/next buttons, and the label reads "At the
  forward cargo door" on a landmark (metres otherwise). Names come from the
  data's node names
  _Done: fuselage cross-section: crew door 1L, the nose gear, the forward cargo door, the main deck cargo door, the wing box (the middle of the wing's chord within 1 m of the fuselage side), the main gear, the aft and the bulk cargo doors; wing: the main gear, the engine axis, the wing tip (the range's end, not for a chosen node); lengthwise: the centreline; engine: the nacelle axis; wing cross-section: the wing box, the main gear; engine cross-section: none (the fan is part of the engine's mesh, and its station in the model is a guess). The flap-track fairings are parts of the wing's mesh, not nodes, so they are left out. Labels are authored in model/section.ts ("At the wing box") rather than taken from node names, which read awkwardly after "At" ("Main landing gear, left"). Tick marks (a datalist), a 0.25 m snap to the nearer stop, previous/next arrows that also face the cut._
- [x] **Camera faces the cut:** turning a section on, changing its preset,
  scope or style, or jumping to a landmark flies the camera to look at the
  cut face from the cut-away side (along the plane's normal, raised and
  turned about 20 degrees so depth reads), framing the scope's kept part
  near the plane. Dragging the slider leaves the camera alone, as for
  Explode; a "Face the cut" button brings it back
  _Done: `sectionView` frames the kept points of what is cut near the cut (within half the cut face's size) from the cut-away side, turned 20 degrees two ways: up and to the left for a cross-section, up and toward the nose for a lengthwise cut. A slice is framed as a cut from its near face, at least the slab deep, as a 0.5 m slab of the nacelle holds none of its vertices. A first version scored eight turns to see past uncut parts (the pylon beside a gear leg); once only what is cut is drawn, that was no longer needed and was removed. The request is handled a frame later, once the new scope's ranges are in._
- [x] Tests on the real model: a fuselage cross-section cuts the fuselage,
  its floors and cargo spaces (D5) but leaves the wings and engines whole;
  ghosts are never picked, bounded or counted by `model:check`; a slice
  keeps only its slab (rays on either side miss, and hit the ghost-free
  scope inside); each landmark lies within its preset's range and the slider
  snaps to it; the camera view for a section looks along the normal at the
  kept side; the extended URL round-trips. Step 4's tests updated, not
  dropped: picking and Zoom to still skip what is cut away

  _Done: `model/section-model.test.ts` (12): D5 scopes for the fuselage and the wing; a cross-section through the nacelle cuts the fuselage but not the engine or wing, and a ray at the nacelle ahead of the cut picks the engine (not with the whole-aircraft cut); a 0.5 m slice at 12 m picks the fuselage at the slab and nothing 1 m either side; ghosts match the targets, sit outside the scene and are never hit; every preset's landmarks lie in range, in order, and snap; the cross-section view looks aft from the left and the lengthwise one from the left; a cut gear leg is in sight with the pylon not drawn; a fuselage cut draws neither wings, engines nor gear; wing and engine cross-sections cut both wings and the nacelle. Step 4's tests kept, on clips: the decks open, the leg (now with the leg as the scope) cut, clicks on the cut-away side miss, Zoom to. Unit tests for slices, clip targets, scopes, stops, ghosts and the view; the store (scope from the selection, faces on change, not on moving), the URL format and the control._
### 5. Exterior and interior views; cargo door animation
- [x] Interior view: a camera preset inside the main deck (and one in the
  lower deck), the fuselage skin faded or clipped so the cabin reads; orbit
  limited to stay inside. The wing roots' flat end caps show inside, beside the
  forward lower deck compartment's aft end (step 1): hide them from the lower
  deck view, or give the centre wing box its own shape
  _Done: "Main deck" and "Lower deck" presets (`inside` in `VIEW_PRESETS`, `model/interior.ts`). The camera stands at the deck's aft end looking forward, with a wider field of view (65°) and a closer near plane (0.1 m). It turns about a point 0.1 m ahead, so dragging looks around; scrolling walks along the deck and right-drag moves level. It is held in a room made from the deck's cargo space in 0.5 m slices (the middle 60 % of the width, a fifth to 70 % of the height), which follows the taper to the tail and the bulk compartment's raised floor. No skin fading was needed: from inside, the inner skin is the cabin wall. Instead the deck's own cargo space is not drawn there (it tinted everything and took every click), so the floor, skin and doors can be clicked. The lower deck view also hides the wings, whose root caps are the only thing reaching in; a centre wing box shape would need a sourced node. Any other camera move, Explode or a new aircraft leaves the interior; the interior presets are off while exploded. Not in the URL, like the other camera views._
- [x] Main deck cargo door: open and close, rotating about its hinge origin
  to the `estimated` angle from the AC's open-door clearance (P5), animated
  over about 1–2 s; the open state in the URL; the lower deck doors the same
  way if their clearances support it
  _Done: the forward and aft doors' figures also draw them open (5.27 m out and 2.04 m up, 5.19 m and 1.96 m), so all three outward doors open; the bulk door opens inward with no open position drawn, so it stays shut. The open-edge values are `manufacturer` dimensions in `geometry.yaml`. The layout turns each door about its hinge until its free edge points at the drawn edge, giving estimated angles of about 61° (main deck), 129° (forward) and 124° (aft). It writes them with the hinge axis as `opens` in the node's extras, and cuts a hole through the fuselage behind each of the three doors. The holes match the door panels, from the sill to the hinge and 6–9 cm inside the panel edges. The main deck door's hole used to stop at the top of the 2.58 m clear opening, leaving skin under the open door. Each hole's top and bottom edges are now exact: `shapes.py` moves the nearest segment onto each edge along the door. Before, the cut snapped to whole faces, which also left a 0.27 m lip above the main deck floor. GLB 486 → 529 kB. In the viewer (`model/doors.ts`, `scene/useDoors.ts`), "Open doors" turns the doors over 1.5 s, eased (at once for reduced motion or on load). The state is in the URL as `?doors=open` and is kept across option changes. It works with explode, section and the interior views, since doors turn and never move geometry._
- [x] Tests: the door's hinge line stays fixed while it turns; open and
  closed pick coverage; the interior preset frames the main deck
  _Done: `doors.test.ts` (hinge line fixed at every step, free edge up and out, exact return, a ray through each open door passes the skin into the hole behind it); pick coverage with the doors open; `interior.test.ts` (step 5 item 1); layout tests for the openings and the angles (direction within 5° of the drawn edge)._

### 6. System highlighting (after D4)
- [x] Research: which hydraulic, electrical and air-conditioning components the A330 has, from public sources (AC servicing points §5, TCDS, FAA handbook, Airbus public material); record what was found and what was not in `docs/research/a330-200f.md`
  _Done: "System components" in the research notes. The AC's ground service tables (§5-4) place the three hydraulic ground service panels and reservoirs, the RAT, an IDG per engine, the external power receptacles and the ground air connections; four EASA ADs (added to the register, `regulatory`) confirm the two packs, the RAT pressurising Green, the Trent 700's Green and Blue engine pumps and the Yellow system serving the cargo doors. Not found: any routing, pack or pump positions, the PW4000 pump arrangement. Some AC tables carry A330-300 positions; recorded as a conflict, moved 3.20 m forward._
- [x] Schematic nodes and meshes for the components the research supports (for example hydraulic reservoirs and engine-driven pumps, generators, air-conditioning packs), `estimated` positions with a basis, a distinct schematic material; main lines only as straight schematic links between them, not routed pipes
  _Done: 16 nodes (`50-system-components.yaml`: Green, Blue and Yellow subsystems with their reservoirs, RAT, four IDGs by engine option, external power receptacles, packs and ground air connections) and 11 relationships. Ten are drawn in an amber `schematic` material with `schematic: true` in their extras; the info panel says "Schematic, estimated". The packs and engine pumps are data only (no position source). No links drawn yet: the relationships carry them, and step 6's highlight decides whether straight links help. Zoom to no longer fails on a part no direction can see._
- [ ] Review in the browser: keep, trim, or fall back to (a) and record why
- [ ] "Highlight system" from the info panel and the tree: the system's drawn
  subtree plus its related nodes in a second colour, the rest dimmed (reuses
  `applyDimming`); clears with Escape or "Show all"
- [ ] Works with hide, isolate, filter, explode and section without
  conflicting states (one rule for which wins, written down and tested)
- [ ] Systems with no geometry say so in the panel ("no parts drawn"), rather
  than lighting up nothing

### 7. Docs and exit
- [ ] ADR 0007 for the exploded and section view conventions (offsets, extras,
  clipping), if D1 (b) is used; ADR 0005 amended for openings and inner skins
- [ ] `docs/architecture.md`, `docs/data-model.md`, the model README and the
  frontend README updated
- [ ] Gate: exploded and section views work on the fuselage and the gear, by
  test (`src/gate3.test.tsx` or in `explode`/`section` tests) and by hand on
  the live site
- [ ] Archive this tracker

## Out of scope (Phase 4 and later)
- Guided tours (Phase 4)
- Cargo loading system components, ULD outlines and loading/unloading
  sequences (see [ideas.md](ideas.md))
- Gear retraction, control-surface deflection animations
- Routed hydraulic, electrical and fuel lines (no public source; step 6 draws schematic links only)
- Splitting the wings and control-surface sets into left and right meshes
  (only if a step needs it)
- Second aircraft, comparison view, LOD and lazy loading (Phase 5)

## Pivots: if things don't go as planned

| Risk | Signal | Fallback |
|---|---|---|
| Cutting openings in lofts is fragile in the build script | Bad normals, holes in the wrong place, non-deterministic output | Draw the door frame as a separate ring and fade the skin panel behind it instead of cutting it |
| Section cuts are unreadable without caps | Hollow shells look like noise | Stencil-buffer caps for closed meshes only (fuselage, nacelles), or a semi-transparent section plane |
| Runtime explode directions look wrong | Parts fly through each other or off screen | Author overrides in `geometry.yaml` (D1 b) for the offending nodes |
| Clipping and transparency fight (dimmed parts, ghosted volumes) | Sorting artefacts, see-through floors | Disable depth-write only on dimmed parts; render ghosted volumes last; drop the ghost material for an outline |
| Interior geometry grows the GLB too much | GLB over about 1 MB, or slower first load | Keep interiors low-poly; split the interior into its own GLB loaded on first interior or section view (an early step toward Phase 5 lazy loading) |
| An AC interior figure has no dimension for a needed value | Only a drawing, no number | Read it off the figure as `estimated` with the basis stated, as for the lights; never present it as a specification |
| Ghosts cost too much to draw | Frame rate drops with a section on a large scope | Ghost only the scope's outer shells (the meshes the plane cuts), or draw ghost edges (`EdgesGeometry`) instead of surfaces |
| A thin slice reads as noise on hollow shells | Rings and slabs flicker or show gaps at grazing angles | Default to a thicker slab, or fall back to the single cut with ghosts for that preset |
| State combinations (isolate + explode + section + highlight + filter) multiply bugs | Tests for one view break another | One "view state" object in the store with a documented precedence, and a combined test matrix on the real model |

## Log

- 2026-12-18: Tracker drafted after Phase 2 closed. Problems P1–P5 found while planning: no interior geometry, gear parts are not nodes, no home for explode offsets, no geometry for systems, doors have no openings. Decisions D1–D4 open.
- 2026-12-18: D1–D4 decided: computed explode offsets with overrides; gear pieces become nodes; interior structure only (ULDs and loading system to ideas.md); schematic system parts first, falling back to subtree + related.

- 2026-12-18: Step 0: AC interior and door figures read and recorded; P5 corrected (8.45/8.13 m is door-to-engine clearance).
- 2026-12-18: Step 0 done: hollow lofts with openings in `shapes.py`, tested and checked in a trial Blender build.
- 2026-12-24: Step 1 data done: floor nodes and compartment lengths. Floor heights found in the AC ground clearance table (measured from floor level), so they are sourced, not estimated. `geometry: mesh` moves to the model item.
- 2026-12-24: Step 1 model done: hollow fuselage with the main deck door cut, floors and see-through cargo spaces. The belly fairing became an outside panel and the fin root moved up so neither shows inside; the wing roots still do, slightly (step 5). Pick coverage now expects the interior to be clickable only when isolated.
- 2026-12-29: Step 1 done: interior pickable from an interior view (skin hidden) in pick coverage; cargo-space material checked in the GLB. ULD item closed as not needed (D3).
- 2026-12-29: Step 2 data done: 14 gear part nodes named from the AC's gear description, tyre specs moved to the wheel nodes, three glossary terms.
- 2026-12-29: Step 2 done: gear legs are empties on their trunnions holding the 14 part objects, each on its pivot; same shapes. The right lockstay is out of sight from every preset (they look from the left) and is clickable once isolated.
- 2026-12-29: Step 3 item 1 done: `model/explode.ts` (worked-out offsets with authored overrides from `geometry.yaml` via glTF extras for the gear parts; exact restore at 0).
- 2026-12-29: Step 3 item 2 done: Explode toggle and slider; scope fixed at turn-on (selection's assembly or whole aircraft); animated, then framed. Whole aircraft anchored on the fuselage, offsets straight out from the parent's core; objects on both sides of the centreline (the wings) split into their two sides.
- 2026-12-29: Step 3 done: picking, highlight and Zoom to tested on the moved parts; fuselage, doors and gear come apart without overlap on the real model; exact restore; `?explode=<id>` in the URL.
- 2026-12-29: Step 4 done: section view with four presets and a slider; cut faces red on cut meshes only (no caps needed); picking and Zoom to skip the cut-away side; `?section=<preset>:<metres>`.
- 2026-12-30: Section view redesign planned with the user as step 4b (scoped cut, ghosted remainder, slice, landmark stops, camera facing the cut); D5 opened for what a scoped cut takes in. Caps, a 2D section panel, active-mode chips, toolbar grouping, hover labels and keyboard shortcuts noted in ideas.md.
- 2026-12-30: Step 4b done: sections cut one assembly with what lies inside it (D5 b, judged per assembly and near bounds), ghost what they cut away, slice, stop at landmarks and face the cut, looking past what is not cut.
- 2026-12-30: Step 4b revised with the user: a section draws only what it cuts (no "Whole aircraft"), wing and engine get lengthwise and cross-section cuts like the fuselage, slices have fixed thicknesses (5, 1.2, 2.5, 0.5 m); the camera's look-past-blockers scoring removed as no longer needed.
- 2026-12-30: Step 5 item 1 done: Main deck and Lower deck interior views; the camera looks around from where it stands, walks with the scroll wheel and stays inside the deck; the deck's own cargo space and (lower deck) the wings are not drawn there.
- 2026-12-30: Step 5 done: the main deck, forward and aft cargo doors open about their hinges to estimated angles from the AC's open-door figures, with openings cut behind the lower doors; `?doors=open`. The bulk door stays shut (opens inward, no open position drawn).
- 2026-12-30: Step 6 items 1–2 done: research into A330 system components (AC §5-4 service tables, four EASA ADs); ten system components drawn as amber schematic symbols at the AC's service points, with A330-300 table values moved 3.20 m forward; packs and engine pumps recorded without geometry.
