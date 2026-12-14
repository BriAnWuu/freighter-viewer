from __future__ import annotations

import copy
import json
import shutil
from pathlib import Path

import pytest
import yaml

from aircraft_research import build, model_layout, shapes
from aircraft_research.cli import main
from aircraft_research.loader import Paths, load_all
from aircraft_research.model_layout import LayoutError, make_layout, read_geometry

REPO = Paths.discover(Path(__file__).parent)
AIRCRAFT = "a330-200f"


# --- shapes -----------------------------------------------------------------------

SHAPES = {
    "box": {"type": "box", "center": [1, 2, 3], "size": [2, 1, 4]},
    "frustum": {"type": "frustum", "start": [0, 1, 0], "end": [0, 2, -5],
                "startRadius": 1, "endRadius": 0.5, "segments": 12},
    "wheel": {"type": "frustum", "start": [-0.2, 0.5, 0], "end": [0.2, 0.5, 0],
              "startRadius": 0.5, "endRadius": 0.5, "segments": 8},
    "slab": {"type": "slab", "corners": [[1, 0, 0], [1, 0, -4], [6, 0.5, -5], [6, 0.5, -3]],
             "thickness": [0.4, 0.1], "normal": "y"},
    "mirrored slab": {"type": "slab", "corners": [[-1, 0, 0], [-1, 0, -4], [-6, 0.5, -5],
                                                  [-6, 0.5, -3]],
                      "thickness": [0.4, 0.1], "normal": "y"},
    "fin": {"type": "slab", "corners": [[0, 8, -47], [0, 8, -56], [0, 17, -59], [0, 17, -55]],
            "thickness": [0.9, 0.3], "normal": "x"},
}


def _sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


@pytest.mark.parametrize("name", SHAPES)
def test_shapes_are_closed_and_face_outward(name: str) -> None:
    verts, faces = shapes.mesh(SHAPES[name])
    assert shapes.signed_volume(verts, faces) > 0
    centroid = [sum(v[i] for v in verts) / len(verts) for i in range(3)]
    edges: dict[tuple[int, int], int] = {}
    for f in faces:
        normal = _cross(_sub(verts[f[1]], verts[f[0]]), _sub(verts[f[2]], verts[f[0]]))
        outward = _sub(verts[f[0]], centroid)
        assert sum(normal[i] * outward[i] for i in range(3)) > 0, f"face {f} points inward"
        for a, b in zip(f, f[1:] + f[:1]):
            edges[(a, b)] = edges.get((a, b), 0) + 1
    # Closed and consistently wound: every edge is used once in each direction.
    assert all(edges.get((b, a)) == 1 for (a, b) in edges)
    assert all(n == 1 for n in edges.values())


def test_box_bounds() -> None:
    assert shapes.bounds(SHAPES["box"]) == ((0, 1.5, 1), (2, 2.5, 5))


def test_unknown_shape() -> None:
    with pytest.raises(ValueError, match="unknown shape type"):
        shapes.mesh({"type": "sphere"})


# --- the A330-200F layout ------------------------------------------------------------


@pytest.fixture(scope="module")
def inputs():
    result = load_all(REPO, [AIRCRAFT])
    sources = {s.item.id: s.item for s in result.sources}
    bundle = build.make_bundle(result.datasets[AIRCRAFT], sources)
    geometry_file = model_layout.geometry_path(REPO, AIRCRAFT)
    geometry = read_geometry(geometry_file, AIRCRAFT, set(sources))
    return geometry, bundle, set(sources)


@pytest.fixture(scope="module")
def layout(inputs) -> dict:
    geometry, bundle, _ = inputs
    return make_layout(geometry, bundle)


def _bounds(layout: dict, node_id: str, part: str | None = None):
    obj = next(o for o in layout["objects"] if o["id"] == node_id)
    boxes = [shapes.bounds(p["shape"]) for p in obj["parts"] if part in (None, p["name"])]
    lo = [min(b[0][i] for b in boxes) for i in range(3)]
    hi = [max(b[1][i] for b in boxes) for i in range(3)]
    return lo, hi


def _spec(bundle, node_id: str, key: str) -> float:
    specs = (bundle.aircraft.specifications if node_id == AIRCRAFT
             else next(n for n in bundle.nodes if n.id == node_id).specifications)
    return next(s.value for s in specs if s.key == key)


def test_committed_layout_is_current(layout: dict) -> None:
    committed = model_layout.layout_path(REPO, AIRCRAFT).read_text(encoding="utf-8")
    assert committed == model_layout.render(layout), (
        "layout.json is stale: run `aircraft-research model-layout` and `pnpm model`"
    )


