from __future__ import annotations

import copy
import json
import math
import shutil
from pathlib import Path

import pytest
import yaml

from aircraft_research import build, model_layout, shapes
from aircraft_research.cli import main
from aircraft_research.loader import Paths, load_all
from aircraft_research.model_layout import LayoutError, Profile, make_layout, read_geometry

REPO = Paths.discover(Path(__file__).parent)
AIRCRAFT = "a330-200f"


# --- shapes -----------------------------------------------------------------------

SHAPES = {
    "box": {"type": "box", "center": [1, 2, 3], "size": [2, 1, 4]},
    "frustum": {"type": "frustum", "start": [0, 1, 0], "end": [0, 2, -5],
                "startRadius": 1, "endRadius": 0.5, "segments": 12},
    "wheel": {"type": "frustum", "start": [-0.2, 0.5, 0], "end": [0.2, 0.5, 0],
              "startRadius": 0.5, "endRadius": 0.5, "segments": 8},
    "loft": {"type": "loft", "segments": 16, "exponent": 2,
             "sections": [[0, 3, 1, 1, 1], [-2, 3, 2, 2, 1.5], [-5, 3, 1.5, 1, 1]]},
    "pointed loft": {"type": "loft", "segments": 16, "exponent": 2.6,
                     "sections": [[0, 3, 0, 0, 0], [-2, 3, 2, 2, 1.5], [-5, 3, 0, 0, 0]]},
    # A slab narrowing aft, like a floor in a tapering fuselage.
    "prism": {"type": "prism", "sections": [
        [0, [[-2, 1], [2, 1], [2, 1.2], [-2, 1.2]]],
        [-4, [[-2, 1], [2, 1], [2, 1.2], [-2, 1.2]]],
        [-6, [[-1, 1.1], [1, 1.1], [1, 1.3], [-1, 1.3]]]]},
}


def _foil(start: float, end: float, **extra) -> dict:
    """A 4 m chord, 1 m thick surface, 3 m across; the leading edge is at z = 0."""
    return {"type": "foil", "normal": [0, 1, 0], "chordwise": 16, **extra,
            "sections": [[[x, 0, 0], [x, 0, -4], 1, start, end] for x in (0, 3)]}


