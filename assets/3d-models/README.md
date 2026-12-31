# 3D models

One folder per aircraft, plus the shared Blender build script. Conventions
(names, nesting, frame, units) are in
[ADR 0005](../../docs/decisions/0005-3d-model-conventions.md).

| File | Role | Edited by |
|---|---|---|
| `<id>/geometry.yaml` | Construction dimensions with sources or a basis, outlines measured from drawings (`profiles`, always estimated), and visual proportions | Hand |
| `<id>/layout.json` | Every object and shape of the placeholder model, in the ADR 0005 frame (committed, reviewed in diffs) | `aircraft-research model-layout` |
| `<id>/<id>.glb` | The model the viewer loads, meshopt-compressed (committed: CI has no Blender) | `pnpm model` |
| `build_placeholder.py` | Turns a `layout.json` into a GLB, run headless in Blender | Hand |

## Build

Needs Blender (4.3 or later) and the Python and Node setups from the
[architecture doc](../../docs/architecture.md#development-environment):

```sh
cd src/frontend
pnpm model             # layout.json, then Blender, then gltf-transform -> <id>/<id>.glb
pnpm model -- --blend  # also save <id>/<id>-placeholder.blend (git-ignored) to refine by hand
```

`pnpm model` runs three steps:

1. `aircraft-research model-layout` reads `geometry.yaml` and the research data
   (values listed under `fromData`), checks them, and writes `layout.json`.
2. Blender runs `build_placeholder.py`: one empty per node, named with its ID,
   at the node's origin, and one mesh per part named `<id>/<part>`.
3. gltf-transform deduplicates and compresses with meshopt. Nothing is joined
   or flattened, so the ID-named objects survive.

Set `BLENDER` if Blender is not at `/Applications/Blender.app` or on `PATH`,
and `PYTHON` for a Python other than `scripts/data-processing/.venv`. The build
is deterministic: rebuilding from the same layout gives the same bytes.

## Checks

- `aircraft-research model-layout --check` (research-data CI) fails when
  `layout.json` no longer matches `geometry.yaml` and the data.
- `src/model/model.test.ts` (frontend CI) fails when the GLB was built from an
  older layout (the layout's `contentHash` is stored in the GLB's scene extras),
  when a mesh has no node-ID ancestor, or when the objects and the `mesh`
  nodes differ.

After changing `geometry.yaml` or a specification it uses, run `pnpm model`
and commit `layout.json` and the GLB together.

## Notes

- Blender's glTF importer cannot open meshopt-compressed files. To look at the
  model in Blender, use `--blend`.
- The fuselage and its fairings are smooth lofts through the outlines in
  `profiles`. The fuselage is hollow (an inner skin `fuselage-wall` inside the
  outer one) from just ahead of the cargo doors to the aft end of the main deck
  compartment; the belly fairing is a panel outside it, so nothing fills the
  cavity. The wings and tail have a generic aerofoil section (the AC gives
  none), and their control surfaces have the panels drawn in the AC's views; the
  panels lie on the surface, which is not cut out under them. The two engine
  types have their own nacelles, drawn through the AC's sections; the fan's depth
  and blade count are not real data, and one pylon shape serves both. The landing
  gear has its main parts only: no gear doors, brakes or pipes. Each leg is an
  empty on its trunnion holding one object per part node (shock strut, bogie
  beam, sidestay, lockstay, dragstay, torque link, wheels), each with its origin
  on its pivot: the bogie beam and wheels at the beam's middle, the sidestay and
  dragstay where they meet the airframe, the lockstay and torque link where
  they meet the strut. The gear parts carry authored exploded-view offsets
  (`explode` in `geometry.yaml`, ADR 0005 §4), as they share centres the
  viewer cannot part them by: the struts stay, the wheels and bogie beam drop,
  the braces and links move off along their thin axis. The doors and
  windows are panels on the skin. A cargo door's origin is on its hinge line,
  the top edge, and a crew door's is on its front edge. The three cargo doors
  that swing up and out (main deck, forward and aft) have a hole the shape of
  the door panel cut through both skins behind them (from the sill to the hinge,
  a few centimetres inside the panel's edges, so the closed door covers it; the
  main deck door's reaches above its 2.58 m clear opening to its hinge near the
  crown), and carry how they open (`opens` in the
  node's extras: the hinge axis, fore and aft, and the angle in degrees). The
  angle is worked out by the layout, `estimated`: the door turns until its free
  edge points where section A-A of the AC's door clearance figure draws it.
  The bulk door opens inward and has no open position drawn, so it has
  neither.
- Inside: the main deck and lower deck floors at the heights the AC gives at
  the cargo door sills, and the cargo compartments above them as see-through
  spaces (the `cargo-space` material), placed from the doors and the AC's
  compartment lengths. The floors rise where the tail narrows, as the bulk
  compartment's does. The wing roots end in a flat cap that reaches up to
  0.3 m into the cavity beside the forward compartment's aft end.
- Exterior lights, antennas and probes are small simple shapes (blades, discs,
  domes, rods) at positions read from the AC's lighting and antenna drawings,
  which have no dimensions: the positions are estimates (`profiles`) and the
  sizes typical, not measured (`proportions`). Each starts a little inside the
  surface it stands on. The lights' colors follow the data's specifications.
  The weather radar and the ILS antennas, under the radome, are not drawn.
- System components (Phase 3 step 6) are drawn schematically, in their own
  amber `schematic` material, and carry `schematic: true` in the node's
  extras so the viewer can say so: the three hydraulic reservoirs (upright
  cylinders), the ram air turbine (in the right wing's third flap-track
  fairing), one integrated drive generator per engine and engine type (under
  its cowl, inside its oil filling connection), the external power receptacles
  (on the nose-gear fairing's underside, just left of the centreline) and the ground
  air connections (discs on the underside). Each stands at the point the AC's ground service tables give: a
  service connection or access door, not the component itself. Tables that
  carry A330-300 values are moved 3.20 m forward (`a330-300-table-offset`).
  Sizes are symbols, not measurements, and no lines are drawn between them:
  no public source gives routing. The layout checks each point against the
  fuselage, fairing or nacelle it should be in or on.