def test_every_mesh_node_has_one_object(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    ids = [o["id"] for o in layout["objects"]]
    assert sorted(ids) == sorted(n.id for n in bundle.nodes if n.geometry == "mesh")


def test_fairing_nests_under_the_fuselage(layout: dict) -> None:
    parents = {o["id"]: o["parent"] for o in layout["objects"]}
    assert parents[f"{AIRCRAFT}.nose-gear-fairing"] == f"{AIRCRAFT}.fuselage"
    assert parents[f"{AIRCRAFT}.wings"] is None


def test_overall_dimensions_match_the_data(inputs, layout: dict) -> None:
    geometry, bundle, _ = inputs
    lo, hi = _bounds(layout, f"{AIRCRAFT}.fuselage")
    assert lo[2] == pytest.approx(-geometry.dimensions["fuselage-length"]["value"])
    assert hi[2] == pytest.approx(0)
    # The overall length ends at the fin tip, aft of the tail cone.
    lo, hi = _bounds(layout, f"{AIRCRAFT}.vertical-stabilizer")
    assert lo[2] == pytest.approx(-_spec(bundle, AIRCRAFT, "overall-length"))
    lo, hi = _bounds(layout, f"{AIRCRAFT}.wings")
    span = _spec(bundle, AIRCRAFT, "wingspan")
    assert (lo[0], hi[0]) == (pytest.approx(-span / 2), pytest.approx(span / 2))
    lo, hi = _bounds(layout, f"{AIRCRAFT}.vertical-stabilizer")
    assert hi[1] == pytest.approx(_spec(bundle, AIRCRAFT, "overall-height"), abs=0.3)


def test_gear_matches_the_data(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    lo, hi = _bounds(layout, f"{AIRCRAFT}.main-landing-gear-left")
    assert hi[0] == pytest.approx(_spec(bundle, AIRCRAFT, "main-gear-outer-width") / 2, abs=0.01)
    assert lo[1] == pytest.approx(0)  # tyres on the ground
    lo, hi = _bounds(layout, f"{AIRCRAFT}.main-landing-gear-right")
    assert lo[0] == pytest.approx(-_spec(bundle, AIRCRAFT, "main-gear-outer-width") / 2, abs=0.01)
    lo, _ = _bounds(layout, f"{AIRCRAFT}.nose-landing-gear")
    assert lo[1] == pytest.approx(0)


def test_engines_sit_at_their_sourced_clearance(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    for engine in ("pw4000", "trent-700"):
        clearance = _spec(bundle, f"{AIRCRAFT}.engine-left-{engine}", "nacelle-ground-clearance")
        intake = _spec(bundle, f"{AIRCRAFT}.engine-left-{engine}", "nose-to-intake")
        for side, sign in (("left", 1), ("right", -1)):
            lo, hi = _bounds(layout, f"{AIRCRAFT}.engine-{side}-{engine}", "nacelle")
            assert lo[1] == pytest.approx(clearance)
            assert hi[2] == pytest.approx(-intake)
            assert sign * (lo[0] + hi[0]) / 2 == pytest.approx(9.37)


def test_each_engine_type_has_its_own_nacelle(layout: dict) -> None:
    for engine, length, height in (("pw4000", 6.17, 3.16), ("trent-700", 7.32, 3.2)):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.engine-left-{engine}", "nacelle")
        assert hi[2] - lo[2] == pytest.approx(length)
        assert hi[1] - lo[1] == pytest.approx(height)


def test_doors_are_on_their_sides(layout: dict) -> None:
    def centre_x(node: str) -> float:
        lo, hi = _bounds(layout, f"{AIRCRAFT}.{node}")
        return (lo[0] + hi[0]) / 2

    assert centre_x("main-deck-cargo-door") > 0  # +X is the left side
    for door in ("fwd-cargo-door", "aft-cargo-door", "bulk-cargo-door"):
        assert centre_x(door) < 0


def test_layout_records_its_inputs(layout: dict) -> None:
    used = layout["inputs"]
    assert used["specifications"][f"{AIRCRAFT}#overall-length"] == 58.82
    assert used["dimensions"]["fuselage-height"]["confidence"] == "manufacturer"
    assert used["dimensions"]["fuselage-width"]["confidence"] == "estimated"
    assert "slats-span" in used["proportions"]


def test_missing_mesh_object_is_an_error(inputs) -> None:
    geometry, bundle, _ = inputs
    extra = bundle.nodes[1].model_copy(update={"id": f"{AIRCRAFT}.cargo-net", "parent_id": None})
    changed = bundle.model_copy(update={"nodes": [*bundle.nodes, extra]})
    with pytest.raises(LayoutError, match="cargo-net has geometry: mesh but no object"):
        make_layout(geometry, changed)


def test_spec_must_be_listed_under_from_data(inputs) -> None:
    geometry, bundle, _ = inputs
    changed = copy.deepcopy(geometry)
    changed.from_data[AIRCRAFT] = [k for k in changed.from_data[AIRCRAFT] if k != "wingspan"]
    with pytest.raises(LayoutError, match="wingspan is not listed under fromData"):
        make_layout(changed, bundle)


def test_inconsistent_data_is_caught(inputs) -> None:
    geometry, bundle, _ = inputs
    changed = copy.deepcopy(geometry)
    changed.dimensions["main-tyre-width"]["value"] = 0.8
    with pytest.raises(LayoutError, match="main-gear-outer-width does not match"):
        make_layout(changed, bundle)


def test_fin_must_end_at_the_overall_length(inputs) -> None:
    geometry, bundle, _ = inputs
    changed = copy.deepcopy(geometry)
    changed.dimensions["fin-tip-chord"]["value"] = 4.0
    with pytest.raises(LayoutError, match="does not end at overall-length"):
        make_layout(changed, bundle)


# --- geometry.yaml checks ---------------------------------------------------------------


def _geometry_problems(tmp_path: Path, sources: set[str], edit) -> list[str]:
    raw = yaml.safe_load(model_layout.geometry_path(REPO, AIRCRAFT).read_text(encoding="utf-8"))
    edit(raw)
    path = tmp_path / "geometry.yaml"
    path.write_text(yaml.safe_dump(raw), encoding="utf-8")
    try:
        read_geometry(path, AIRCRAFT, sources)
    except LayoutError as exc:
        return exc.problems
    return []


def test_repository_geometry_is_valid(tmp_path: Path, inputs) -> None:
    assert _geometry_problems(tmp_path, inputs[2], lambda raw: None) == []


@pytest.mark.parametrize(("edit", "expected"), [
    (lambda r: r["dimensions"]["fuselage-width"].pop("basis"),
     "dimension 'fuselage-width': 'estimated' needs a basis"),
    (lambda r: r["dimensions"]["fuselage-height"].pop("citations"),
     "dimension 'fuselage-height': 'manufacturer' needs at least one citation"),
    (lambda r: r["dimensions"]["fuselage-height"]["citations"][0].update(source="nope"),
     "dimension 'fuselage-height': unknown source 'nope'"),
    (lambda r: r["dimensions"]["fuselage-height"]["citations"][0].pop("locator"),
     "dimension 'fuselage-height': each citation needs a source and a locator"),
    (lambda r: r["dimensions"]["fuselage-height"].pop("unit"),
     "dimension 'fuselage-height': a number needs a unit"),
    (lambda r: r["dimensions"]["fuselage-height"].update(confidence="guess"),
     "dimension 'fuselage-height': confidence must be one of"),
    (lambda r: r.update(extra=1), "unknown top-level key 'extra'"),
    (lambda r: r.update(layout="quad-jet"), "layout 'quad-jet' is not one of"),
    (lambda r: r["proportions"].update({"slats-span": "most"}),
     "proportion 'slats-span' must be a number or a [from, to] pair"),
])
def test_geometry_rules(tmp_path: Path, inputs, edit, expected: str) -> None:
    problems = _geometry_problems(tmp_path, inputs[2], edit)
    assert any(p.startswith(expected) for p in problems), problems


# --- CLI ----------------------------------------------------------------------------------


def test_cli_writes_and_checks(tmp_path: Path, capsys) -> None:
    shutil.copytree(REPO.data, tmp_path / "data", ignore=shutil.ignore_patterns("dist"))
    models = tmp_path / "assets" / "3d-models" / AIRCRAFT
    models.mkdir(parents=True)
    shutil.copy(model_layout.geometry_path(REPO, AIRCRAFT), models)
    root = ["--root", str(tmp_path)]

    assert main([*root, "model-layout", "--check"]) == 1
    assert "is stale" in capsys.readouterr().out
    assert main([*root, "model-layout"]) == 0
    assert json.loads((models / "layout.json").read_text())["aircraft"] == AIRCRAFT
    assert main([*root, "model-layout", "--check"]) == 0
    assert "is up to date" in capsys.readouterr().out