FOILS = {
    "whole": _foil(0, 1),
    "leading edge panel": _foil(0, 0.2, proud=0.03),
    "trailing edge panel": _foil(0.7, 1, proud=0.03),
    "upper panel": _foil(0.5, 0.7, proud=0.03, upperOnly=True),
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


@pytest.mark.parametrize("name", FOILS)
def test_foils_are_closed_and_face_outward(name: str) -> None:
    # A foil is not convex, so check its volume and edges, not each face.
    verts, faces = shapes.mesh(FOILS[name])
    assert shapes.signed_volume(verts, faces) > 0
    edges = [(a, b) for f in faces for a, b in zip(f, f[1:] + f[:1])]
    assert len(set(edges)) == len(edges)
    assert all((b, a) in set(edges) for a, b in edges)


def test_foil_has_its_chord_and_thickness() -> None:
    lo, hi = shapes.bounds(FOILS["whole"])
    assert (lo[0], lo[2], hi[0], hi[2]) == pytest.approx((0, -4, 3, 0))
    assert hi[1] - lo[1] == pytest.approx(1, abs=0.01)


def test_panels_lie_on_the_surface_they_cover() -> None:
    lo, hi = shapes.bounds(FOILS["leading edge panel"])
    assert hi[2] == pytest.approx(0.03)  # stands proud ahead of the leading edge
    assert lo[2] == pytest.approx(-0.8)
    lo, hi = shapes.bounds(FOILS["upper panel"])
    assert lo[1] > 0  # on the upper side only
    assert hi[1] == pytest.approx(shapes.foil_half_thickness(0.5) + 0.03)


SHELL = {"type": "shell",
         "outer": [[[2, 0, z], [2.2, 1, z], [2, 2, z]] for z in (0, -1, -2)],
         "inner": [[[1.9, 0, z], [2.1, 1, z], [1.9, 2, z]] for z in (0, -1, -2)]}

CLOSED = {
    "shell": SHELL,
    "mirrored shell": {**SHELL, "mirror": True},
    "hollow": {"type": "revolve", "center": [5, 2, -10], "segments": 16, "rake": 4, "raked": [2, 3],
               "outline": [[1, 0, 0], [1, 0.8, 0], [0, 0.9, 0], [0, 1, 0], [2, 1.2, 0.1], [4, 0.5, 0],
                           [4, 0, 0]]},
    "across": {"type": "revolve", "axis": "x", "center": [5, 2, -10], "segments": 16,
               "outline": [[-1, 0, 0], [-1, 1, 0], [1, 1, 0], [1, 0, 0]]},
    "upright": {"type": "revolve", "axis": "y", "center": [5, 2, -10], "segments": 16,
                "outline": [[0, 0, 0], [0, 1, 0], [3, 0.5, 0], [3, 0, 0]]},
    "fan": {"type": "fan", "center": [5, 2, -10], "blades": 12, "hub": 0.4, "tip": 1.2,
            "chord": 0.25},
}


@pytest.mark.parametrize("name", CLOSED)
def test_turned_and_shell_shapes_are_closed_and_face_outward(name: str) -> None:
    verts, faces = shapes.mesh(CLOSED[name])
    assert shapes.signed_volume(verts, faces) > 0
    edges = [(a, b) for f in faces for a, b in zip(f, f[1:] + f[:1])]
    assert len(set(edges)) == len(edges)
    assert all((b, a) in set(edges) for a, b in edges)


def test_revolve_is_centred_and_deeper_below() -> None:
    lo, hi = shapes.bounds(CLOSED["hollow"])
    assert (lo[0], hi[0]) == pytest.approx((3.8, 6.2))
    assert (lo[1], hi[1]) == pytest.approx((2 - 1.3, 2 + 1.2))
    assert lo[2] == pytest.approx(-14)


def test_revolve_must_close_on_the_axis() -> None:
    with pytest.raises(ValueError, match="on the axis"):
        shapes.mesh({**CLOSED["hollow"], "outline": [[0, 1, 0], [1, 0, 0]]})


def test_box_bounds() -> None:
    assert shapes.bounds(SHAPES["box"]) == ((0, 1.5, 1), (2, 2.5, 5))


def test_loft_reaches_its_sections() -> None:
    # Widest section: half-width 2, 2 up and 1.5 down from y = 3.
    assert shapes.bounds(SHAPES["loft"]) == ((-2, 1.5, -5), (2, 5, 0))


def test_only_the_skin_of_a_loft_is_smooth() -> None:
    loft = SHAPES["loft"]
    _, faces = shapes.mesh(loft)
    assert [len(f) for f in faces if not shapes.is_smooth(loft, f)] == [16, 16]  # the end caps
    assert not shapes.is_smooth(SHAPES["box"], shapes.mesh(SHAPES["box"])[1][0])


def test_a_loft_cannot_close_in_the_middle() -> None:
    sections = [[0, 0, 1, 1, 1], [-1, 0, 0, 0, 0], [-2, 0, 1, 1, 1]]
    with pytest.raises(ValueError, match="only the ends"):
        shapes.mesh({"type": "loft", "segments": 8, "sections": sections})


# A pointed fuselage-like loft, hollow from z = -2 to -10, with a door on each side.
HOLLOW = {"type": "loft", "segments": 24, "exponent": 2,
          "sections": [[0, 3, 0, 0, 0], [-2, 3, 2, 2, 2], [-12, 3, 2, 2, 2], [-14, 3, 0, 0, 0]],
          "hollow": [-1.5, -10.5], "wall": 0.1}
DOOR = {"side": "left", "z": [-3, -5], "y": [2.5, 4.5]}


def _edge_counts(faces: list[list[int]]) -> dict[tuple[int, int], int]:
    counts: dict[tuple[int, int], int] = {}
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            counts[(a, b)] = counts.get((a, b), 0) + 1
    return counts


def _assert_closed(faces: list[list[int]]) -> None:
    """Every edge is used once in each direction: closed, and wound consistently."""
    counts = _edge_counts(faces)
    assert all(c == 1 for c in counts.values())
    assert all((b, a) in counts for a, b in counts)


@pytest.mark.parametrize("openings", [[], [DOOR], [DOOR, {**DOOR, "side": "right"}]],
                         ids=["no opening", "one door", "both sides"])
def test_hollow_loft_is_a_closed_shell(openings: list) -> None:
    shape = {**HOLLOW, "openings": openings}
    verts, faces = shapes.mesh(shape)
    _assert_closed(faces)
    solid = shapes.signed_volume(*shapes.mesh({**HOLLOW, "hollow": None}))
    # The cavity is the loft through the inner sections (the section 1.5 m from the
    # nose is interpolated: half-width 1.5, less the wall).
    cavity = shapes.signed_volume(*shapes.mesh({"type": "loft", "segments": 24, "sections": [
        [-1.5, 3, 1.4, 1.4, 1.4], [-2, 3, 1.9, 1.9, 1.9], [-10.5, 3, 1.9, 1.9, 1.9]]}))
    volume = shapes.signed_volume(verts, faces)
    if not openings:
        assert volume == pytest.approx(solid - cavity)
    else:  # each door takes a little wall away
        assert solid - cavity - 0.5 * len(openings) < volume < solid - cavity
    assert shapes.bounds(shape) == shapes.bounds({**HOLLOW, "hollow": None})


def test_hollow_loft_without_openings_keeps_its_outside() -> None:
    verts, _ = shapes.mesh(HOLLOW)
    outer = [v for v in verts if abs(v[0]) > 1.95 and -12 <= v[2] <= -2]
    assert outer  # the outer skin is still at the full half-width
    inner_x = max(abs(v[0]) for v in verts
                  if -10.5 <= v[2] <= -2 and v[1] == 3 and abs(v[0]) < 1.99)
    assert inner_x == pytest.approx(1.9)


def test_opening_cuts_through_both_skins() -> None:
    verts, faces = shapes.mesh({**HOLLOW, "openings": [DOOR]})

    def centre(f: list[int]) -> tuple[float, ...]:
        return tuple(sum(verts[i][k] for i in f) / len(f) for k in range(3))

    def radii(f: list[int]) -> set[float]:
        return {round(math.hypot(verts[i][0], verts[i][1] - 3), 6) for i in f}

    inside = [f for f in faces if (c := centre(f))[0] > 0
              and -5 - 1e-9 <= c[2] <= -3 + 1e-9 and 2.5 - 1e-9 <= c[1] <= 4.5 + 1e-9]
    # No skin is left inside the door, outer or inner: only the rim, which runs
    # through the wall (from the outer skin to the inner) on its four edges.
    rim = [f for f in inside if radii(f) == {2.0, 1.9}]
    assert rim and len(rim) == len(inside)
    for f in rim:
        # Its outer edge is on the door's outline; the inner one follows the angle.
        outer = [i for i in f if round(math.hypot(verts[i][0], verts[i][1] - 3), 6) == 2.0]
        ys = {round(verts[i][1], 9) for i in outer}
        zs = {round(verts[i][2], 9) for i in outer}
        assert ys <= {2.5} or ys <= {4.5} or zs <= {-3} or zs <= {-5}, f
    # The right side is untouched: its outer skin still covers the same place.
    assert any(sum(verts[i][0] for i in f) / len(f) < -1.95
               and -5 < sum(verts[i][2] for i in f) / len(f) < -3 for f in faces)


def test_opening_edges_lie_on_the_requested_heights() -> None:
    """The segments nearest the top and bottom edges move onto them along the door."""
    verts, _ = shapes.mesh({**HOLLOW, "openings": [DOOR]})
    outer = [v for v in verts if v[0] > 0 and -5 - 1e-9 <= v[2] <= -3 + 1e-9
             and math.hypot(v[0], v[1] - 3) > 1.95]
    for height in DOOR["y"]:
        assert any(abs(v[1] - height) < 1e-9 for v in outer), height
    # Away from the door the loft is as before.
    plain, _ = shapes.mesh(HOLLOW)
    away = sorted(v for v in verts if v[2] < -6)
    assert away == sorted(v for v in plain if v[2] < -6)


@pytest.mark.parametrize("change, message", [
    ({"hollow": None, "openings": [DOOR]}, "openings need a hollow loft"),
    ({"wall": 0}, "needs a wall thickness"),
    ({"wall": 2.5}, "the wall is thicker"),
    ({"openings": [{**DOOR, "z": [-1, -5]}]}, "inside the hollow part"),
    ({"openings": [{**DOOR, "side": "up"}]}, "left or right"),
    ({"hollow": [5, -10.5]}, "outside the loft"),
])
def test_hollow_loft_rejects(change: dict, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        shapes.mesh({**HOLLOW, **change})


def test_prism_reaches_its_sections_and_is_flat() -> None:
    prism = SHAPES["prism"]
    assert shapes.bounds(prism) == ((-2, 1, -6), (2, 1.3, 0))
    _, faces = shapes.mesh(prism)
    assert not any(shapes.is_smooth(prism, f) for f in faces)
    # Volume: 4 x 0.2 x 4, then 2 m of a slab narrowing from 4 to 2 m wide (mean area 0.6).
    assert shapes.signed_volume(*shapes.mesh(prism)) == pytest.approx(3.2 + 1.2)


@pytest.mark.parametrize("sections, message", [
    ([[0, [[0, 0], [1, 0], [0, 1]]]], "at least two"),
    ([[0, [[0, 0], [1, 0], [0, 1]]], [-1, [[0, 0], [1, 0]]]], "same number"),
    ([[0, [[0, 0], [1, 0], [0, 1]]], [-1, [[0, 0], [1, 0], [0, 1]]],
      [0.5, [[0, 0], [1, 0], [0, 1]]]], "one way"),
])
def test_prism_rejects(sections: list, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        shapes.mesh({"type": "prism", "sections": sections})


def test_unknown_shape() -> None:
    with pytest.raises(ValueError, match="unknown shape type"):
        shapes.mesh({"type": "sphere"})


# --- profiles -----------------------------------------------------------------------


def test_profile_passes_through_its_rows_without_overshoot() -> None:
    profile = Profile([[0, 3, 0], [1, 1, 2], [2, 0, 2], [10, 0, 2], [12, 1, 0]])
    for x, *values in profile.rows:
        assert profile.at(x) == pytest.approx(values)
    assert [profile.at(x) for x in (4, 6, 8)] == [pytest.approx([0, 2])] * 3  # level stays level
    samples = [profile.at(i * 0.1) for i in range(121)]
    assert all(-1e-9 <= v <= 3 + 1e-9 for row in samples for v in row)


def test_profile_rejects_positions_outside_it() -> None:
    with pytest.raises(LayoutError, match="outside the profile"):
        Profile([[0, 1], [1, 2]]).at(1.5)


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


def _subtree(layout: dict, node_id: str) -> list[dict]:
    """The node's object and every object nested under it."""
    objects = {o["id"]: o for o in layout["objects"]}

    def under(o: dict) -> bool:
        while o is not None:
            if o["id"] == node_id:
                return True
            o = objects.get(o["parent"])
        return False
    return [o for o in layout["objects"] if under(o)]


def _bounds(layout: dict, node_id: str, part: str | None = None):
    """Bounds of a node's parts, and of the objects under it; or of one named part."""
    boxes = [shapes.bounds(p["shape"]) for o in _subtree(layout, node_id) for p in o["parts"]
             if part is None or (o["id"] == node_id and p["name"] == part)]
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
    # The winglet tips are 5 cm thick and reach slightly past the span.
    assert (lo[0], hi[0]) == (pytest.approx(-span / 2, abs=0.03), pytest.approx(span / 2, abs=0.03))
    lo, hi = _bounds(layout, f"{AIRCRAFT}.vertical-stabilizer")
    assert hi[1] == pytest.approx(_spec(bundle, AIRCRAFT, "overall-height"), abs=0.3)


def test_fairings_reach_their_sourced_clearance(inputs, layout: dict) -> None:
    dimensions = inputs[0].dimensions
    for node, part in (("fuselage", "belly-fairing"), ("nose-gear-fairing", "blister")):
        key = f"{part if node == 'fuselage' else node}-ground-clearance"
        lo, _ = _bounds(layout, f"{AIRCRAFT}.{node}", part)
        assert lo[1] == pytest.approx(dimensions[key]["value"], abs=0.01)


def test_winglets_rise_from_the_wing_tip_to_their_sourced_height(inputs, layout: dict) -> None:
    dimensions = inputs[0].dimensions
    for side in ("left", "right"):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.wings", f"winglet-{side}")
        assert hi[1] == pytest.approx(dimensions["winglet-top-height"]["value"], abs=0.03)
        assert lo[1] < dimensions["wing-tip-height"]["value"]  # set into the tip


def test_tailplane_reaches_its_sourced_span_and_height(inputs, layout: dict) -> None:
    geometry, bundle, _ = inputs
    lo, hi = _bounds(layout, f"{AIRCRAFT}.horizontal-stabilizer")
    assert hi[0] - lo[0] == pytest.approx(_spec(bundle, f"{AIRCRAFT}.horizontal-stabilizer", "span"))
    assert hi[1] == pytest.approx(geometry.dimensions["tailplane-tip-height"]["value"], abs=0.05)


def test_tailplane_leading_edge_matches_the_sourced_corner(inputs) -> None:
    # The drawing dimensions the corner the straight edges would make; the real tip is rounded.
    geometry = inputs[0]
    (x0, le0, *_), (x1, le1, *_) = geometry.profiles["tailplane-outline"]["rows"][:2]
    at = lambda x: le0 + (le1 - le0) * (x - x0) / (x1 - x0)  # noqa: E731
    dimensions = geometry.dimensions
    assert at(0) == pytest.approx(dimensions["tailplane-root-le-from-nose"]["value"], abs=0.02)
    assert at(9.4) == pytest.approx(dimensions["tailplane-tip-le-from-nose"]["value"], abs=0.02)


def test_fin_stands_on_the_fuselage(layout: dict) -> None:
    # It starts below the crown, and the dorsal fillet reaches ahead of the fin proper.
    lo, hi = _bounds(layout, f"{AIRCRAFT}.vertical-stabilizer")
    assert lo[1] < _bounds(layout, f"{AIRCRAFT}.fuselage", "body")[1][1]
    assert hi[2] > -47.09


def test_wing_root_chord_matches_the_sourced_one(inputs) -> None:
    # The fillet hides the root leading edge, so extend the straight part of the
    # leading edge to the fuselage side, as the drawing's dimension does.
    geometry = inputs[0]
    rows = {r[0]: r for r in geometry.profiles["wing-planform"]["rows"]}
    inner, tip = rows[4.32], rows[28.73]
    side = geometry.dimensions["fuselage-width"]["value"] / 2
    leading = inner[1] + (tip[1] - inner[1]) * (side - inner[0]) / (tip[0] - inner[0])
    assert rows[2.85][2] - leading == pytest.approx(
        geometry.dimensions["wing-root-chord"]["value"], abs=0.12)


def test_wing_has_the_drawn_panels(layout: dict) -> None:
    counts = {"slats": 7, "spoilers": 6, "flaps": 2, "ailerons": 2}
    for node, count in counts.items():
        names = [p["name"] for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.{node}"
                 for p in o["parts"]]
        assert sorted(names) == sorted(f"{s}-{i}" for s in ("left", "right")
                                       for i in range(1, count + 1))


def test_lifting_surfaces_are_symmetric(layout: dict) -> None:
    for node in ("wings", "slats", "spoilers", "flaps", "ailerons",
                 "horizontal-stabilizer", "elevators", "vertical-stabilizer", "rudder"):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.{node}")
        assert lo[0] == pytest.approx(-hi[0])


def test_outline_must_match_the_sourced_dimensions(inputs) -> None:
    geometry, bundle, _ = inputs
    for key, value, message in (
        ("fuselage-length", 58.0, "must run from the nose"),
        ("fuselage-height", 5.5, "does not reach fuselage-height"),
        ("belly-fairing-ground-clearance", 1.5, "does not reach belly-fairing"),
        ("nose-gear-fairing-ground-clearance", 1.5, "does not reach nose-gear-fairing"),
        ("wing-tip-le-from-nose", 35.0, "does not end at the sourced wing tip"),
        ("wing-tip-height", 7.0, "does not end at wing-tip-height"),
        ("tailplane-tip-height", 7.0, "tailplane-outline does not end at"),
        ("fin-root-chord", 9.5, "fin-outline does not match"),
        ("main-deck-cargo-door-hinge-below-crown", 0.6, "shorter than its clear opening"),
        ("main-wheel-rim-diameter", 1.5, "the rim is larger than its tyre"),
        ("nacelle-length-pw4000", 7.0, "pw4000 outline does not match its nacelle length"),
        ("nacelle-height-trent-700", 3.5, "trent-700 outline does not reach its nacelle height"),
        ("nacelle-sections-pw4000", [[1.89, 3.0]], "pw4000 outline misses its section"),
    ):
        changed = copy.deepcopy(geometry)
        changed.dimensions[key]["value"] = value
        with pytest.raises(LayoutError, match=message):
            make_layout(changed, bundle)


def test_gear_matches_the_data(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    lo, hi = _bounds(layout, f"{AIRCRAFT}.main-landing-gear-left")
    assert hi[0] == pytest.approx(_spec(bundle, AIRCRAFT, "main-gear-outer-width") / 2, abs=0.01)
    assert lo[1] == pytest.approx(0)  # tyres on the ground
    lo, hi = _bounds(layout, f"{AIRCRAFT}.main-landing-gear-right")
    assert lo[0] == pytest.approx(-_spec(bundle, AIRCRAFT, "main-gear-outer-width") / 2, abs=0.01)
    lo, _ = _bounds(layout, f"{AIRCRAFT}.nose-landing-gear")
    assert lo[1] == pytest.approx(0)


def test_gear_reaches_the_airframe(inputs, layout: dict) -> None:
    profiles = inputs[0].profiles
    for node, under, strut in (("nose-landing-gear", "nose-gear-fairing", "nose-strut-outline"),
                               ("main-landing-gear-left", "wings", "main-strut-outline")):
        _, hi = _bounds(layout, f"{AIRCRAFT}.{node}-shock-strut", "strut")
        assert hi[1] > profiles[strut]["rows"][-1][0]
        assert hi[1] > _bounds(layout, f"{AIRCRAFT}.{under}")[0][1]


def test_wheels_have_tyres_of_the_sourced_size(inputs, layout: dict) -> None:
    dimensions = inputs[0].dimensions
    for node, gear, wheel, count in (
        ("nose-landing-gear", "nose", "wheel-left", 2),
        ("main-landing-gear-left", "main", "wheel-aft-outer", 4),
    ):
        wheels = f"{AIRCRAFT}.{node}-wheels"
        lo, hi = _bounds(layout, wheels, wheel)
        assert hi[0] - lo[0] == pytest.approx(dimensions[f"{gear}-tyre-width"]["value"])
        assert hi[1] - lo[1] == pytest.approx(dimensions[f"{gear}-tyre-diameter"]["value"])
        lo, hi = _bounds(layout, wheels, f"{wheel}-hub")
        assert hi[1] - lo[1] == pytest.approx(dimensions[f"{gear}-wheel-rim-diameter"]["value"])
        parts = [p for o in _subtree(layout, f"{AIRCRAFT}.{node}") for p in o["parts"]]
        assert sum(p.get("material") == "tyre" for p in parts) == count


GEAR_PARTS = {
    "nose-landing-gear": ["shock-strut", "torque-link", "dragstay", "wheels"],
    "main-landing-gear-left": ["shock-strut", "bogie-beam", "sidestay", "lockstay", "wheels"],
    "main-landing-gear-right": ["shock-strut", "bogie-beam", "sidestay", "lockstay", "wheels"],
}


def _obj(layout: dict, node_id: str) -> dict:
    return next(o for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.{node_id}")


def test_each_gear_leg_is_an_empty_holding_its_parts(layout: dict) -> None:
    for leg, parts in GEAR_PARTS.items():
        assert _obj(layout, leg)["parts"] == []
        children = [o["id"] for o in layout["objects"] if o["parent"] == f"{AIRCRAFT}.{leg}"]
        assert children == [f"{AIRCRAFT}.{leg}-{p}" for p in parts]
        assert all(_obj(layout, f"{leg}-{p}")["parts"] for p in parts)


def _ends(part: dict) -> list:
    return [part["shape"]["start"], part["shape"]["end"]]


def test_gear_parts_pivot_on_their_axes(layout: dict) -> None:
    for leg in GEAR_PARTS:
        trunnion = _obj(layout, leg)["origin"]
        # The strut hangs from the trunnion, at the top of the leg.
        assert _obj(layout, f"{leg}-shock-strut")["origin"] == trunnion
        assert _bounds(layout, f"{AIRCRAFT}.{leg}-shock-strut")[1][1] >= trunnion[1]
    for side in ("left", "right"):
        leg = f"main-landing-gear-{side}"
        strut_x, _, strut_z = _obj(layout, leg)["origin"]
        # The bogie beam and the wheels turn about the beam's middle, between the axles.
        axles = [p for p in _obj(layout, f"{leg}-bogie-beam")["parts"] if p["name"].startswith("axle")]
        mid = [sum(e[i] for a in axles for e in _ends(a)) / 4 for i in range(3)]
        assert _obj(layout, f"{leg}-bogie-beam")["origin"] == pytest.approx(mid)
        assert _obj(layout, f"{leg}-wheels")["origin"] == pytest.approx(mid)
        assert mid[0] == pytest.approx(strut_x) and mid[2] == pytest.approx(strut_z)
        # The sidestay hinges where it meets the wing, inboard of the leg; the
        # lockstay where it meets the strut.
        sidestay = _obj(layout, f"{leg}-sidestay")
        assert sidestay["origin"] == max(_ends(sidestay["parts"][0]), key=lambda e: e[1])
        assert abs(sidestay["origin"][0]) < abs(strut_x)
        lockstay = _obj(layout, f"{leg}-lockstay")
        assert lockstay["origin"][0] == pytest.approx(strut_x)
        assert lockstay["origin"] in _ends(lockstay["parts"][0])
    # The nose dragstay hinges across the tops of its two arms; the torque link
    # at its upper end.
    dragstay = _obj(layout, "nose-landing-gear-dragstay")
    tops = [max(_ends(p), key=lambda e: e[1]) for p in dragstay["parts"]]
    assert dragstay["origin"] == pytest.approx([(a + b) / 2 for a, b in zip(*tops)])
    link = _obj(layout, "nose-landing-gear-torque-link")
    ends = [e for p in link["parts"] for e in _ends(p)]
    assert link["origin"] == max(ends, key=lambda e: e[1])


def test_a_part_less_object_needs_objects_under_it(inputs) -> None:
    geometry, bundle, _ = inputs
    leg = f"{AIRCRAFT}.nose-landing-gear"
    nodes = [n.model_copy(update={"parent_id": f"{AIRCRAFT}.landing-gear"})
             if n.parent_id == leg else n for n in bundle.nodes]
    with pytest.raises(LayoutError, match="nose-landing-gear has no parts and no objects under it"):
        make_layout(geometry, bundle.model_copy(update={"nodes": nodes}))


def test_engines_sit_at_their_sourced_clearance(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    for engine in ("pw4000", "trent-700"):
        clearance = _spec(bundle, f"{AIRCRAFT}.engine-left-{engine}", "nacelle-ground-clearance")
        intake = _spec(bundle, f"{AIRCRAFT}.engine-left-{engine}", "nose-to-intake")
        for side, sign in (("left", 1), ("right", -1)):
            lo, hi = _bounds(layout, f"{AIRCRAFT}.engine-{side}-{engine}", "nacelle")
            assert lo[1] == pytest.approx(clearance)
            assert hi[2] == pytest.approx(-intake, abs=0.02)
            assert sign * (lo[0] + hi[0]) / 2 == pytest.approx(9.37)


def test_each_engine_type_has_its_own_nacelle(layout: dict) -> None:
    for engine, length, height in (("pw4000", 6.17, 3.16), ("trent-700", 7.32, 3.2)):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.engine-left-{engine}")
        assert hi[2] - lo[2] == pytest.approx(length, abs=0.01)
        assert hi[1] - lo[1] == pytest.approx(height, abs=0.01)
    # The PW4000's cowl ends ahead of its core; the Trent 700's covers it.
    parts = {o["id"]: [p["name"] for p in o["parts"]] for o in layout["objects"]}
    assert "core" in parts[f"{AIRCRAFT}.engine-left-pw4000"]
    assert "core" not in parts[f"{AIRCRAFT}.engine-left-trent-700"]


def test_doors_are_on_their_sides(layout: dict) -> None:
    def centre_x(node: str) -> float:
        lo, hi = _bounds(layout, f"{AIRCRAFT}.{node}")
        return (lo[0] + hi[0]) / 2

    assert centre_x("main-deck-cargo-door") > 0  # +X is the left side
    for door in ("fwd-cargo-door", "aft-cargo-door", "bulk-cargo-door"):
        assert centre_x(door) < 0


def test_doors_follow_the_skin_and_pivot_on_their_top_edge(inputs, layout: dict) -> None:
    dimensions = inputs[0].dimensions
    origins = {o["id"]: o["origin"] for o in layout["objects"]}
    for door in ("main-deck-cargo-door", "fwd-cargo-door", "aft-cargo-door", "bulk-cargo-door"):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.{door}")
        x, y, z = origins[f"{AIRCRAFT}.{door}"]
        assert y == pytest.approx(hi[1], abs=0.04)
        assert z == pytest.approx(-dimensions[f"{door}-centre-from-nose"]["value"])
        assert hi[2] - lo[2] == pytest.approx(dimensions[f"{door}-width"]["value"])
        # The panel curves: its top and bottom are at different distances out.
        assert hi[0] - lo[0] > 0.3
        assert abs(x) < max(abs(lo[0]), abs(hi[0]))


def test_crew_doors_match_the_data_on_both_sides(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    left, right = (f"{AIRCRAFT}.crew-door-{side}" for side in ("left", "right"))
    lo, hi = _bounds(layout, left, "panel")
    assert lo[0] > 0
    assert hi[2] - lo[2] == pytest.approx(_spec(bundle, left, "clear-opening-width"))
    assert (lo[2] + hi[2]) / 2 == pytest.approx(-_spec(bundle, left, "nose-to-door"))
    assert lo[1] == pytest.approx(_spec(bundle, left, "sill-height"), abs=0.05)
    assert hi[1] - lo[1] == pytest.approx(_spec(bundle, left, "clear-opening-height"), abs=0.05)
    origins = {o["id"]: o["origin"] for o in layout["objects"]}
    assert origins[left][2] == pytest.approx(hi[2])  # on the front edge
    r_lo, r_hi = _bounds(layout, right, "panel")
    assert (-r_hi[0], *r_lo[1:]) == pytest.approx(lo)
    assert (-r_lo[0], *r_hi[1:]) == pytest.approx(hi)


def test_windows_are_paired_and_clear_of_the_doors(layout: dict) -> None:
    objects = {o["id"]: o for o in layout["objects"]}
    for node, pairs in (("cockpit-windows", 3), ("cabin-windows", 5)):
        assert objects[f"{AIRCRAFT}.{node}"]["parent"] == f"{AIRCRAFT}.fuselage"
        names = [p["name"] for p in objects[f"{AIRCRAFT}.{node}"]["parts"]]
        assert len(names) == 2 * pairs
        for name in (n for n in names if n.endswith("-left")):
            lo, hi = _bounds(layout, f"{AIRCRAFT}.{node}", name)
            assert lo[0] > 0
            r_lo, _ = _bounds(layout, f"{AIRCRAFT}.{node}", name.replace("-left", "-right"))
            assert -r_lo[0] == pytest.approx(hi[0])
            for door in ("crew-door-left", "main-deck-cargo-door"):
                d_lo, d_hi = _bounds(layout, f"{AIRCRAFT}.{door}")
                assert hi[2] < d_lo[2] or lo[2] > d_hi[2]


def test_aft_cabin_windows_are_between_the_wing_and_the_tail(layout: dict) -> None:
    _, tail_front = _bounds(layout, f"{AIRCRAFT}.horizontal-stabilizer", "left")
    for i in (4, 5):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.cabin-windows", f"window-{i}-left")
        # The wing root's trailing edge meets the fuselage about 30.2 m from the nose.
        assert tail_front[2] < lo[2] and hi[2] < -30.2


def test_windshield_panes_meet_near_the_centreline(layout: dict) -> None:
    lo, _ = _bounds(layout, f"{AIRCRAFT}.cockpit-windows", "windshield-left")
    assert 0.05 < lo[0] < 0.15


# --- lights, antennas and probes (Phase 2 step 7) ------------------------------------

ON_FUSELAGE = ["pitot-probes", "static-ports", "aoa-sensors", "tat-probe", "vhf-antennas",
               "satcom-antenna", "elt-antenna", "gps-antennas", "tcas-antennas",
               "atc-antennas", "dme-antennas", "radio-altimeter-antennas", "marker-antenna",
               "adf-antennas", "anti-collision-beacons", "scan-lights"]


def _skins(layout: dict) -> list[dict]:
    """Every shape round the fuselage: the body and the fairings under it."""
    fuselage = next(o for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.fuselage")
    blister = next(o for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.nose-gear-fairing")
    return [p["shape"] for p in [*fuselage["parts"], *blister["parts"]]]


def _in_polygon(x: float, y: float, polygon: list) -> bool:
    inside = False
    for (x0, y0), (x1, y1) in zip(polygon, polygon[1:] + polygon[:1]):
        if (y0 > y) != (y1 > y) and x < x0 + (y - y0) * (x1 - x0) / (y1 - y0):
            inside = not inside
    return inside


def _inside(skins, point) -> bool:
    """Whether a point is inside any of the shapes: a loft's sections joined by straight
    lines, or a shell panel's outer columns closed straight across their ends."""
    x, y, z = point
    for shape in skins:
        if shape["type"] == "shell":
            columns = shape["outer"]
            for a, b in zip(columns, columns[1:]):
                za, zb = a[0][2], b[0][2]
                if not (zb <= z <= za) or za == zb:
                    continue
                t = (z - za) / (zb - za)
                polygon = [(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)
                           for p, q in zip(a, b)]
                if _in_polygon(x, y, polygon):
                    return True
            continue
        sections = shape["sections"]
        for a, b in zip(sections, sections[1:]):
            if not (b[0] <= z <= a[0]) or a[0] == b[0]:
                continue
            t = (z - a[0]) / (b[0] - a[0])
            _, y_c, w, up, down = (a[i] + (b[i] - a[i]) * t for i in range(5))
            h = up if y >= y_c else down
            if w > 0 and h > 0 and (x / w) ** 2 + ((y - y_c) / h) ** 2 < 1:
                return True
    return False


def test_small_parts_stand_out_of_the_fuselage(layout: dict) -> None:
    # Each part reaches from inside the skin (so no gap shows) to outside it (so it
    # can be seen and clicked). The lofts are tested with straight lines between
    # sections and plain ellipses, so allow the belly fairing's squarer corners.
    skins = _skins(layout)
    objects = {o["id"]: o for o in layout["objects"]}
    for node in ON_FUSELAGE:
        for part in objects[f"{AIRCRAFT}.{node}"]["parts"]:
            verts, _ = shapes.mesh(part["shape"])
            assert any(not _inside(skins, v) for v in verts), (node, part["name"])
            on_belly = node in ("anti-collision-beacons", "vhf-antennas")
            if not on_belly and not part["name"].endswith("-tube"):  # a pitot tube is on its mast
                assert any(_inside(skins, v) for v in verts), (node, part["name"])


def test_small_parts_on_both_sides_are_mirrored(layout: dict) -> None:
    objects = {o["id"]: o for o in layout["objects"]}
    for node in ("static-ports", "scan-lights", "navigation-lights", "strobe-lights",
                 "logo-lights", "landing-lights", "taxi-takeoff-lights", "runway-turnoff-lights"):
        names = [p["name"] for p in objects[f"{AIRCRAFT}.{node}"]["parts"]]
        lefts = [n for n in names if n.endswith("left")]
        assert lefts, node
        for name in lefts:
            lo, hi = _bounds(layout, f"{AIRCRAFT}.{node}", name)
            r_lo, r_hi = _bounds(layout, f"{AIRCRAFT}.{node}", name[:-4] + "right")
            assert lo[0] > 0
            assert (-r_hi[0], *r_lo[1:]) == pytest.approx(lo)


def test_light_colors_follow_the_data(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    objects = {o["id"]: o for o in layout["objects"]}

    def material(node: str, part: str) -> str:
        obj = objects[f"{AIRCRAFT}.{node}"]
        return next(p.get("material", obj["material"]) for p in obj["parts"] if p["name"] == part)

    nav = f"{AIRCRAFT}.navigation-lights"
    for part, key in (("left", "color-left"), ("right", "color-right"), ("tail", "color-tail")):
        color = _spec(bundle, nav, key)
        assert material("navigation-lights", part) == ("light" if color == "white"
                                                       else f"light-{color}")
    assert _spec(bundle, f"{AIRCRAFT}.anti-collision-beacons", "color") == "red"
    assert {material("anti-collision-beacons", p) for p in ("upper", "lower")} == {"light-red"}
    assert _spec(bundle, f"{AIRCRAFT}.strobe-lights", "color") == "white"
    assert objects[f"{AIRCRAFT}.strobe-lights"]["material"] == "light"


def test_wing_tip_and_tail_lights_are_at_the_extremities(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    semi = _spec(bundle, AIRCRAFT, "wingspan") / 2
    for node in ("navigation-lights", "strobe-lights"):
        lo, hi = _bounds(layout, f"{AIRCRAFT}.{node}", "left")
        assert semi - 2.5 < lo[0] and hi[0] < semi  # at the tip, inboard of the winglet
        _, tail_hi = _bounds(layout, f"{AIRCRAFT}.{node}", "tail")
        f_lo, _ = _bounds(layout, f"{AIRCRAFT}.fuselage", "body")
        assert tail_hi[2] > f_lo[2] > _bounds(layout, f"{AIRCRAFT}.{node}", "tail")[0][2]


def test_layout_records_its_inputs(layout: dict) -> None:
    used = layout["inputs"]
    assert used["specifications"][f"{AIRCRAFT}#overall-length"] == 58.82
    assert used["dimensions"]["fuselage-height"]["confidence"] == "manufacturer"
    assert used["dimensions"]["main-deck-cargo-door-hinge-below-crown"]["confidence"] == "estimated"
    assert "main-axle-radius" in used["proportions"]


def test_authored_explode_offsets_reach_their_objects(inputs, layout: dict) -> None:
    geometry, _, _ = inputs
    carried = {o["id"]: o["explode"] for o in layout["objects"] if "explode" in o}
    assert carried == geometry.explode
    # The gear parts share centres, so the viewer cannot work out their
    # directions (decision D1 b): every one is authored, struts staying put.
    gear = {o["id"] for o in layout["objects"] if o["parent"] and "landing-gear" in o["parent"]}
    assert gear == set(carried)
    assert all(carried[i] == [0, 0, 0] for i in gear if i.endswith("-shock-strut"))
    for part in ("bogie-beam", "wheels", "sidestay", "lockstay"):
        left, right = (carried[f"{AIRCRAFT}.main-landing-gear-{s}-{part}"] for s in ("left", "right"))
        assert right == [-left[0], left[1], left[2]], part


def test_explode_offset_needs_an_object(inputs) -> None:
    geometry, bundle, _ = inputs
    changed = copy.copy(geometry)
    changed.explode = {**geometry.explode, f"{AIRCRAFT}.landing-gear": [0, -1, 0]}
    with pytest.raises(LayoutError, match="explode offset for a330-200f.landing-gear, which has no"):
        make_layout(changed, bundle)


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


def _with_spec(bundle, node_id: str, key: str, value: float):
    """The bundle with one specification of one node changed."""
    nodes = []
    for n in bundle.nodes:
        if n.id == node_id:
            specs = [sp.model_copy(update={"value": value}) if sp.key == key else sp
                     for sp in n.specifications]
            n = n.model_copy(update={"specifications": specs})
        nodes.append(n)
    return bundle.model_copy(update={"nodes": nodes})


def test_lower_door_sills_come_from_the_floor_heights(inputs) -> None:
    geometry, bundle, _ = inputs
    changed = _with_spec(bundle, f"{AIRCRAFT}.lower-deck-floor", "floor-height-bulk", 1.0)
    with pytest.raises(LayoutError, match="bulk-cargo-door is not on the fuselage side"):
        make_layout(geometry, changed)


def test_fin_must_end_at_the_overall_length(inputs) -> None:
    geometry, bundle, _ = inputs
    changed = copy.deepcopy(geometry)
    changed.profiles["fin-outline"]["rows"][-1][2] = 59.5
    with pytest.raises(LayoutError, match="does not end at overall-length"):
        make_layout(changed, bundle)


# --- interior -------------------------------------------------------------------------

INTERIOR = ("main-deck-floor", "main-deck-cargo-compartment", "lower-deck-floor",
            "lower-deck-cargo-compartments")


def _body(layout: dict) -> dict:
    fuselage = next(o for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.fuselage")
    return next(p["shape"] for p in fuselage["parts"] if p["name"] == "body")


def _in_cavity(body: dict, point, margin: float = 0.0) -> bool:
    """Whether a point is inside the fuselage's inner skin (sections joined straight)."""
    x, y, z = point
    fore, aft = body["hollow"]
    if not aft < z < fore:
        return False
    wall = body["wall"] + margin
    return _inside([{"sections": [[s[0], s[1], s[2] - wall, s[3] - wall, s[4] - wall]
                                  for s in body["sections"]], "type": "loft"}], point)


def test_fuselage_is_hollow_with_the_outward_cargo_doors_cut(inputs, layout: dict) -> None:
    body = _body(layout)
    dims = inputs[0].dimensions
    openings = body["openings"]
    assert [o["side"] for o in openings] == ["left", "right", "right"]
    for opening, key in zip(openings, ("main-deck-cargo-door", "fwd-cargo-door",
                                       "aft-cargo-door")):
        door = _bounds(layout, f"{AIRCRAFT}.{key}", "panel")
        # The closed door covers the hole, with the hole well inside the clear opening.
        assert door[0][2] < opening["z"][1] < opening["z"][0] < door[1][2], key
        assert door[0][1] < opening["y"][0] < opening["y"][1] < door[1][1], key
        clear = dims[f"{key}-width"]["value"]
        assert opening["z"][0] - opening["z"][1] == pytest.approx(clear, abs=0.15), key
    # The cavity holds both decks' compartments.
    fore, aft = body["hollow"]
    for node in INTERIOR:
        for part in next(o for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.{node}")["parts"]:
            lo, hi = shapes.bounds(part["shape"])
            assert aft <= lo[2] and hi[2] <= fore, (node, part["name"])


def test_outward_cargo_doors_open_about_their_hinge_to_the_drawn_edge(inputs, layout: dict) -> None:
    dims = inputs[0].dimensions
    objects = {o["id"]: o for o in layout["objects"]}
    opens = {i: o["opens"] for i, o in objects.items() if "opens" in o}
    # The bulk door opens inward, with no open position drawn.
    assert sorted(opens) == [f"{AIRCRAFT}.{k}" for k in
                             ("aft-cargo-door", "fwd-cargo-door", "main-deck-cargo-door")]
    for nid, motion in opens.items():
        key = nid.removeprefix(f"{AIRCRAFT}.")
        hinge = objects[nid]["origin"]
        # The axis is the hinge line, fore and aft; turning by the angle lifts the
        # door's free edge up and out.
        side = 1 if hinge[0] > 0 else -1
        assert motion["axis"] == [0, 0, side]
        assert 30 < motion["angle"] < 150, key
        # The lowest point of the closed panel, turned by the angle, points
        # where the figure draws the open edge (within a few degrees: the
        # panel's lowest point is near, not at, the edge's middle).
        verts, _ = shapes.mesh(next(p for p in objects[nid]["parts"]
                                    if p["name"] == "panel")["shape"])
        low = min(verts, key=lambda v: v[1])
        sill = low[1]
        a = math.radians(motion["angle"])
        x, y = abs(low[0]) - abs(hinge[0]), low[1] - hinge[1]
        turned = (x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a))
        drawn_out = dims[f"{key}-open-edge-out"]["value"] - abs(hinge[0])
        drawn_up = sill + dims[f"{key}-open-edge-up"]["value"] - hinge[1]
        off = math.degrees(math.atan2(turned[1], turned[0]) - math.atan2(drawn_up, drawn_out))
        assert abs(off) < 5, (key, off)


def test_floors_and_cargo_spaces_are_inside_the_inner_skin(layout: dict) -> None:
    body = _body(layout)
    objects = {o["id"]: o for o in layout["objects"]}
    for node in INTERIOR:
        for part in objects[f"{AIRCRAFT}.{node}"]["parts"]:
            verts, _ = shapes.mesh(part["shape"])
            outside = [v for v in verts if not _in_cavity(body, v)]
            assert not outside, (node, part["name"], outside[:3])


def test_interior_matches_the_data(inputs, layout: dict) -> None:
    _, bundle, _ = inputs
    md_floor = _spec(bundle, f"{AIRCRAFT}.main-deck-floor", "floor-height")
    lo, hi = _bounds(layout, f"{AIRCRAFT}.main-deck-floor", "floor")
    floor = shapes.mesh(next(o for o in layout["objects"]
                             if o["id"] == f"{AIRCRAFT}.main-deck-floor")["parts"][0]["shape"])[0]
    # Level at the sourced height, rising only at the aft end where the tail narrows.
    front = [v[1] for v in floor if v[2] == hi[2]]
    assert max(front) == pytest.approx(md_floor)
    assert min(v[1] for v in floor) == pytest.approx(md_floor - 0.12)
    md_length = _spec(bundle, f"{AIRCRAFT}.main-deck-cargo-compartment", "length")
    assert hi[2] - lo[2] == pytest.approx(md_length)
    lo, hi = _bounds(layout, f"{AIRCRAFT}.main-deck-cargo-compartment", "space")
    contour = _spec(bundle, f"{AIRCRAFT}.main-deck-cargo-compartment", "contour-height")
    assert (lo[1], hi[1]) == pytest.approx((md_floor, md_floor + contour), abs=0.03)
    assert lo[1] > md_floor  # clear of the floor, so the two do not flicker
    lower = f"{AIRCRAFT}.lower-deck-cargo-compartments"
    for name, key in (("forward", "fwd"), ("aft", "aft"), ("bulk", "bulk")):
        floor = shapes.mesh(next(p for p in next(
            o for o in layout["objects"] if o["id"] == f"{AIRCRAFT}.lower-deck-floor")["parts"]
            if p["name"] == name)["shape"])[0]
        height = _spec(bundle, f"{AIRCRAFT}.lower-deck-floor", f"floor-height-{key}")
        # Level at the sourced height, rising only where the tail narrows.
        assert min(v[1] for v in floor) == pytest.approx(height - 0.12)
        lo, hi = _bounds(layout, lower, name)
        assert hi[2] - lo[2] == pytest.approx(_spec(bundle, lower, f"length-{key}")), name
        assert hi[1] < md_floor - 0.12, name  # below the main deck floor


def test_lower_compartments_follow_each_other(layout: dict) -> None:
    lower = f"{AIRCRAFT}.lower-deck-cargo-compartments"
    fwd, aft, bulk = (_bounds(layout, lower, n) for n in ("forward", "aft", "bulk"))
    assert fwd[0][2] > aft[1][2]  # a gap for the wing box
    assert aft[0][2] == pytest.approx(bulk[1][2])


def test_nothing_else_reaches_into_the_cargo_spaces(inputs, layout: dict) -> None:
    # Below the lower deck floor nothing shows. The wing roots end in a flat cap that
    # cannot follow the curved wall; they reach in by less than 0.3 m (Phase 3 step 5).
    _, bundle, _ = inputs
    body = _body(layout)
    under = min(_spec(bundle, f"{AIRCRAFT}.lower-deck-floor", f"floor-height-{k}")
                for k in ("fwd", "aft", "bulk")) - 0.12
    for o in layout["objects"]:
        # Schematic system parts are inside on purpose; see the next test.
        if o["id"].removeprefix(f"{AIRCRAFT}.") in INTERIOR or o.get("schematic"):
            continue
        for part in o["parts"]:
            if part["name"] == "body":
                continue
            margin = 0.3 if o["id"] == f"{AIRCRAFT}.wings" else 0.0
            verts, _ = shapes.mesh(part["shape"])
            inside = [v for v in verts if v[1] > under and _in_cavity(body, v, margin)]
            assert not inside, (o["id"], part["name"], inside[:3])



def test_schematic_system_parts_stay_out_of_the_cargo_spaces(layout: dict) -> None:
    # Reservoirs sit in the fuselage, where the gear bay and systems are, but must
    # not stand in a cargo space (checked against each space's bounding box).
    boxes = []
    for o in layout["objects"]:
        if "cargo-compartment" in o["id"]:
            for part in o["parts"]:
                verts, _ = shapes.mesh(part["shape"])
                boxes.append([(min(v[i] for v in verts), max(v[i] for v in verts))
                              for i in range(3)])
    assert len(boxes) == 4
    schematic = [o for o in layout["objects"] if o.get("schematic")]
    assert len(schematic) == 10
    for o in schematic:
        assert o["material"] == "schematic"
        for part in o["parts"]:
            verts, _ = shapes.mesh(part["shape"])
            inside = [v for v in verts
                      if any(all(lo < v[i] < hi for i, (lo, hi) in enumerate(b)) for b in boxes)]
            assert not inside, (o["id"], part["name"], inside[:3])



def test_schematic_system_parts_sit_where_the_ac_tables_put_them(layout: dict) -> None:
    # Drain connections and IDG fills come from tables carrying A330-300 values,
    # moved 3.20 m forward; the others are A330-200F rows, used as tabled.
    def origin(node: str) -> list[float]:
        return _obj(layout, node)["origin"]

    assert origin("green-hydraulic-reservoir") == pytest.approx([0.70, 3.80, -(33.17 - 3.2)])
    assert origin("yellow-hydraulic-reservoir") == pytest.approx([-2.12, 2.40, -(29.03 - 3.2)])
    assert origin("blue-hydraulic-reservoir") == pytest.approx([2.12, 2.40, -(29.03 - 3.2)])
    # Generators: under the cowl, just inside and forward of their filling connection.
    for node, (x, d) in {"idg-left-pw4000": (10.07, 26.16 - 3.2),
                         "idg-right-trent-700": (-9.09, 24.38 - 3.2)}.items():
        ox, _, oz = origin(node)
        assert abs(ox - x) < 0.3 and 0 < d - -oz < 0.5, node
    x, y, z = origin("ram-air-turbine")
    assert (x, z) == pytest.approx((-14.20, -31.40)) and y > 4.35  # inside its fairing
    # On the nose-gear fairing's underside, just left of the centreline, near the
    # tabled mean height.
    x, y, z = origin("external-power-receptacles")
    assert (x, z) == pytest.approx((0.35, -7.20)) and abs(y - 2.29) < 0.35
    assert origin("ground-air-connections")[::2] == pytest.approx([0.31, -19.29])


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
    (lambda r: r["dimensions"]["main-deck-cargo-door-hinge-below-crown"].pop("basis"),
     "dimension 'main-deck-cargo-door-hinge-below-crown': 'estimated' needs a basis"),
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
    (lambda r: r["explode"].update({"a330-200f.fuselage": [0, 1]}),
     "explode 'a330-200f.fuselage' must be an [x, y, z] offset in metres"),
    (lambda r: r.update(explode=[1, 2, 3]), "explode must map node IDs to [x, y, z] offsets"),
    (lambda r: r.update(layout="quad-jet"), "layout 'quad-jet' is not one of"),
    (lambda r: r["proportions"].update({"main-axle-radius": "most"}),
     "proportion 'main-axle-radius' must be a number or a [from, to] pair"),
    (lambda r: r["profiles"]["fuselage-outline"].pop("basis"),
     "profile 'fuselage-outline': needs a basis"),
    (lambda r: r["profiles"]["fuselage-outline"]["rows"][3].pop(),
     "profile 'fuselage-outline': every row needs 4 numbers"),
    (lambda r: r["profiles"]["fuselage-outline"]["rows"].reverse(),
     "profile 'fuselage-outline': 'from-nose' must increase"),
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
