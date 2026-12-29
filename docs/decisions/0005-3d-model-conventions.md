# ADR 0005: 3D model conventions

- Status: accepted
- Date: 2026-12-09

## Context

Phase 1 links each mesh in the GLB to a node in the research data by ID
(CLAUDE.md §5.2, ADR 0001). Planning Phase 1 found five gaps that would have
broken this link or left the model unchecked:

1. Three.js removes `.`, `/`, `:`, `[` and `]` from object names when it loads a
   glTF, so `a330-200f.slats` becomes `a330-200fslats`. It also adds `_1`,
   `_2` to duplicate names. A lookup of `object.name` against node IDs
   finds nothing.
2. One node often needs many meshes. `a330-200f.slats` is several panels on
   each wing, but glTF names must be unique. Listing every panel in the data
   (`modelObjects`) would tie the research data to the model's internals.
3. "Which nodes must have a mesh" cannot be inferred from the tree.
   `a330-200f.fuselage` has a child but needs its own mesh, while
   `a330-200f.wings` is a subsystem with no children that also needs one.
4. The model needs dimensions the research data does not hold, such as
   fuselage height, door positions and the wing and tail planform.
5. Nothing fixed the model's origin, axes or units, which the dimensions
   overlay and any later model must share.

This ADR applies to every aircraft and to models built by script or by hand.

## Decision

### 1. Resolve IDs from the original glTF name

- Each interactive object's glTF node name is its node ID (CLAUDE.md §5.2).
- The viewer reads the ID from `object.userData.name`, falling back to
  `object.name`. GLTFLoader stores the unmodified glTF name in
  `userData.name` whenever it sanitizes a name. This was checked against
  three r187 with a test file containing `a330-200f.slats` and duplicate
  children.
- The viewer never looks up a node by `object.name` and never uses drei's
  `nodes` map from `useGLTF`, which is keyed by the sanitized names.

### 2. One object per node; meshes hang under it

- A node with geometry has **one object named with its ID**. That object is
  either the mesh itself or an empty whose children are the meshes.
- An object may also be an empty that holds only the objects of its child
  nodes, with no meshes of its own: a gear leg on its trunnion, whose parts are
  nodes (Phase 3, step 2). The mesh ↔ data check counts the meshes under an
  object for its node, so such a leg passes; the layout refuses an object with
  neither parts nor objects under it.
- Child meshes have free names. The convention is `<node-id>/<part>`, for
  example `a330-200f.slats/left-3`. `/` cannot appear in an ID, so a child
  name is never mistaken for one.
- **A hit resolves to the nearest ancestor whose name is a node ID**,
  including the object itself. Nodes nest the same way in the model as in
  the tree, where useful: `a330-200f.nose-gear-fairing` can sit under
  `a330-200f.fuselage`, and a click on it selects the fairing.
- `modelObjects` stays in the schema for the rare case where one node's
  objects cannot share a parent (for example instances spread across the
  scene). It should normally be empty.

### 3. Nodes declare their geometry (schema 1.2.0)

Each node has an optional `geometry` field:

| Value | Meaning |
|---|---|
| `mesh` | The model must contain an object for this node under the default options. For a non-default option (e.g. `engine: trent-700`) a missing object is allowed (ADR 0002), though the A330-200F builds both engines. |
| `none` | The node has no object of its own. It is shown through its descendants (systems, grouping subsystems) or is not modelled yet (the cargo compartments, until Phase 3). |

- Unset is allowed only while a node is `planned`. `validate` warns about a
  researched node without it, and CI fails on warnings (`--strict`).
- The mesh ↔ data check (Phase 1, step 5) fails when:
  - an object has no node-ID ancestor (a mesh without data)
  - a `mesh` node in the default configuration has no object, or no mesh
    under its object (data without a mesh)
  - an object is named after a node that declares `none`
- This replaces the leaf-node rule and allowlist first proposed in the
  Phase 1 tracker. That rule needed 14 allowlist entries out of 45 nodes and
  still missed the fuselage and the wings.

### 4. Construction dimensions live next to the model

- `assets/3d-models/<aircraft-id>/geometry.yaml` holds the dimensions used
  only to build the model. Each value carries a confidence and a citation
  with a locator, or a `basis` if estimated, as in the research data.
  `confirm: true` marks a reading of a drawing whose end points the figure
  does not label.
- Values that are already specifications in the research data are listed by
  node ID and key under `fromData`, and the build reads them from the
  compiled bundle. They are not copied.
- These values are not shown in the viewer. Once a value is confirmed and
  useful to readers, move it into the research data as a specification and
  reference it from `fromData`.
- `explode` holds authored exploded-view offsets (Phase 3, decision D1 b):
  node ID → `[x, y, z]` in metres at full explode, in the frame of §5. The
  viewer otherwise works each object's offset out from the drawn model
  (`src/frontend/src/model/explode.ts`); an authored one replaces it, for
  objects whose worked-out direction is wrong (gear parts that share a
  centre). The layout carries each offset on its object, and the model
  carries it in the node object's glTF extras as `explode`, so a hand-built
  model can do the same. Presentation only, never evidence.

### 5. Frame, units and attitude

| | Convention |
|---|---|
| Units | Metres; 1 glTF unit = 1 m |
| Axes (glTF) | +Y up, +Z toward the nose, +X to the aircraft's left (port). This is the glTF default "front faces +Z". In Blender: nose toward −Y, up +Z, port +X; the exporter converts. |
| Origin | On the ground plane, on the centreline, directly below the nose tip. A point *d* metres "from the nose" in the AC is at z = −*d*. |
| Attitude | Built level (0° pitch) with heights from the AC's maximum-ramp-weight, forward-CG column. The A330-200F's published ground attitude is about 0.5–0.6° (`a330-200f.nose-gear-fairing`); the model ignores it. |
| Pivots | Object origins on the real motion axis where cheap: gear trunnions, door hinge lines, control-surface hinge lines (CLAUDE.md §5.1). |

The dimensions overlay is drawn from the specifications in the bundle in this
frame, not from mesh bounds, so it stays correct if the mesh is coarse.

## Consequences

- One ID resolver (nearest named ancestor, reading `userData.name`) serves
  hover, click, highlight and the mesh ↔ data check.
- Adding a mesh to an existing node needs no data change. Adding a node with
  geometry needs `geometry: mesh` and an object with its ID.
- The schema moves to 1.2.0, an additive change: older bundles still parse.
- A hand-built Blender model must follow the same names, nesting, frame and
  units. The build script (if used) and the check enforce them.
- `geometry.yaml` has its own small format. *Amended 2026-12-11 (Phase 1
  step 3):* `aircraft-research model-layout` now checks it (evidence rules,
  known sources, known keys) and turns it into `layout.json`, which CI
  checks. If it grows further, move the checks to a Pydantic model.
