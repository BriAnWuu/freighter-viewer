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
  `profiles`. The wings and tail have a generic aerofoil section (the AC gives
  none), and their control surfaces have the panels drawn in the AC's views; the
  panels lie on the surface, which is not cut out under them. The two engine
  types have their own nacelles, drawn through the AC's sections; the fan's depth
  and blade count are not real data, and one pylon shape serves both. The landing
  gear has its main parts only: no gear doors, brakes or pipes. The doors and
  windows are closed panels on the skin, with no openings behind them; a
  cargo door's origin is on its hinge line, the top edge, and a crew door's is on its
  front edge.
- Exterior lights, antennas and probes are small simple shapes (blades, discs,
  domes, rods) at positions read from the AC's lighting and antenna drawings,
  which have no dimensions: the positions are estimates (`profiles`) and the
  sizes typical, not measured (`proportions`). Each starts a little inside the
  surface it stands on. The lights' colors follow the data's specifications.
  The weather radar and the ILS antennas, under the radome, are not drawn.
