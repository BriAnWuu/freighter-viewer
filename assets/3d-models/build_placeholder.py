"""Build a placeholder GLB from a layout.json (Phase 1 step 3, D1).

Run headless; ``pnpm model`` in src/frontend does it for you:

    Blender --background --factory-startup --python build_placeholder.py -- \\
        <layout.json> <out.glb> [<out.blend>]

The layout (``aircraft-research model-layout``) says where every shape goes.
This script only turns it into Blender objects and exports them:

- one empty per node, named with the node ID, at the node's origin (pivot);
- one mesh per part under it, named ``<node-id>/<part>`` (ADR 0005 §2);
- nested nodes (the nose-gear fairing under the fuselage) parented in turn;
- an authored exploded-view offset (``explode``, decision D1 b of Phase 3) and
  how a door opens (``opens``: the hinge axis through the origin and the opening
  angle in degrees, Phase 3 step 5), as the empty's custom properties, which the
  exporter writes to the node's extras. They stay in the glTF frame: custom
  properties are not converted.

The layout is in the glTF frame (+Y up, +Z nose, +X left). Blender is +Z up,
so a point (x, y, z) goes in as (x, -z, y) and the glTF exporter turns it
back. The layout's contentHash is written to the scene's extras, which a
frontend test compares with the committed layout.

Pass a third path to also save the .blend, for refining by hand.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import bpy

# shapes.py is standard-library only, so Blender's own Python can import it.
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "scripts" / "data-processing"))
from aircraft_research import shapes  # noqa: E402

MATERIALS = {
    "structure": (0.82, 0.84, 0.86, 1.0),
    "control": (0.55, 0.64, 0.74, 1.0),
    "engine": (0.48, 0.50, 0.53, 1.0),
    "engine-dark": (0.16, 0.17, 0.19, 1.0),
    "gear": (0.62, 0.64, 0.67, 1.0),
    "tyre": (0.12, 0.12, 0.13, 1.0),
    "glass": (0.05, 0.07, 0.10, 1.0),
    "door": (0.50, 0.56, 0.63, 1.0),
    "antenna": (0.22, 0.23, 0.25, 1.0),
    "probe": (0.70, 0.72, 0.75, 1.0),
    "light": (0.97, 0.96, 0.88, 1.0),
    "light-red": (0.85, 0.10, 0.10, 1.0),
    "light-green": (0.10, 0.70, 0.25, 1.0),
    "floor": (0.36, 0.38, 0.40, 1.0),
    # Cargo spaces are ghosted: see-through, so the floors and the skin show through.
    "cargo-space": (0.35, 0.62, 0.85, 0.18),
    # System components drawn as symbols (Phase 3 step 6): a colour no modelled
    # structure uses, so they are not mistaken for it.
    "schematic": (0.95, 0.62, 0.10, 1.0),
}


def to_blender(p):
    x, y, z = p
    return (x, -z, y)


def material(name: str) -> bpy.types.Material:
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Base Color"].default_value = MATERIALS[name]
        bsdf.inputs["Roughness"].default_value = 0.6
        alpha = MATERIALS[name][3]
        if alpha < 1:
            # The glTF exporter writes alphaMode BLEND from the Alpha input.
            bsdf.inputs["Alpha"].default_value = alpha
            mat.surface_render_method = "BLENDED"
            # One-sided, so from inside a cargo space its far walls neither hide nor
            # catch clicks meant for what is behind them.
            mat.use_backface_culling = True
    return mat


def make_object(obj: dict, parent: bpy.types.Object | None, parent_origin) -> bpy.types.Object:
    empty = bpy.data.objects.new(obj["id"], None)
    empty.empty_display_type = "PLAIN_AXES"
    empty.empty_display_size = 0.5
    bpy.context.scene.collection.objects.link(empty)
    origin = obj["origin"]
    empty.parent = parent
    empty.location = to_blender([origin[i] - parent_origin[i] for i in range(3)])
    if "explode" in obj:
        empty["explode"] = [float(v) for v in obj["explode"]]
    if "opens" in obj:
        empty["opens"] = {"axis": [float(v) for v in obj["opens"]["axis"]],
                          "angle": float(obj["opens"]["angle"])}
    if obj.get("schematic"):
        empty["schematic"] = True

    for part in obj["parts"]:
        name = f"{obj['id']}/{part['name']}"
        verts, faces = shapes.mesh(part["shape"])
        local = [to_blender([v[i] - origin[i] for i in range(3)]) for v in verts]
        # (x, y, z) -> (x, -z, y) is a rotation, so the outward winding is kept.
        data = bpy.data.meshes.new(name)
        data.from_pydata(local, [], faces)
        data.validate()
        data.materials.append(material(part.get("material", obj["material"])))
        for poly in data.polygons:
            poly.use_smooth = shapes.is_smooth(part["shape"], list(poly.vertices))
        # Keep real edges crisp, such as a wing's trailing edge.
        data.set_sharp_from_angle(angle=math.radians(40))
        mesh = bpy.data.objects.new(name, data)
        bpy.context.scene.collection.objects.link(mesh)
        mesh.parent = empty
        if mesh.name != name or empty.name != obj["id"]:
            raise SystemExit(f"Blender renamed {name!r}: names must be unique")
    return empty


def main() -> None:
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    if len(args) not in (2, 3):
        raise SystemExit("usage: ... --python build_placeholder.py -- <layout.json> <out.glb> [<out.blend>]")
    layout = json.loads(Path(args[0]).read_text(encoding="utf-8"))

    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = layout["aircraft"]
    scene["layoutHash"] = layout["contentHash"]
    scene.unit_settings.system = "METRIC"

    by_id = {o["id"]: o for o in layout["objects"]}
    built: dict[str, bpy.types.Object] = {}

    def build(obj: dict) -> bpy.types.Object:
        if obj["id"] not in built:
            pid = obj["parent"]
            parent = build(by_id[pid]) if pid else None
            parent_origin = by_id[pid]["origin"] if pid else [0, 0, 0]
            built[obj["id"]] = make_object(obj, parent, parent_origin)
        return built[obj["id"]]

    for obj in layout["objects"]:
        build(obj)

    if len(args) == 3:
        bpy.ops.wm.save_as_mainfile(filepath=str(Path(args[2]).resolve()))

    bpy.ops.export_scene.gltf(
        filepath=str(Path(args[1]).resolve()),
        export_format="GLB",
        export_yup=True,
        export_extras=True,
        export_apply=False,
        export_cameras=False,
        export_lights=False,
        export_animations=False,
        export_materials="EXPORT",
        use_visible=False,
        use_selection=False,
    )
    print(f"built {len(built)} objects into {args[1]}")


main()
