"""Placeholder model layout: where every shape of the low-poly model goes.

Reads ``assets/3d-models/<aircraft-id>/geometry.yaml`` and the research data,
and writes ``layout.json`` next to it: one object per ``geometry: mesh`` node,
named with the node's ID, holding simple shapes (boxes, cylinders, smooth
lofts and aerofoil surfaces, see ``shapes.py``) in the ADR 0005 frame. The Blender script
(``assets/3d-models/build_placeholder.py``) turns the layout into the GLB.

Keeping the placement here, in plain Python, means it is tested without
Blender, and ``layout.json`` shows every change to the model in review. The
layout's ``contentHash`` is stored in the GLB, so a test can tell when the
committed GLB is older than the committed layout.

Frame (ADR 0005): metres; +Y up, +Z toward the nose, +X to the left (port).
Origin on the ground, on the centreline, below the nose tip.
"""

from __future__ import annotations

import bisect
import hashlib
import json
import math
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import yaml

from .loader import Paths
from .models import Bundle, Confidence
from .shapes import foil_half_thickness

LAYOUT_FILE = "layout.json"
GEOMETRY_FILE = "geometry.yaml"
LAYOUT_FORMAT = 1

_TOP_KEYS = {"aircraft", "layout", "fromData", "dimensions", "profiles", "proportions", "open",
             "explode"}
_DIMENSION_KEYS = {"value", "unit", "measures", "confirm", "confidence", "citations", "basis"}
_SOURCED = {Confidence.MANUFACTURER, Confidence.REGULATORY}


class LayoutError(ValueError):
    """geometry.yaml or the research data cannot produce a layout."""

    def __init__(self, problems: list[str] | str, file: Path | None = None) -> None:
        self.problems = [problems] if isinstance(problems, str) else problems
        where = f"{file}: " if file else ""
        super().__init__(where + "; ".join(self.problems))


# --- geometry.yaml ---------------------------------------------------------------


@dataclass
class Geometry:
    """A checked geometry.yaml."""

    aircraft: str
    layout: str
    from_data: dict[str, list[str]]
    dimensions: dict[str, dict[str, Any]]
    proportions: dict[str, float | list[float]]
    profiles: dict[str, dict[str, Any]] = field(default_factory=dict)
    file: Path | None = None
    # Authored exploded-view offsets (decision D1 b): node ID -> [x, y, z] in
    # metres at full explode, in the model's frame.
    explode: dict[str, list[float]] = field(default_factory=dict)


def read_geometry(path: Path, aircraft_id: str, source_ids: set[str]) -> Geometry:
    """Load and check geometry.yaml. Dimensions follow the research data's evidence rules."""
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    problems: list[str] = []
    if not isinstance(raw, dict):
        raise LayoutError("expected a mapping at the top level", path)

    for key in sorted(set(raw) - _TOP_KEYS):
        problems.append(f"unknown top-level key '{key}'")
    if raw.get("aircraft") != aircraft_id:
        problems.append(f"aircraft is {raw.get('aircraft')!r}, expected {aircraft_id!r}")
    layout = raw.get("layout")
    if layout not in LAYOUTS:
        problems.append(f"layout {layout!r} is not one of: {', '.join(sorted(LAYOUTS))}")

    from_data = raw.get("fromData") or {}
    if not isinstance(from_data, dict) or not all(
        isinstance(v, list) and all(isinstance(k, str) for k in v) for v in from_data.values()
    ):
        problems.append("fromData must map node IDs to lists of specification keys")
        from_data = {}

    dimensions = raw.get("dimensions") or {}
    for key, dim in dimensions.items():
        problems += [f"dimension '{key}': {p}" for p in _dimension_problems(dim, source_ids)]

    proportions = raw.get("proportions") or {}
    for key, value in proportions.items():
        ok = _is_number(value) or (
            isinstance(value, list) and len(value) == 2 and all(_is_number(v) for v in value)
        )
        if not ok:
            problems.append(f"proportion '{key}' must be a number or a [from, to] pair")

    profiles = raw.get("profiles") or {}
    for key, profile in profiles.items():
        problems += [f"profile '{key}': {p}" for p in _profile_problems(profile)]

    explode = raw.get("explode") or {}
    if not isinstance(explode, dict):
        problems.append("explode must map node IDs to [x, y, z] offsets")
        explode = {}
    for key, value in explode.items():
        if not (isinstance(value, list) and len(value) == 3 and all(_is_number(v) for v in value)):
            problems.append(f"explode '{key}' must be an [x, y, z] offset in metres")

    clash = set(dimensions) & set(proportions)
    for key in sorted(clash):
        problems.append(f"'{key}' is both a dimension and a proportion")

    if problems:
        raise LayoutError(problems, path)
    return Geometry(aircraft_id, layout, from_data, dimensions, proportions, profiles, path,
                    explode)


def _profile_problems(profile: object) -> list[str]:
    """A profile is an estimated outline: a table with one row per station."""
    if not isinstance(profile, dict):
        return ["must be a mapping with basis, columns and rows"]
    out = [f"unknown field '{k}'" for k in sorted(set(profile) - {"basis", "columns", "rows"})]
    if not profile.get("basis"):
        out.append("needs a basis")
    columns, rows = profile.get("columns"), profile.get("rows")
    if not isinstance(columns, list) or len(columns) < 2:
        return [*out, "needs at least two columns"]
    if not isinstance(rows, list) or not rows:
        return [*out, "needs at least one row"]
    if not all(isinstance(r, list) and len(r) == len(columns) and all(map(_is_number, r))
               for r in rows):
        return [*out, f"every row needs {len(columns)} numbers"]
    if any(b[0] <= a[0] for a, b in zip(rows, rows[1:])):
        out.append(f"'{columns[0]}' must increase from row to row")
    return out


def _is_number(v: object) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _dimension_problems(dim: object, source_ids: set[str]) -> list[str]:
    if not isinstance(dim, dict):
        return ["must be a mapping with value and confidence"]
    out = [f"unknown field '{k}'" for k in sorted(set(dim) - _DIMENSION_KEYS)]
    if "value" not in dim:
        out.append("missing value")
    elif _is_number(dim["value"]) and not dim.get("unit"):
        out.append("a number needs a unit")
    try:
        confidence = Confidence(dim.get("confidence"))
    except ValueError:
        return [*out, f"confidence must be one of: {', '.join(c.value for c in Confidence)}"]
    citations = dim.get("citations") or []
    if confidence in _SOURCED and not citations:
        out.append(f"'{confidence}' needs at least one citation")
    for c in citations:
        if not isinstance(c, dict) or not c.get("source") or not c.get("locator"):
            out.append("each citation needs a source and a locator")
        elif c["source"] not in source_ids:
            out.append(f"unknown source '{c['source']}'")
    if confidence == Confidence.ESTIMATED and not dim.get("basis"):
        out.append("'estimated' needs a basis")
    return out


# --- profiles ----------------------------------------------------------------------


class Profile:
    """Smooth curves through a table's rows; the first column is the position.

    Monotone cubic interpolation (Fritsch-Carlson): it passes through every row
    and never overshoots, so a level crown stays level.
    """

    def __init__(self, rows: list[list[float]]) -> None:
        self.rows = rows
        self.x = [r[0] for r in rows]
        self.columns = [[r[i] for r in rows] for i in range(1, len(rows[0]))]
        self._slopes = [self._tangents(c) for c in self.columns]

    def _tangents(self, y: list[float]) -> list[float]:
        x, n = self.x, len(self.x)
        h = [x[i + 1] - x[i] for i in range(n - 1)]
        d = [(y[i + 1] - y[i]) / h[i] for i in range(n - 1)]
        inner = []
        for i in range(1, n - 1):
            if d[i - 1] * d[i] <= 0:
                inner.append(0.0)
            else:
                w0, w1 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
                inner.append((w0 + w1) / (w0 / d[i - 1] + w1 / d[i]))
        return [d[0], *inner, d[-1]]

    def at(self, x: float) -> list[float]:
        """Every column's value at ``x``."""
        if not self.x[0] <= x <= self.x[-1]:
            raise LayoutError(f"{x} is outside the profile ({self.x[0]} to {self.x[-1]})")
        i = min(max(bisect.bisect_right(self.x, x) - 1, 0), len(self.x) - 2)
        h = self.x[i + 1] - self.x[i]
        t = (x - self.x[i]) / h
        out = []
        for y, m in zip(self.columns, self._slopes):
            out.append((2 * t**3 - 3 * t**2 + 1) * y[i] + (t**3 - 2 * t**2 + t) * h * m[i]
                       + (-2 * t**3 + 3 * t**2) * y[i + 1] + (t**3 - t**2) * h * m[i + 1])
        return out

    def linear(self, x: float) -> list[float]:
        """Every column's value at ``x``, with straight lines between the rows."""
        i = min(max(bisect.bisect_right(self.x, x) - 1, 0), len(self.x) - 2)
        t = (x - self.x[i]) / (self.x[i + 1] - self.x[i])
        return [_lerp(c[i], c[i + 1], t) for c in self.columns]

    def stations(self) -> list[float]:
        """The rows' positions and the midpoints between them."""
        mids = [(a + b) / 2 for a, b in zip(self.x, self.x[1:])]
        return sorted([*self.x, *mids])


# --- inputs ------------------------------------------------------------------------


@dataclass
class Inputs:
    """Reads values for a layout and records which ones it used."""

    geometry: Geometry
    bundle: Bundle
    used_dimensions: dict[str, Any] = field(default_factory=dict)
    used_specs: dict[str, Any] = field(default_factory=dict)
    used_proportions: dict[str, Any] = field(default_factory=dict)

    def profile(self, key: str) -> Profile:
        # Not recorded as an input: its sections are in the layout's shapes.
        try:
            p = self.geometry.profiles[key]
        except KeyError:
            raise LayoutError(f"geometry.yaml has no profile '{key}'", self.geometry.file) from None
        if len(p["rows"]) < 2:
            raise LayoutError(f"profile '{key}' needs at least two rows", self.geometry.file)
        return Profile([[float(v) for v in row] for row in p["rows"]])

    def panels(self, key: str) -> list[list[float]]:
        """A profile whose rows are separate panels, not points on a curve."""
        try:
            return self.geometry.profiles[key]["rows"]
        except KeyError:
            raise LayoutError(f"geometry.yaml has no profile '{key}'", self.geometry.file) from None

    def dim(self, key: str) -> Any:
        try:
            d = self.geometry.dimensions[key]
        except KeyError:
            raise LayoutError(f"geometry.yaml has no dimension '{key}'", self.geometry.file) from None
        self.used_dimensions[key] = {"value": d["value"], "confidence": d["confidence"]}
        return d["value"]

    def prop(self, key: str) -> Any:
        try:
            v = self.geometry.proportions[key]
        except KeyError:
            raise LayoutError(f"geometry.yaml has no proportion '{key}'", self.geometry.file) from None
        self.used_proportions[key] = v
        return v

    def spec(self, node_id: str, key: str) -> float:
        """A specification from the research data. It must be listed under fromData."""
        if key not in self.geometry.from_data.get(node_id, []):
            raise LayoutError(
                f"{node_id} {key} is not listed under fromData in geometry.yaml", self.geometry.file
            )
        if node_id == self.bundle.aircraft.id:
            specs = self.bundle.aircraft.specifications
        else:
            node = next((n for n in self.bundle.nodes if n.id == node_id), None)
            if node is None:
                raise LayoutError(f"fromData names unknown node '{node_id}'", self.geometry.file)
            specs = node.specifications
        found = [s for s in specs if s.key == key and not s.when]
        if len(found) != 1 or not _is_number(found[0].value):
            raise LayoutError(
                f"expected one unconditional numeric specification '{key}' on {node_id}, "
                f"found {len(found)}",
                self.geometry.file,
            )
        self.used_specs[f"{node_id}#{key}"] = found[0].value
        return float(found[0].value)

    def mirrored_spec(self, node_id: str, key: str) -> float:
        """For a right-hand node, read the left-hand twin's value: the data holds one side."""
        if "-right" in node_id:
            return self.spec(node_id.replace("-right", "-left"), key)
        return self.spec(node_id, key)


def _check(ok: bool, message: str) -> None:
    if not ok:
        raise LayoutError(message)


# --- geometry helpers -------------------------------------------------------------

Vec = list[float]


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def _frustum(start: Vec, end: Vec, r0: float, r1: float, segments: int) -> dict:
    return {"type": "frustum", "start": start, "end": end, "startRadius": r0,
            "endRadius": r1, "segments": int(segments)}


def _loft(sections: list[Vec], segments: int, exponent: float = 2, x: float = 0.0) -> dict:
    return {"type": "loft", "segments": int(segments), "exponent": exponent, "x": x,
            "sections": sections}


def _rod(start: Vec, end: Vec, radius: float, segments: int) -> dict:
    return _frustum(start, end, radius, radius, segments)


def _strut(foot: Vec, rows: list[Vec], top: float, segments: int) -> dict:
    """An upright strut from ``[height, radius]`` rows, its last radius carried up to ``top``."""
    _check(top > rows[-1][0], "a gear strut ends above the structure it hangs from")
    rows = [*rows, [top, rows[-1][1]]]
    return _revolve([foot[0], 0, foot[2]], [
        [rows[0][0], 0, 0], *([h, radius, 0] for h, radius in rows), [top, 0, 0],
    ], segments, axis="y")


def _wheel(name: str, center: Vec, diameter: float, width: float, rim: float,
           segments: int) -> list[dict]:
    """A tyre with rounded shoulders, and the wheel dished into both of its sides."""
    _check(rim < diameter, f"{name}: the rim is larger than its tyre")
    w, big, small = width / 2, diameter / 2, rim / 2
    wall = big - small

    def both_sides(half: list[Vec]) -> list[Vec]:
        return [*([-d, radius, 0] for d, radius in half),
                *([d, radius, 0] for d, radius in reversed(half))]

    tyre = [[w * 0.5, 0], [w * 0.5, small], [w * 0.82, small], [w * 0.96, small + wall * 0.2],
            [w, small + wall * 0.45], [w * 0.95, small + wall * 0.72],
            [w * 0.8, small + wall * 0.92], [w * 0.55, big]]
    wheel = [[w * 0.85, 0], [w * 0.85, small * 0.3], [w * 0.6, small * 0.38],
             [w * 0.6, small * 0.82], [w * 0.88, small * 0.92], [w * 0.88, small]]
    return [
        _part(name, _revolve(center, both_sides(tyre), segments, axis="x"), "tyre"),
        _part(f"{name}-hub", _revolve(center, both_sides(wheel), segments, axis="x")),
    ]


@dataclass
class Surface:
    """A wing or tailplane's left half: straight lines between stations across the span.

    A station is ``[x, leading edge, trailing edge, height, thickness]``, with the
    edges in metres from the nose. Panels are cut at the same stations, so they
    lie exactly on the surface.
    """

    stations: list[list[float]]
    chordwise: int

    def at(self, x: float) -> list[float]:
        """Leading edge, trailing edge, height and thickness at ``x``."""
        xs = [s[0] for s in self.stations]
        _check(xs[0] <= x <= xs[-1], f"{x} is outside the surface")
        i = min(bisect.bisect_right(xs, x) - 1, len(xs) - 2)
        a, b = self.stations[i], self.stations[i + 1]
        t = (x - a[0]) / (b[0] - a[0])
        return [_lerp(a[k], b[k], t) for k in range(1, 5)]

    def lower(self, x: float, d: float) -> float:
        """Height of the underside at ``x``, ``d`` metres from the nose."""
        le, te, y, t = self.at(x)
        return y - t * foil_half_thickness(min(max((d - le) / (te - le), 0.0), 1.0))

    def _shape(self, side: str, sections: list, **extra: Any) -> dict:
        s = _side_sign(side)
        return {"type": "foil", "normal": [0, 1, 0], "chordwise": self.chordwise, **extra,
                "sections": [[[s * x, y, -le], [s * x, y, -te], t, c0, c1]
                             for x, le, te, y, t, c0, c1 in sections]}

    def shape(self, side: str) -> dict:
        return self._shape(side, [[*st, 0, 1] for st in self.stations])

    def panel(self, side: str, span: tuple[float, float], front: tuple[float, float] | None,
              rear: tuple[float, float] | None, gap: float, proud: float,
              upper_only: bool = False) -> dict:
        """A panel on the surface between two span positions.

        ``front`` and ``rear`` are its edges at the two ends, in metres from the
        nose; None means the surface's own edge. ``gap`` is left around it so that
        neighbouring panels can be told apart.
        """
        x0, x1 = span[0] + gap, span[1] - gap
        xs = [x0, *(st[0] for st in self.stations if x0 < st[0] < x1), x1]
        sections = []
        for x in xs:
            le, te, y, t = self.at(x)
            u = (x - span[0]) / (span[1] - span[0])
            c0 = (_lerp(*front, u) + gap - le) / (te - le) if front else 0
            c1 = (_lerp(*rear, u) - gap - le) / (te - le) if rear else 1
            _check(0 <= c0 < c1 <= 1, f"a panel edge at {x:.2f} is off the surface")
            sections.append([x, le, te, y, t, c0, c1])
        return self._shape(side, sections, proud=proud, upperOnly=upper_only)


class Fin(Surface):
    """A surface standing on the centreline. Its stations' first value is a height
    above the ground, and the fourth is not used."""

    def _shape(self, side: str, sections: list, **extra: Any) -> dict:
        return {"type": "foil", "normal": [1, 0, 0], "chordwise": self.chordwise, **extra,
                "sections": [[[0, y, -le], [0, y, -te], t, c0, c1]
                             for y, le, te, _, t, c0, c1 in sections]}


def _revolve(center: Vec, outline: list[Vec], segments: int, **extra: Any) -> dict:
    return {"type": "revolve", "center": center, "outline": outline, "segments": int(segments),
            **extra}


def _part(name: str, shape: dict, material: str | None = None) -> dict:
    """A part; ``material`` replaces its object's material."""
    part = {"name": name, "shape": shape}
    return {**part, "material": material} if material else part


def _obj(node_id: str, origin: Vec, material: str, parts: list[dict]) -> dict:
    return {"id": node_id, "origin": origin, "material": material, "parts": parts}


def _side_sign(side: str) -> float:
    if side not in ("left", "right"):
        raise LayoutError(f"side must be 'left' or 'right', not {side!r}")
    return 1.0 if side == "left" else -1.0  # +X is the aircraft's left


# --- the twin-jet layout ------------------------------------------------------------


def twin_jet(g: Inputs) -> list[dict]:
    """A low-wing twin with a conventional tail."""
    a = g.bundle.aircraft.id
    obj: list[dict] = []

    # Fuselage: one smooth skin along the outline in geometry.yaml.
    height, width = g.dim("fuselage-height"), g.dim("fuselage-width")
    r = width / 2
    # Level attitude (ADR 0005): the mean of the crown heights fore and aft.
    crown = (g.dim("fuselage-crown-height-fwd") + g.dim("fuselage-crown-height-aft")) / 2
    keel = crown - height
    outline = g.profile("fuselage-outline")  # top, bottom, half-width
    tops, bottoms, half_widths = outline.columns
    _check(outline.x[0] == 0 and outline.x[-1] == g.dim("fuselage-length"),
           "fuselage-outline must run from the nose (0) to fuselage-length")
    _check(math.isclose(max(b - t for t, b in zip(tops, bottoms)), height)
           and math.isclose(max(half_widths), r),
           "fuselage-outline does not reach fuselage-height and fuselage-width")
    segs = g.prop("fuselage-segments")

    def section(z: float) -> tuple[float, float, float]:
        """Centre height, half-height and half-width of the fuselage at z."""
        top, bottom, half_width = outline.at(-z)
        return crown - (top + bottom) / 2, (bottom - top) / 2, half_width

    def half_width_at(z: float, y: float) -> float:
        """Half-width of the fuselage at z and height y; 0 above or below it."""
        y_c, h, w = section(z)
        return w * math.sqrt(max(0.0, 1 - ((y - y_c) / h) ** 2)) if h > 0 else 0.0

    body = []
    for d in outline.stations():
        y_c, h, w = section(-d)
        body.append([-d, y_c, w, h, h])

    # The belly fairing around the wing root is part of the fuselage.
    belly = g.profile("belly-fairing-outline")  # top, bottom, half-width
    _check(math.isclose(crown - max(belly.columns[1]), g.dim("belly-fairing-ground-clearance"),
                        abs_tol=0.01),
           "belly-fairing-outline does not reach belly-fairing-ground-clearance")
    def belly_skin(belly: Profile, wall: float) -> dict:
        """The belly fairing as a panel outside the fuselage, so it does not fill the cavity.

        Its sections are squared ovals through the outline's top, bottom and
        half-width, as a solid loft through them would be; the panel keeps only the
        part of each below where it meets the fuselage, and runs on into the wall
        (half its thickness) so no seam shows.
        """
        power = 2 / g.prop("belly-fairing-squareness")
        rows, thick = g.prop("belly-fairing-rows"), g.prop("belly-fairing-thickness")

        def oval(t: float) -> float:
            return math.copysign(abs(t) ** power, t)

        def fairing(d: float) -> tuple[float, float, float]:
            top, bottom, half_width = belly.at(d)
            return crown - (top + bottom) / 2, (bottom - top) / 2, half_width

        def point(d: float, a: float, less: float = 0.0) -> Vec:
            y_b, h_b, w_b = fairing(d)
            return [(w_b - less) * oval(math.cos(a)), y_b + (h_b - less) * oval(math.sin(a)), -d]

        def outside(d: float, a: float) -> bool:
            x, y, z = point(d, a)
            y_c, h, w = section(z)
            return (x / (w - wall / 2)) ** 2 + ((y - y_c) / (h - wall / 2)) ** 2 >= 1

        def meets(d: float) -> float | None:
            """The angle up the left side where the fairing enters the wall, from -pi/2
            underneath; None if it is inside the fuselage there."""
            if not outside(d, -math.pi / 2):
                return None
            steps = [-math.pi / 2 + math.pi * k / 400 for k in range(401)]
            flags = [outside(d, a) for a in steps]
            k = flags.index(False) if False in flags else len(flags) - 1
            _check(not any(flags[k:]), f"the belly fairing meets the fuselage twice at {d:.2f} m")
            lo, hi = steps[k - 1], steps[k]
            for _ in range(40):
                mid = (lo + hi) / 2
                lo, hi = (mid, hi) if outside(d, mid) else (lo, mid)
            return lo

        def edge(d0: float, d1: float) -> float:
            """Where the fairing first shows, between an inside and an outside station."""
            for _ in range(30):
                mid = (d0 + d1) / 2
                d0, d1 = (d0, mid) if (meets(mid) is None) != (meets(d0) is None) else (mid, d1)
            return d1 if meets(d1) is not None else d0

        ds = belly.stations()
        shown = [d for d in ds if meets(d) is not None]
        _check(bool(shown), "the belly fairing is inside the fuselage everywhere")
        first, last = ds.index(shown[0]), ds.index(shown[-1])
        _check(shown == ds[first:last + 1], "the belly fairing shows in more than one place")
        if first > 0:
            shown.insert(0, edge(ds[first - 1], ds[first]))
        if last < len(ds) - 1:
            shown.append(edge(ds[last + 1], ds[last]))
        outer, inner = [], []
        for d in shown:
            reach = meets(d) + math.pi / 2
            angles = [-math.pi / 2 + reach * (2 * k / rows - 1) for k in range(rows + 1)]
            outer.append([point(d, t) for t in angles])
            inner.append([point(d, t, thick) for t in angles])
        return {"type": "shell", "outer": outer, "inner": inner}

    # The fuselage is hollow from the cavity's start to just past the aft end of the
    # main deck compartment, which stands in for the aft pressure bulkhead. The cargo
    # doors that open outward (main deck, forward and aft) have a hole cut through it
    # behind them: the door panel's outline (from the sill to the hinge, as wide as
    # the clear opening), a little inside its rounded corners so the closed door
    # covers it. The main deck door reaches above its clear opening to its hinge, so
    # its hole does too.
    wall, clearance = g.prop("fuselage-wall"), g.prop("interior-clearance")
    md_start = g.dim("main-deck-compartment-start-from-nose")
    md_end = md_start + g.spec(f"{a}.main-deck-cargo-compartment", "length")
    md_door_d, md_door_w = (g.dim("main-deck-cargo-door-centre-from-nose"),
                            g.dim("main-deck-cargo-door-width"))
    md_sill = g.spec(f"{a}.main-deck-cargo-door", "sill-height")
    corner_inset = g.prop("door-corner-radius") * (1 - 1 / math.sqrt(2))

    def opening(side: str, d: float, width: float, sill: float, top: float) -> dict:
        return {"side": side,
                "z": [-(d - width / 2) - corner_inset, -(d + width / 2) + corner_inset],
                "y": [sill + corner_inset, top - corner_inset]}

    md_hinge = crown - g.dim("main-deck-cargo-door-hinge-below-crown")
    openings = [opening(g.dim("main-deck-cargo-door-side"), md_door_d, md_door_w, md_sill,
                        md_hinge)]
    for name in ("fwd", "aft"):
        openings.append(opening(
            g.dim("lower-deck-cargo-doors-side"), g.dim(f"{name}-cargo-door-centre-from-nose"),
            g.dim(f"{name}-cargo-door-width"),
            g.spec(f"{a}.lower-deck-floor", f"floor-height-{name}"),
            g.spec(f"{a}.lower-deck-floor", f"floor-height-{name}")
            + g.dim(f"{name}-cargo-door-height")))
    # A little longer than the compartment, so its end does not lie on the cavity's end.
    cavity = [-g.prop("cavity-start-from-nose"), -(md_end + clearance)]
    for o in openings:
        _check(cavity[0] > o["z"][0] and o["z"][1] > cavity[1],
               "the cavity must reach past every cargo door opening")

    obj.append(_obj(f"{a}.fuselage", [0, 0, 0], "structure", [
        _part("body", {**_loft(body, segs), "hollow": cavity, "wall": wall,
                       "openings": openings}),
        _part("belly-fairing", belly_skin(belly, wall)),
    ]))

    # Inside: the deck floors and the cargo spaces above them, as flat-sided solids
    # through cross-sections of the inner skin.
    step, floor_t = g.prop("interior-steps"), g.prop("floor-thickness")

    def inner_half_width(z: float, y: float) -> float:
        y_c, h, w = section(z)
        h, w = h - wall, w - wall
        return max(0.0, w * math.sqrt(max(0.0, 1 - ((y - y_c) / h) ** 2)) - clearance)

    def lowest_floor(z: float) -> float:
        """The lowest a floor's underside can be at z and still be min-floor-half-width wide."""
        y_c, h, w = section(z)
        h, w = h - wall, w - wall
        k = (g.prop("min-floor-half-width") + clearance) / w
        _check(k < 1, f"the fuselage is too narrow for a floor at z={z:.2f}")
        return y_c - h * math.sqrt(1 - k * k)

    def inner_top(z: float) -> float:
        y_c, h, _ = section(z)
        return y_c + h - wall - clearance

    def stations(d0: float, d1: float) -> list[float]:
        n = max(1, math.ceil((d1 - d0) / step - 1e-9))
        return [-(d0 + (d1 - d0) * i / n) for i in range(n + 1)]

    def slab(d0: float, d1: float, top: float, name: str) -> dict:
        """A floor from ``d0`` to ``d1`` from the nose, its upper surface at ``top``,
        raised where the fuselage narrows towards the tail so it keeps a usable width."""
        sections = []
        for z in stations(d0, d1):
            y1 = max(top, lowest_floor(z) + floor_t)
            y0 = y1 - floor_t
            w0, w1 = inner_half_width(z, y0), inner_half_width(z, y1)
            sections.append([z, [[-w0, y0], [w0, y0], [w1, y1], [-w1, y1]]])
        return {"type": "prism", "sections": sections}

    def space(d0: float, d1: float, bottom: float, top: float, name: str, rows: int = 8) -> dict:
        """The cargo space above a floor: up the inner skin from ``bottom`` to ``top``."""
        sections = []
        for z in stations(d0, d1):
            y0 = max(bottom, lowest_floor(z) + floor_t) + clearance  # clear of the floor
            y1 = min(top, inner_top(z))
            _check(y1 - y0 > 0.5, f"{name} is too low at z={z:.2f}")
            side = [[inner_half_width(z, _lerp(y0, y1, k / rows)), _lerp(y0, y1, k / rows)]
                    for k in range(rows + 1)]
            sections.append([z, [*([-x, y] for x, y in reversed(side)), *side]])
        return {"type": "prism", "sections": sections}

    md_floor = g.spec(f"{a}.main-deck-floor", "floor-height")
    obj.append(_obj(f"{a}.main-deck-floor", [0, md_floor, -md_start], "floor", [
        _part("floor", slab(md_start, md_end, md_floor, "main-deck-floor")),
    ]))
    obj.append(_obj(f"{a}.main-deck-cargo-compartment", [0, md_floor, -md_start], "cargo-space", [
        _part("space", space(md_start, md_end, md_floor,
                             md_floor + g.spec(f"{a}.main-deck-cargo-compartment", "contour-height"),
                             "main-deck-cargo-compartment")),
    ]))
    # The lower deck compartments, fore to aft. The forward one starts at its door; the
    # aft one ends at its door, where the bulk compartment starts.
    lower = f"{a}.lower-deck-cargo-compartments"
    fwd_start = g.dim("fwd-compartment-start-from-nose")
    aft_end = g.dim("aft-compartment-end-from-nose")
    compartments = [
        ("forward", fwd_start, fwd_start + g.spec(lower, "length-fwd"), "fwd"),
        ("aft", aft_end - g.spec(lower, "length-aft"), aft_end, "aft"),
        ("bulk", aft_end, aft_end + g.spec(lower, "length-bulk"), "bulk"),
    ]
    _check(compartments[0][2] < compartments[1][1] and compartments[2][2] < md_end,
           "the lower deck compartments overlap or run past the cavity")
    md_underside = md_floor - floor_t - clearance
    lower_floors, lower_spaces = [], []
    for name, d0, d1, key in compartments:
        height = g.spec(f"{a}.lower-deck-floor", f"floor-height-{key}")
        lower_floors.append(_part(name, slab(d0, d1, height, f"lower-deck-floor/{name}")))
        lower_spaces.append(_part(name, space(d0, d1, height, md_underside,
                                              f"{lower}/{name}")))
    lower_origin = [0, g.spec(f"{a}.lower-deck-floor", "floor-height-fwd"), -fwd_start]
    obj.append(_obj(f"{a}.lower-deck-floor", lower_origin, "floor", lower_floors))
    obj.append(_obj(lower, lower_origin, "cargo-space", lower_spaces))

    # Nose landing gear and the fairing over it.
    z_nlg = -g.spec(f"{a}.nose-landing-gear", "nose-to-gear")
    nw_d, nw_w = g.dim("nose-tyre-diameter"), g.dim("nose-tyre-width")
    nw_spacing = g.spec(f"{a}.nose-landing-gear", "wheel-spacing")
    wheel_segs, rod_segs = g.prop("wheel-segments"), g.prop("gear-rod-segments")
    _check(nw_spacing > nw_w, "nose wheels overlap")
    axle_r, link_r = g.prop("nose-axle-radius"), g.prop("nose-torque-link-radius")
    # The leg is an empty on its trunnion; each piece is a node of its own,
    # with its origin on the axis it moves about (ADR 0005, D2).
    nlg = f"{a}.nose-landing-gear"
    obj.append(_obj(nlg, [0, keel, z_nlg], "gear", []))
    obj.append(_obj(f"{nlg}-shock-strut", [0, keel, z_nlg], "gear", [
        _part("strut", _strut([0, 0, z_nlg], g.panels("nose-strut-outline"),
                              g.prop("nose-strut-top"), wheel_segs)),
        _part("axle", _rod([-nw_spacing / 2, nw_d / 2, z_nlg], [nw_spacing / 2, nw_d / 2, z_nlg],
                           axle_r, rod_segs)),
    ]))
    # The torque link: an elbow behind the strut, hinged at its upper end.
    link = [[0, y, z_nlg - aft] for y, aft in g.panels("nose-torque-link")]
    obj.append(_obj(f"{nlg}-torque-link", max(link, key=lambda p: p[1]), "gear", [
        _part(f"link-{i}", _rod(p, q, link_r, rod_segs))
        for i, (p, q) in enumerate(zip(link, link[1:]), 1)
    ]))
    # The dragstay: a V from the strut up to the fuselage, hinged across its top.
    (foot_y, foot_fwd), (top_y, top_fwd) = g.panels("nose-brace")
    spread = g.prop("nose-brace-half-spread")
    obj.append(_obj(f"{nlg}-dragstay", [0, top_y, z_nlg + top_fwd], "gear", [
        _part(f"brace-{side}", _rod([0, foot_y, z_nlg + foot_fwd],
                                    [s * spread, top_y, z_nlg + top_fwd],
                                    g.prop("nose-brace-radius"), rod_segs))
        for side, s in (("left", 1.0), ("right", -1.0))
    ]))
    wheels = []
    for side, s in (("left", 1.0), ("right", -1.0)):
        wheels += _wheel(f"wheel-{side}", [s * nw_spacing / 2, nw_d / 2, z_nlg], nw_d, nw_w,
                         g.dim("nose-wheel-rim-diameter"), wheel_segs)
    obj.append(_obj(f"{nlg}-wheels", [0, nw_d / 2, z_nlg], "gear", wheels))

    # The fairing is a blister: its edges lie on the fuselage skin, and it bulges
    # below the keel. The sections reach a little way inside the fuselage.
    blister = g.profile("nose-gear-fairing-outline")  # edge, bottom
    _check(math.isclose(crown - max(blister.columns[1]),
                        g.dim("nose-gear-fairing-ground-clearance"), abs_tol=0.01),
           "nose-gear-fairing-outline does not reach nose-gear-fairing-ground-clearance")
    blister_sections = []
    for d in blister.stations():
        edge, bottom = blister.at(d)
        y_edge, closed = crown - edge, d in (blister.x[0], blister.x[-1])
        w = 0.0 if closed else half_width_at(-d, y_edge)
        blister_sections.append([-d, y_edge, w, 0.0 if closed else 0.2, bottom - edge])
    obj.append(_obj(f"{a}.nose-gear-fairing", [0, keel, z_nlg], "structure", [
        _part("blister", _loft(blister_sections, g.prop("nose-gear-fairing-segments"))),
    ]))

    # Wings: an aerofoil skin per side, from inside the fuselage to the winglet.
    semi = g.spec(a, "wingspan") / 2
    planform = g.profile("wing-planform")  # leading edge, trailing edge
    front_view = g.profile("wing-front-view")  # height, thickness
    x_tip, y_tip = planform.x[-1], front_view.columns[0][-1]
    _check(planform.x[0] == front_view.x[0] and x_tip == front_view.x[-1],
           "wing-planform and wing-front-view must cover the same span")
    _check(math.isclose(planform.columns[0][-1], g.dim("wing-tip-le-from-nose"), abs_tol=0.01)
           and math.isclose(planform.columns[1][-1], g.dim("wing-tip-te-from-nose"), abs_tol=0.01),
           "wing-planform does not end at the sourced wing tip")
    _check(math.isclose(y_tip, g.dim("wing-tip-height")),
           "wing-front-view does not end at wing-tip-height")
    wing = Surface([[x, *planform.linear(x), *front_view.at(x)]
                 for x in sorted({*planform.x, *front_view.x})], int(g.prop("wing-chordwise")))

    # Winglets: canted out from just inside the tip to the full span and height.
    wl_base, wl_top = g.prop("winglet-base-edges"), g.prop("winglet-top-edges")
    wl_t = g.prop("winglet-thickness")
    y_top = g.dim("winglet-top-height")
    out, up = semi - x_tip, y_top - y_tip
    _check(out > 0 and up > 0, "the winglet must rise outward from the wing tip")

    def winglet(side: str) -> dict:
        s = _side_sign(side)
        inset = 0.1  # fraction of the winglet buried in the wing tip
        ends = [(x_tip - out * inset, y_tip - up * inset, wl_base, wl_t[0]),
                (semi, y_top, wl_top, wl_t[1])]
        return {"type": "foil", "normal": [-s * up, out, 0], "chordwise": wing.chordwise,
                "sections": [[[s * x, y, -e[0]], [s * x, y, -e[1]], t, 0, 1] for x, y, e, t in ends]}

    # Flap-track fairings: pods under the trailing edge, reaching aft of it.
    pod_ahead, pod_aft = g.prop("flap-track-fairing-reach")
    pod_w, pod_h = g.prop("flap-track-fairing-width"), g.prop("flap-track-fairing-depth")

    def pod(side: str, x: float) -> dict:
        te = wing.at(x)[1]
        sections = []
        for u, size in ((0, 0), (0.12, 0.55), (0.3, 0.9), (0.5, 1), (0.75, 0.75), (0.92, 0.35), (1, 0)):
            d = te - pod_ahead + u * (pod_ahead + pod_aft)
            y = wing.lower(x, d)
            sections.append([-d, y, size * pod_w / 2, size * 0.1, size * pod_h])
        return _loft(sections, g.prop("flap-track-fairing-segments"), x=_side_sign(side) * x)

    sides = ("left", "right")
    root_le, _, y_root, _ = wing.at(wing.stations[0][0])
    origin = [0, y_root, -root_le]
    obj.append(_obj(f"{a}.wings", origin, "structure", [
        *(_part(side, wing.shape(side)) for side in sides),
        *(_part(f"winglet-{side}", winglet(side)) for side in sides),
        *(_part(f"flap-track-fairing-{i}-{side}", pod(side, x)) for side in sides
          for i, x in enumerate(g.dim("flap-track-fairing-positions"), 1)),
    ]))

    # Control surfaces: one panel for each in the plan view, numbered from the root.
    gap, proud = g.prop("panel-gap"), g.prop("panel-proud")
    for name in ("slats", "spoilers", "flaps", "ailerons"):
        parts = []
        for side in sides:
            for i, (x0, x1, *edges) in enumerate(g.panels(f"{name}-panels"), 1):
                first, second = tuple(edges[:2]), tuple(edges[2:]) or None
                front, rear = (None, first) if name == "slats" else (first, second)
                parts.append(_part(f"{side}-{i}", wing.panel(
                    side, (x0, x1), front, rear, gap, proud, upper_only=name == "spoilers")))
        obj.append(_obj(f"{a}.{name}", origin, "control", parts))

    # Engines: every engine node of every option, each under its wing. The nacelle
    # is one solid with a hollow intake and a hollow nozzle.
    x_eng = g.dim("engine-centreline-spacing") / 2
    nac_segs = g.prop("nacelle-segments")
    fan_d, fan_r = g.prop("fan-face-distance"), g.prop("fan-diameter") / 2
    hub_r, hub_len = g.prop("spinner-diameter") / 2, g.prop("spinner-length")
    wall, depth = g.prop("nozzle-wall"), g.prop("nozzle-depth")
    engine_ids = [n.id for n in g.bundle.nodes
                  if n.geometry == "mesh" and n.id.startswith(f"{a}.engine-")]
    _check(bool(engine_ids), "no engine nodes with geometry: mesh")

    def nozzle(end: Vec) -> list[Vec]:
        """From the rim of a nozzle, forward along its inside and in to the axis."""
        d, radius, _ = end
        return [[d, radius - wall, 0], [d - depth, radius, 0], [d - depth, 0, 0]]

    def outline_rows(profile: Profile) -> list[Vec]:
        return [[d, *profile.at(d)] for d in profile.stations()]

    def engine_parts(engine: str, center: Vec, cowl: Profile, core: Profile | None) -> list[dict]:
        throat = g.dim(f"nacelle-intake-diameter-{engine}") / 2
        lip = cowl.columns[0][0]
        intake = [[fan_d, 0, 0], [fan_d, fan_r, 0], [0.35, throat, 0],
                  [0.1, _lerp(throat, lip, 0.2), 0], [0.02, _lerp(throat, lip, 0.6), 0]]
        skin = outline_rows(cowl)
        raked = [i for i, (d, *_) in enumerate([*intake, *skin]) if i >= 2 and d <= 0.35]
        parts = [
            _part("nacelle", _revolve(center, [*intake, *skin, *nozzle(skin[-1])], nac_segs,
                                      rake=g.prop("intake-rake"), raked=raked)),
            _part("fan", {"type": "fan", "center": [*center[:2], center[2] - fan_d + 0.15],
                          "hub": hub_r * 0.9, "tip": fan_r - 0.02, "chord": 0.25,
                          "blades": int(g.prop("fan-blades"))}, "engine-dark"),
            _part("spinner", _revolve(center, [
                [fan_d - hub_len, 0, 0], [fan_d - hub_len * 0.95, hub_r * 0.25, 0],
                [fan_d - hub_len * 0.65, hub_r * 0.65, 0], [fan_d - hub_len * 0.3, hub_r * 0.92, 0],
                [fan_d, hub_r, 0], [fan_d, 0, 0]], nac_segs)),
        ]
        last = skin[-1]
        if core:
            rows = outline_rows(core)
            last = rows[-1]
            parts.append(_part("core", _revolve(
                center, [[rows[0][0], 0, 0], *rows, *nozzle(last)], nac_segs), "engine-dark"))
        # The exhaust plug ends level with the nozzle.
        end, plug_r = last[0], last[1] * 0.5
        parts.append(_part("plug", _revolve(center, [
            [end - depth, 0, 0], [end - depth, plug_r, 0], [end - depth * 0.5, plug_r * 0.7, 0],
            [end, 0, 0]], nac_segs), "engine-dark"))
        return parts

    for eid in engine_ids:
        side = "left" if "-left" in eid else "right" if "-right" in eid else ""
        s = _side_sign(side)
        engine = eid.removeprefix(f"{a}.engine-{side}-")  # e.g. "trent-700"
        cowl = g.profile(f"nacelle-outline-{engine}")  # radius, extra below
        # A core behind the cowl, if this engine's nacelle shows one.
        core_key = f"core-outline-{engine}"
        core = g.profile(core_key) if core_key in g.geometry.profiles else None
        tail = core or cowl
        _check(cowl.x[0] == 0 and tail.x[-1] == g.dim(f"nacelle-length-{engine}")
               and math.isclose(2 * tail.columns[0][-1], g.dim(f"nacelle-exhaust-diameter-{engine}")),
               f"the {engine} outline does not match its nacelle length and exhaust diameter")
        rows = outline_rows(cowl)
        _check(math.isclose(max(2 * r + e for _, r, e in rows), g.dim(f"nacelle-height-{engine}"),
                            abs_tol=0.01), f"the {engine} outline does not reach its nacelle height")
        for d, section_width in g.dim(f"nacelle-sections-{engine}"):
            drawn = (cowl if d <= cowl.x[-1] else tail).at(d)[0]
            _check(math.isclose(2 * drawn, section_width, abs_tol=0.01),
                   f"the {engine} outline misses its section at {d} m")
        z_in = -g.mirrored_spec(eid, "nose-to-intake")
        y_e = g.mirrored_spec(eid, "nacelle-ground-clearance") + max(r + e for _, r, e in rows)
        center = [s * x_eng, y_e, z_in]
        obj.append(_obj(eid, center, "engine", engine_parts(engine, center, cowl, core)))

    # Pylons: one per side, shared by the engine types, from inside the nacelle into the wing.
    pylon = g.profile("pylon-outline")  # top, bottom, half-width
    pylon_sections = []
    for d in pylon.stations():
        top, bottom, w = pylon.at(d)
        h = (top - bottom) / 2
        pylon_sections.append([-d, (top + bottom) / 2, w, h, h])
    for side in sides:
        _check(any(f".engine-{side}-" in eid for eid in engine_ids),
               f"no {side} engine for the {side} pylon")
        x = _side_sign(side) * x_eng
        obj.append(_obj(f"{a}.pylon-{side}", [x, wing.at(x_eng)[2], -pylon.x[0]], "structure", [
            _part("pylon", _loft(pylon_sections, g.prop("pylon-segments"),
                                 g.prop("pylon-squareness"), x)),
        ]))

    # Main landing gear: a strut from the wing down to a four-wheel bogie, with a
    # brace running inboard and up to the wing.
    track = g.spec(a, "main-gear-track")
    mw_d, mw_w = g.dim("main-tyre-diameter"), g.dim("main-tyre-width")
    for side in ("left", "right"):
        gid = f"{a}.main-landing-gear-{side}"
        s = _side_sign(side)
        z_g = -g.mirrored_spec(gid, "nose-to-gear")
        wb = g.mirrored_spec(gid, "bogie-wheelbase")
        axle = g.mirrored_spec(gid, "axle-wheel-spacing")
        x_g = s * track / 2
        y_leg = wing.at(track / 2)[2]
        y_axle = mw_d / 2
        # The leg is an empty on its trunnion, its pieces nodes of their own.
        obj.append(_obj(gid, [x_g, y_leg, z_g], "gear", []))
        obj.append(_obj(f"{gid}-shock-strut", [x_g, y_leg, z_g], "gear", [
            _part("strut", _strut([x_g, 0, z_g], g.panels("main-strut-outline"), y_leg,
                                  wheel_segs)),
        ]))
        # The bogie beam pivots at the foot of the strut and carries both axles.
        bogie = [_part("beam", _rod([x_g, y_axle, z_g - wb / 2 - 0.1],
                                    [x_g, y_axle, z_g + wb / 2 + 0.1],
                                    g.prop("main-bogie-radius"), rod_segs))]
        wheels = []
        for fa, dz in (("fwd", wb / 2), ("aft", -wb / 2)):
            bogie.append(_part(f"axle-{fa}", _rod(
                [x_g - axle / 2, y_axle, z_g + dz], [x_g + axle / 2, y_axle, z_g + dz],
                g.prop("main-axle-radius"), rod_segs)))
            for io, dx in (("inner", -axle / 2), ("outer", axle / 2)):
                wheels += _wheel(f"wheel-{fa}-{io}", [x_g + s * dx, y_axle, z_g + dz], mw_d, mw_w,
                                 g.dim("main-wheel-rim-diameter"), wheel_segs)
        obj.append(_obj(f"{gid}-bogie-beam", [x_g, y_axle, z_g], "gear", bogie))
        # The sidestay runs from the strut up into the wing, hinged at the wing;
        # the lockstay holds its middle, hinged on the strut.
        foot_y, top_in = g.prop("main-brace-foot-height"), g.prop("main-brace-top-inboard")
        brace = [[x_g, foot_y, z_g], [x_g - s * top_in, wing.at(track / 2 - top_in)[2], z_g]]
        middle = [_lerp(p, q, 0.6) for p, q in zip(*brace)]
        brace_r = g.prop("main-brace-radius")
        lock_top = [x_g, y_leg - 0.3, z_g]
        obj.append(_obj(f"{gid}-sidestay", brace[1], "gear", [
            _part("brace", _rod(*brace, brace_r, rod_segs)),
        ]))
        obj.append(_obj(f"{gid}-lockstay", lock_top, "gear", [
            _part("link", _rod(middle, lock_top, brace_r * 0.6, rod_segs)),
        ]))
        obj.append(_obj(f"{gid}-wheels", [x_g, y_axle, z_g], "gear", wheels))

    # Cross-checks between the research data and geometry.yaml.
    z_mlg = -g.spec(f"{a}.main-landing-gear-left", "nose-to-gear")
    _check(math.isclose(z_nlg - z_mlg, g.spec(a, "wheelbase"), abs_tol=0.02),
           "wheelbase does not match the nose-to-gear distances of the two gears")
    axle = g.spec(f"{a}.main-landing-gear-left", "axle-wheel-spacing")
    _check(math.isclose(track + axle + mw_w, g.spec(a, "main-gear-outer-width"), abs_tol=0.02),
           "main-gear-outer-width does not match track + axle-wheel-spacing + main-tyre-width")

    # Horizontal stabilizer and elevators.
    hs_outline = g.profile("tailplane-outline")  # leading, trailing, height, thickness
    _, hs_tip_te, hs_tip_y, _ = (c[-1] for c in hs_outline.columns)
    _check(math.isclose(hs_outline.x[-1], g.spec(f"{a}.horizontal-stabilizer", "span") / 2)
           and math.isclose(hs_tip_te, g.dim("tailplane-tip-te-from-nose"))
           and math.isclose(hs_tip_y, g.dim("tailplane-tip-height")),
           "tailplane-outline does not end at the sourced span, trailing edge and height")
    chordwise = int(g.prop("tail-chordwise"))
    tailplane = Surface(hs_outline.rows, chordwise)
    hs_le, _, hs_y, _ = tailplane.at(hs_outline.x[0])
    obj.append(_obj(f"{a}.horizontal-stabilizer", [0, hs_y, -hs_le], "structure",
                    [_part(side, tailplane.shape(side)) for side in sides]))
    elevators = g.panels("elevators-panels")
    obj.append(_obj(f"{a}.elevators", [0, hs_y, -elevators[0][2]], "control", [
        _part(f"{side}-{i}", tailplane.panel(side, (x0, x1), (f0, f1), None, gap, proud))
        for side in sides for i, (x0, x1, f0, f1) in enumerate(elevators, 1)
    ]))

    # Vertical stabilizer and rudder. The outline starts a little below the crown,
    # which drops slightly towards the tail.
    fin_outline = g.profile("fin-outline")  # leading, trailing, thickness, by height
    fin_tip_le, fin_tip_te, _ = (c[-1] for c in fin_outline.columns)
    fin_root_le = g.dim("fin-root-le-from-nose")
    fin_height = g.spec(f"{a}.vertical-stabilizer", "height-above-fuselage")
    fin_top = crown + fin_height
    _check(abs(fin_top - g.spec(a, "overall-height")) <= 0.3,
           f"fin tip at {fin_top:.2f} m is more than 0.3 m from overall-height: "
           "check the crown heights")
    _check(math.isclose(fin_tip_te, g.spec(a, "overall-length"), abs_tol=0.02),
           "the fin tip trailing edge does not end at overall-length")
    _check(math.isclose(fin_outline.x[-1], fin_height)
           and math.isclose(fin_tip_le, fin_root_le + g.dim("fin-tip-le-aft-of-root-le"))
           and math.isclose(fin_tip_te - fin_tip_le, g.dim("fin-tip-chord"))
           and math.isclose(fin_outline.linear(0)[1], fin_root_le + g.dim("fin-root-chord")),
           "fin-outline does not match the sourced fin dimensions")
    fin = Fin([[crown + h, le, te, 0, t] for h, le, te, t in fin_outline.rows], chordwise)
    obj.append(_obj(f"{a}.vertical-stabilizer", [0, crown, -fin_root_le], "structure",
                    [_part("fin", fin.shape("left"))]))
    (h0, h1, f0, f1), = g.panels("rudder-panels")
    obj.append(_obj(f"{a}.rudder", [0, crown + h0, -f0], "control", [
        _part("surface", fin.panel("left", (crown + h0, crown + h1), (f0, f1), None, gap, proud)),
    ]))

    # Doors and windows: panels on the fuselage skin. A point on the skin is given by
    # its z and its angle round the section, from the widest point up.
    inset = g.prop("door-inset")

    def skin_angle(node: str, z: float, y: float) -> float:
        y_c, h, _ = section(z)
        _check(abs(y - y_c) < h, f"{node} is not on the fuselage side")
        return math.asin((y - y_c) / h)

    def skin_arc(z: float, t: float) -> float:
        """Metres along the skin per radian at angle t."""
        _, h, w = section(z)
        return math.hypot(w * math.sin(t), h * math.cos(t))

    def skin_point(z: float, t: float, out: float) -> Vec:
        y_c, h, w = section(z)
        nx, ny = math.cos(t) / w, math.sin(t) / h
        n = math.hypot(nx, ny)
        return [w * math.cos(t) + out * nx / n, y_c + h * math.sin(t) + out * ny / n, z]

    def skin_panel(columns: list, side: str, out: float, rows: int = 12) -> dict:
        """A panel from columns, front to rear, each ``[(z, angle) low, (z, angle) high]``."""
        grid = [[(_lerp(z0, z1, k / rows), _lerp(t0, t1, k / rows)) for k in range(rows + 1)]
                for (z0, t0), (z1, t1) in columns]
        shape = {"type": "shell",
                 "outer": [[skin_point(z, t, out) for z, t in col] for col in grid],
                 "inner": [[skin_point(z, t, -inset) for z, t in col] for col in grid]}
        return {**shape, "mirror": True} if side == "right" else shape

    def rounded(node: str, d: float, width: float, bottom: float, top: float,
                corner: float) -> list:
        """Columns of a panel centred ``d`` from the nose, with rounded corners."""
        # Columns are closer together in the rounded corners.
        curve = [corner * (1 - math.cos(math.radians(q))) for q in (0, 22.5, 45, 67.5, 90)]
        flat = width - 2 * corner
        middle = [corner + flat * i / 8 for i in range(1, 9)] if flat > 1e-6 else []
        columns = []
        for x in [*curve, *middle, *(width - c for c in reversed(curve[:-1]))]:
            z, edge = -d + width / 2 - x, min(x, width - x)
            cut = 0.0 if edge >= corner else corner - math.sqrt(corner**2 - (corner - edge) ** 2)
            t0, t1 = skin_angle(node, z, bottom), skin_angle(node, z, top)
            columns.append([(z, t0 + cut / skin_arc(z, t0)), (z, t1 - cut / skin_arc(z, t1))])
        return columns

    def skin_origin(side: str, z: float, y: float, node: str) -> Vec:
        x, y, z = skin_point(z, skin_angle(node, z, y), 0)
        return [_side_sign(side) * x, y, z]

    def door(node: str, side: str, d: float, width: float, bottom: float,
             top: float | None = None, along_skin: float | None = None) -> dict:
        """A cargo door centred ``d`` from the nose, up to height ``top`` or ``along_skin``
        metres round the skin from its sill. All four are hinged along their top edge, so
        each one's origin is the middle of that edge."""
        if along_skin is not None:
            t, steps = skin_angle(node, -d, bottom), 100
            for _ in range(steps):
                t += along_skin / steps / skin_arc(-d, t)
            y_c, h, _ = section(-d)
            top = y_c + h * math.sin(t)
        _check(top is not None and top > bottom, f"{node} has no height")
        columns = rounded(node, d, width, bottom, top, g.prop("door-corner-radius"))
        return _obj(node, skin_origin(side, -d, top, node), "door",
                    [_part("panel", skin_panel(columns, side, proud))])

    # Crew doors 1L and 1R, each with a round window. They open out and forward, so the
    # origin is the middle of the front edge.
    for side in sides:
        node = f"{a}.crew-door-{side}"
        d, bottom = g.mirrored_spec(node, "nose-to-door"), g.mirrored_spec(node, "sill-height")
        width = g.mirrored_spec(node, "clear-opening-width")
        top = bottom + g.mirrored_spec(node, "clear-opening-height")
        size, y = g.prop("crew-door-window-size"), top - g.prop("crew-door-window-below-top")
        obj.append(_obj(node, skin_origin(side, -d + width / 2, (bottom + top) / 2, node), "door", [
            _part("panel", skin_panel(rounded(node, d, width, bottom, top,
                                              g.prop("door-corner-radius")), side, proud)),
            _part("window", skin_panel(
                rounded(node, d, size, y - size / 2, y + size / 2, size / 2),
                side, proud * 1.5, 6), "glass"),
        ]))

    # Cockpit windows: the windshield from its four corners, the others from columns.
    node = f"{a}.cockpit-windows"
    corners = [(-d, math.acos(x / section(-d)[2])) for d, x in g.panels("windshield-corners")]
    inner_low, inner_high, outer_low, outer_high = corners
    windshield = [
        [tuple(_lerp(p, q, k / 8) for p, q in zip(inner_low, outer_low)),
         tuple(_lerp(p, q, k / 8) for p, q in zip(inner_high, outer_high))] for k in range(9)]
    panes = {"windshield": windshield}
    for name in ("sliding", "fixed"):
        panes[name] = [
            [(-d, skin_angle(node, -d, crown - low)), (-d, skin_angle(node, -d, crown - high))]
            for d, high, low in g.panels(f"{name}-window-outline")]
    obj.append(_obj(node, [0, *skin_point(*inner_low, 0)[1:]], "glass", [
        _part(f"{name}-{side}", skin_panel(columns, side, proud, 6))
        for name, columns in panes.items() for side in sides]))

    # Cabin windows: the same small ovals on both sides.
    node = f"{a}.cabin-windows"
    width, height = g.prop("cabin-window-width"), g.prop("cabin-window-height")
    places = g.panels("cabin-window-positions")
    obj.append(_obj(node, [0, crown - places[0][1], -places[0][0]], "glass", [
        _part(f"window-{i}-{side}", skin_panel(
            rounded(node, d, width, crown - down - height / 2, crown - down + height / 2, width / 2),
            side, proud, 6))
        for i, (d, down) in enumerate(places, 1) for side in sides]))

    # Cargo doors.
    sill = g.spec(f"{a}.main-deck-cargo-door", "sill-height")
    hinge_y = crown - g.dim("main-deck-cargo-door-hinge-below-crown")
    _check(hinge_y - sill >= g.dim("main-deck-cargo-door-height"),
           "main-deck-cargo-door is shorter than its clear opening")
    obj.append(door(f"{a}.main-deck-cargo-door", g.dim("main-deck-cargo-door-side"),
                    g.dim("main-deck-cargo-door-centre-from-nose"),
                    g.dim("main-deck-cargo-door-width"), sill, hinge_y))
    for name in ("fwd", "aft", "bulk"):
        key = f"{name}-cargo-door"
        # The AC measures door sills from floor level: the sill is the floor height.
        low = g.spec(f"{a}.lower-deck-floor", f"floor-height-{name}")
        size = g.dim(f"{key}-height")
        # The bulk door's height is sourced along the skin, the others' vertically.
        height = {"along_skin": size} if name == "bulk" else {"top": low + size}
        obj.append(door(f"{a}.{key}", g.dim("lower-deck-cargo-doors-side"),
                        g.dim(f"{key}-centre-from-nose"), g.dim(f"{key}-width"), low, **height))

    # How the outward-opening doors open: about their hinge line (the origin, on the
    # top edge), until the free edge at the door's centre points where section A-A of
    # its clearance figure draws it. Only the direction is matched: the door keeps its
    # size, so its edge ends where the drawn edge's direction meets its own swing.
    doors = {o["id"]: o for o in obj}
    for key, side, sill in (
            ("main-deck-cargo-door", g.dim("main-deck-cargo-door-side"), md_sill),
            ("fwd-cargo-door", g.dim("lower-deck-cargo-doors-side"),
             g.spec(f"{a}.lower-deck-floor", "floor-height-fwd")),
            ("aft-cargo-door", g.dim("lower-deck-cargo-doors-side"),
             g.spec(f"{a}.lower-deck-floor", "floor-height-aft"))):
        o = doors[f"{a}.{key}"]
        hinge = o["origin"]
        edge = skin_origin(side, hinge[2], sill, o["id"])
        drawn = (g.dim(f"{key}-open-edge-out"), sill + g.dim(f"{key}-open-edge-up"))
        # In the door's own side: x outward from the centreline.
        closed = math.atan2(edge[1] - hinge[1], abs(edge[0]) - abs(hinge[0]))
        opened = math.atan2(drawn[1] - hinge[1], drawn[0] - abs(hinge[0]))
        angle = math.degrees(opened - closed)
        _check(0 < angle < 180, f"{key} would not open up and out")
        # Turning about +Z lifts a door on the left (+X); about -Z one on the right.
        o["opens"] = {"axis": [0.0, 0.0, _side_sign(side)], "angle": angle}

    frame = SmallPartFrame(
        crown=crown, section=section, skin_angle=skin_angle, skin_point=skin_point,
        blister=blister, belly=belly, wing=wing, wing_tip=(x_tip, y_tip),
        tailplane=tailplane, fin=fin, fin_top=fin_top, z_nose_gear=z_nlg,
        fuselage_end=outline.x[-1], blister_sections=blister_sections)
    obj += small_parts(g, a, frame)
    obj += system_parts(g, a, frame, engine_ids, x_eng)
    return obj


@dataclass
class SmallPartFrame:
    """What the small parts are placed on: the airframe shapes of the twin-jet layout."""

    crown: float
    section: Callable[[float], tuple[float, float, float]]
    skin_angle: Callable[[str, float, float], float]
    skin_point: Callable[[float, float, float], Vec]
    blister: Profile
    belly: Profile
    wing: Surface
    wing_tip: tuple[float, float]
    tailplane: Surface
    fin: Fin
    fin_top: float
    z_nose_gear: float
    fuselage_end: float
    blister_sections: list[list[float]]
    """The nose-gear fairing's loft sections: z, centre height, half-width, up, down."""

    def lowest(self, d: float) -> float:
        """Height of the underside at ``d`` from the nose: the fuselage or a fairing below it."""
        y_c, h, _ = self.section(-d)
        heights = [y_c - h]
        for fairing in (self.blister, self.belly):
            if fairing.x[0] <= d <= fairing.x[-1]:
                heights.append(self.crown - fairing.at(d)[1])  # both list the bottom second
        return min(heights)

    def on_skin(self, node: str, d: float, height: float, side: float) -> tuple[Vec, Vec]:
        """A point on the outside and the outward normal there.

        ``side`` 1 is the left, -1 the right: the point is at ``height`` on that
        side. 0 is the centreline: on top if ``height`` is above the section's
        middle, otherwise underneath, on whichever fairing is lowest.
        """
        z = -d
        y_c, _, _ = self.section(z)
        if side == 0:
            if height > y_c:
                return [0.0, y_c + self.section(z)[1], z], [0.0, 1.0, 0.0]
            return [0.0, self.lowest(d), z], [0.0, -1.0, 0.0]
        s = 1.0 if side > 0 else -1.0
        t = self.skin_angle(node, z, height)
        x, y, _ = self.skin_point(z, t, 0)
        _, h, w = self.section(z)
        nx, ny = math.cos(t) / w, math.sin(t) / h
        n = math.hypot(nx, ny)
        return [s * x, y, z], [s * nx / n, ny / n, 0.0]


def _along(p: Vec, n: Vec, k: float) -> Vec:
    return [p[i] + n[i] * k for i in range(3)]


# How each kind of small part is drawn. Sizes are proportions in geometry.yaml.
_SKIN_PARTS: list[tuple[str, str, str, str, tuple[str, ...]]] = [
    # node, positions profile, shape, material, part names by row (else numbers)
    ("pitot-probes", "pitot-probe-positions", "pitot", "probe", ()),
    ("static-ports", "static-port-positions", "port", "probe", ()),
    ("aoa-sensors", "aoa-sensor-positions", "vane", "probe", ()),
    ("tat-probe", "tat-probe-positions", "stub", "probe", ()),
    ("vhf-antennas", "vhf-antenna-positions", "blade", "antenna", ()),
    ("satcom-antenna", "satcom-antenna-positions", "dome", "antenna", ()),
    ("elt-antenna", "elt-antenna-positions", "small-blade", "antenna", ()),
    ("gps-antennas", "gps-antenna-positions", "patch", "antenna", ()),
    ("tcas-antennas", "tcas-antenna-positions", "disc", "antenna", ("top", "bottom")),
    ("atc-antennas", "atc-antenna-positions", "small-blade", "antenna", ()),
    ("dme-antennas", "dme-antenna-positions", "small-blade", "antenna", ()),
    ("radio-altimeter-antennas", "radio-altimeter-antenna-positions", "patch", "antenna", ()),
    ("marker-antenna", "marker-antenna-positions", "disc", "antenna", ()),
    ("adf-antennas", "adf-antenna-positions", "disc", "antenna", ()),
    ("anti-collision-beacons", "beacon-light-positions", "lamp", "light-red", ("upper", "lower")),
    ("scan-lights", "scan-light-positions", "lamp", "light", ("wing", "engine")),
]


def small_parts(g: Inputs, a: str, f: SmallPartFrame) -> list[dict]:
    """Lights, antennas and probes (Phase 2 step 7).

    Positions are estimates read from the AC's drawings (profiles in
    geometry.yaml); sizes are typical, not measured (proportions). Each part
    starts a little inside the surface it stands on, so no gap shows.
    """
    sink = g.prop("small-part-sink")
    segs = int(g.prop("small-part-segments"))
    disc_t = g.prop("antenna-disc-thickness")

    def stub(p: Vec, n: Vec, length: float, r0: float, r1: float) -> dict:
        return _frustum(_along(p, n, -sink), _along(p, n, length), r0, r1, segs)

    def blade(p: Vec, n: Vec, size: list[float]) -> dict:
        height, chord = size
        # Swept back, with the tip chord half the root chord.
        lateral = [n[1], -n[0], 0.0]  # perpendicular to the normal and to the chord (z)
        root = _along(p, n, -sink)
        tip = _along(p, n, height)
        tip[2] -= chord * 0.6
        return {"type": "foil", "normal": lateral, "chordwise": 6, "sections": [
            [root, [root[0], root[1], root[2] - chord], g.prop("blade-antenna-thickness"), 0, 1],
            [tip, [tip[0], tip[1], tip[2] - chord / 2], g.prop("blade-antenna-thickness"), 0, 1],
        ]}

    def shapes(kind: str, name: str, p: Vec, n: Vec) -> list[dict]:
        if kind == "pitot":
            mast, tube = g.prop("pitot-probe")
            r = g.prop("probe-radius")
            top = _along(p, n, mast)
            return [_part(f"{name}-mast", stub(p, n, mast, r * 1.4, r)),
                    _part(f"{name}-tube", _rod([top[0], top[1], top[2] - r],
                                               [top[0], top[1], top[2] + tube], r, segs))]
        if kind == "port":
            r = g.prop("static-port-radius")
            return [_part(name, stub(p, n, disc_t / 2, r, r))]
        if kind == "vane":
            length, r = g.prop("aoa-vane")
            return [_part(name, stub(p, n, length, r, r / 3))]
        if kind == "stub":
            length, r = g.prop("tat-probe")
            return [_part(name, stub(p, n, length, r, r * 0.7))]
        if kind == "blade":
            return [_part(name, blade(p, n, g.prop("vhf-blade-antenna")))]
        if kind == "small-blade":
            return [_part(name, blade(p, n, g.prop("small-blade-antenna")))]
        if kind == "dome":
            r = g.prop("satcom-antenna-radius")
            return [_part(name, stub(p, n, g.prop("satcom-antenna-height"), r, r * 0.6))]
        if kind in ("patch", "disc"):
            r = g.prop(f"antenna-{kind}-radius")
            return [_part(name, stub(p, n, disc_t, r, r * 0.85))]
        if kind == "lamp":
            r = g.prop("light-radius")
            return [_part(name, stub(p, n, r * 0.8, r, r * 0.6))]
        raise LayoutError(f"unknown small part shape {kind!r}")

    out: list[dict] = []
    for node, key, kind, material, names in _SKIN_PARTS:
        nid = f"{a}.{node}"
        parts: list[dict] = []
        origin: Vec | None = None
        for number, d, height, side in g.panels(key):
            label = names[int(number) - 1] if names else f"{int(number)}"
            places = [(1, "left"), (-1, "right")] if side == 2 else [(side, None)]
            for s, word in places:
                p, n = f.on_skin(nid, d, height, s)
                origin = origin or p
                parts += shapes(kind, f"{label}-{word}" if word else label, p, n)
        out.append(_obj(nid, origin, material, parts))

    # Wing tip lights: navigation (red left, green right) and strobe, on the leading edge.
    x_tip, y_tip = f.wing_tip
    r = g.prop("light-radius")
    (nav_in, nav_aft), (strobe_in, strobe_aft) = g.panels("wingtip-light-positions")

    def tip_lamp(side: str, inboard: float, aft: float) -> dict:
        s = _side_sign(side)
        x = x_tip - inboard
        le = f.wing.at(x)[0]
        y = f.wing.at(x)[2]
        return _frustum([s * x, y, -(le + aft)], [s * x, y, -(le - r * 0.8)], r, r * 0.6, segs)

    # Tail lights: on the end of the tail cone, facing aft.
    end = -f.fuselage_end

    def tail_lamp(below_crown: float) -> dict:
        y = f.crown - below_crown
        return _frustum([0, y, end + sink], [0, y, end - r * 0.8], r, r * 0.6, segs)

    (_, nav_down), (_, strobe_down) = g.panels("tail-light-positions")
    nav = [_part(side, tip_lamp(side, nav_in, nav_aft),
                 "light-red" if side == "left" else "light-green") for side in ("left", "right")]
    nav.append(_part("tail", tail_lamp(nav_down)))
    out.append(_obj(f"{a}.navigation-lights", nav[0]["shape"]["end"], "light", nav))
    strobes = [_part(side, tip_lamp(side, strobe_in, strobe_aft)) for side in ("left", "right")]
    strobes.append(_part("tail", tail_lamp(strobe_down)))
    out.append(_obj(f"{a}.strobe-lights", strobes[0]["shape"]["end"], "light", strobes))

    # Logo lights: on the tailplane's upper surface, shining at the fin.
    logo = []
    for x, c in g.panels("logo-light-positions"):
        le, te, y, t = f.tailplane.at(x)
        up = y + t * foil_half_thickness(c)
        for side in ("left", "right"):
            s = _side_sign(side)
            logo.append(_part(side, _frustum([s * x, up - sink, -(le + c * (te - le))],
                                             [s * x, up + r * 0.8, -(le + c * (te - le))],
                                             r, r * 0.6, segs)))
    out.append(_obj(f"{a}.logo-lights", logo[0]["shape"]["start"], "light", logo))

    # Landing lights: under the wing, close to the fuselage.
    big = g.prop("landing-light-radius")
    landing = []
    for x, d in g.panels("landing-light-positions"):
        y = f.wing.lower(x, d)
        for side in ("left", "right"):
            s = _side_sign(side)
            landing.append(_part(side, _frustum([s * x, y + sink, -d], [s * x, y - disc_t, -d],
                                                big, big * 0.85, segs)))
    out.append(_obj(f"{a}.landing-lights", landing[0]["shape"]["start"], "light", landing))

    # Taxi, take-off and runway turn-off lights by the nose gear, facing forward.
    # A lamp the drawing puts inside the model's fairing is lowered to its underside.
    (_, taxi_x, taxi_y, taxi_fwd), (_, turn_x, turn_y, turn_fwd) = g.panels(
        "nose-gear-light-positions")
    z_g = f.z_nose_gear

    def gear_lamp(s: float, x: float, y: float, fwd: float) -> dict:
        y = min(y, f.lowest(-(z_g + fwd)) - r)
        return _frustum([s * x, y, z_g + fwd - sink], [s * x, y, z_g + fwd + r * 0.8], r, r * 0.6, segs)

    out.append(_obj(f"{a}.taxi-takeoff-lights", [0, taxi_y, z_g + taxi_fwd], "light", [
        _part(side, gear_lamp(_side_sign(side), taxi_x, taxi_y, taxi_fwd)) for side in ("left", "right")
    ]))
    out.append(_obj(f"{a}.runway-turnoff-lights", [0, turn_y, z_g + turn_fwd], "light", [
        *(_part(side, gear_lamp(_side_sign(side), turn_x, turn_y, turn_fwd))
          for side in ("left", "right")),
        _part("bracket", _rod([turn_x, turn_y, z_g + turn_fwd - sink],
                              [-turn_x, turn_y, z_g + turn_fwd - sink], r / 3, segs), "probe"),
    ]))

    # HF antenna: a strip along the fin's leading edge. VOR antenna: in the fin tip.
    ((h0, h1),) = g.panels("hf-antenna-heights")
    strip_r = g.prop("hf-antenna-radius")
    le0, le1 = f.fin.at(h0)[0], f.fin.at(h1)[0]
    out.append(_obj(f"{a}.hf-antenna", [0, h0, -le0], "antenna", [
        _part("strip", _rod([0, h0, -le0 + strip_r / 2], [0, h1, -le1 + strip_r / 2], strip_r, segs)),
    ]))
    ((d_vor, above_top),) = g.panels("vor-antenna-position")
    vor_len, vor_r = g.prop("vor-antenna")
    y_vor = f.fin_top + above_top
    out.append(_obj(f"{a}.vor-antenna", [0, y_vor, -d_vor], "antenna", [
        _part("element", _rod([0, y_vor, -d_vor + vor_len / 2], [0, y_vor, -d_vor - vor_len / 2],
                              vor_r, segs)),
    ]))
    return out


LAYOUTS: dict[str, Callable[[Inputs], list[dict]]] = {"twin-jet": twin_jet}


# --- assembling and writing --------------------------------------------------------


def system_parts(g: Inputs, a: str, f: SmallPartFrame, engine_ids: list[str],
                 x_eng: float) -> list[dict]:
    """Hydraulic, electrical and air conditioning components (Phase 3 step 6).

    Schematic: each is a plain symbol in the ``schematic`` material at the point
    the AC's ground service tables give (a connection or access door, not the
    component itself), with a typical size. Objects carry ``schematic: true`` so
    the viewer can say so. Each point is checked against the shape it should lie
    in or on, so a misread table cannot put a part in thin air.
    """
    segs = int(g.prop("small-part-segments"))
    shift = g.dim("a330-300-table-offset")
    tol = g.prop("schematic-surface-tolerance")
    out: list[dict] = []

    def rows(key: str, shifted: bool = False) -> list[tuple[float, float, float]]:
        return [(d - shift if shifted else d, x, y) for _, d, x, y in g.panels(key)]

    def along_z(c: Vec, length: float, radius: float) -> dict:
        return _rod([c[0], c[1], c[2] + length / 2], [c[0], c[1], c[2] - length / 2], radius, segs)

    def obj(node: str, origin: Vec, parts: list[dict]) -> dict:
        o = _obj(f"{a}.{node}", origin, "schematic", parts)
        o["schematic"] = True
        return o

    def inside_fuselage(node: str, d: float, x: float, y: float) -> None:
        y_c, h, w = f.section(-d)
        lowest = f.lowest(d)
        _check(lowest < y < y_c + h and abs(x) < w,
               f"{node} at {d:.2f} m from the nose is outside the fuselage and belly fairing")

    # Hydraulic reservoirs, at their drain connections (A330-300 table, moved forward).
    length, radius = g.prop("hydraulic-reservoir")
    for colour, (d, x, y) in zip(("green", "yellow", "blue"),
                                 rows("hydraulic-reservoir-positions", shifted=True)):
        node = f"{colour}-hydraulic-reservoir"
        inside_fuselage(node, d, x, y)
        # Upright, with the drain connection at its bottom.
        c = [x, y, -d]
        out.append(obj(node, c, [_part("reservoir", _rod(c, [x, y + length, -d], radius, segs))]))

    # Ram air turbine: stowed in the flap-track fairing behind its access panel.
    ((d, x, y),) = rows("ram-air-turbine-position")
    pods = g.dim("flap-track-fairing-positions")
    _check(any(abs(abs(x) - p) < g.prop("flap-track-fairing-width") for p in pods),
           "the RAT panel is not at a flap-track fairing")
    wing_under = f.wing.lower(abs(x), d)
    _check(0 < wing_under - y <= g.prop("flap-track-fairing-depth") + tol,
           "the RAT panel is not on the underside of its fairing")
    body, body_r = g.prop("ram-air-turbine")
    hub_r = g.prop("ram-air-turbine-hub-radius")
    c = [x, (y + wing_under) / 2, -d]
    out.append(obj("ram-air-turbine", c, [
        _part("body", along_z(c, body, body_r)),
        _part("hub", _frustum([c[0], c[1], c[2] + body / 2], [c[0], c[1], c[2] + body / 2 + hub_r],
                              hub_r, hub_r * 0.3, segs)),
    ]))

    # Integrated drive generators: one per engine and engine type (A330-300 tables).
    length, radius = g.prop("idg")
    for eid in engine_ids:
        side = "left" if "-left-" in eid else "right"
        engine = eid.removeprefix(f"{a}.engine-{side}-")
        number = 1 if side == "left" else 2
        (d, x, y), = [r for i, r in enumerate(rows(f"idg-positions-{engine}", shifted=True), 1)
                      if i == number]
        node = f"idg-{side}-{engine}"
        intake = g.mirrored_spec(eid, "nose-to-intake")
        bottom = g.mirrored_spec(eid, "nacelle-ground-clearance")
        height = g.dim(f"nacelle-height-{engine}")
        _check(intake < d < intake + g.dim(f"nacelle-length-{engine}")
               and abs(abs(x) - x_eng) < height / 2 and bottom - tol < y < bottom + height,
               f"{node} at {d:.2f} m from the nose is outside its nacelle")
        # Drawn under the cowl, inside its filling connection (on the PW4000 at the
        # fan cowl's trailing edge, on the Trent 700 at the bottom of the cowl):
        # moved toward the engine's axis and reaching forward from the connection.
        axis_y = bottom + max(r + e for _, r, e in g.profile(f"nacelle-outline-{engine}").rows)
        ax, ay = math.copysign(x_eng, x) - x, axis_y - y
        inset = g.prop("idg-inset")
        k = (radius + inset) / math.hypot(ax, ay)
        c = [x + ax * k, y + ay * k, -(d - inset - length / 2)]
        cowl = g.profile(f"nacelle-outline-{engine}")
        for station in (d - intake - inset - length, d - intake - inset):
            r, e = cowl.at(station)
            reach = math.hypot(c[0] - math.copysign(x_eng, x), c[1] - axis_y) + radius
            _check(reach < r + (e if c[1] < axis_y else 0),
                   f"{node} does not fit under its cowl")
        out.append(obj(node, c, [_part("generator", along_z(c, length, radius))]))

    # Connections on the underside: discs facing down, on the skin.
    big, small = g.prop("service-connector-radius")
    depth = g.prop("service-connector-depth")

    def connector(node: str, d: float, x: float, y: float, r: float) -> tuple[Vec, dict]:
        under = f.lowest(d)
        _check(abs(under - y) <= tol,
               f"{node} at {d:.2f} m from the nose is {abs(under - y):.2f} m from the underside")
        p = [x, under, -d]
        return p, _frustum([x, under + depth, -d], [x, under - depth, -d], r, r * 0.85, segs)

    # External power: a door on the nose-gear fairing's underside, just left of
    # the centreline (the AC's figure draws it beside the nose gear doors), facing
    # down. The table's mean height is checked against the fairing within the
    # tolerance: the fairing is drawn at the attitude that puts the nose lowest.
    ((d, x, y),) = rows("external-power-position")
    sections = f.blister_sections
    z = -d
    pair = next(((p, q) for p, q in zip(sections, sections[1:]) if q[0] <= z <= p[0]), None)
    _check(pair is not None, "the external power receptacles are not at the nose-gear fairing")
    t = (z - pair[0][0]) / (pair[1][0] - pair[0][0])
    _, y_c, w, _, down = (u + (v - u) * t for u, v in zip(*pair))
    _check(abs(x) < w * 0.5, "the external power receptacles are not on the fairing's underside")
    py = y_c - down * math.sqrt(1 - (x / w) ** 2)
    _check(abs(py - y) < tol, "the external power receptacles' height is not near the fairing's")
    n = [x / w ** 2, -(y_c - py) / down ** 2, 0.0]
    n = [v / math.hypot(*n) for v in n]
    p = [x, py, z]
    out.append(obj("external-power-receptacles", p, [_part("receptacles", _frustum(
        _along(p, n, -depth), _along(p, n, depth), big, big * 0.85, segs))]))

    parts, origin = [], None
    for i, (d, x, y) in enumerate(rows("ground-air-connection-positions"), 1):
        name = f"lp-{i}" if i <= 2 else f"hp-{i - 2}"
        p, disc = connector("ground-air-connections", d, x, y, big if i <= 2 else small)
        origin = origin or p
        parts.append(_part(name, disc))
    out.append(obj("ground-air-connections", origin, parts))
    return out


def _round(v: Any) -> Any:
    if isinstance(v, float):
        r = round(v, 4)
        return 0.0 if r == 0 else r
    if isinstance(v, list):
        return [_round(x) for x in v]
    if isinstance(v, tuple):
        return [_round(x) for x in v]
    if isinstance(v, dict):
        return {k: _round(x) for k, x in v.items()}
    return v


def _dump(data: object) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False) + "\n"


def make_layout(geometry: Geometry, bundle: Bundle) -> dict:
    """Build the layout and check it against the research data."""
    inputs = Inputs(geometry, bundle)
    objects = LAYOUTS[geometry.layout](inputs)

    nodes = {n.id: n for n in bundle.nodes}
    ids = [o["id"] for o in objects]
    problems: list[str] = []
    for nid in sorted({i for i in ids if ids.count(i) > 1}):
        problems.append(f"two objects for {nid}")
    for nid in ids:
        if nid not in nodes:
            problems.append(f"object {nid} is not a node in the research data")
        elif nodes[nid].geometry != "mesh":
            problems.append(f"object {nid} is for a node with geometry '{nodes[nid].geometry}'")
    for nid in sorted(n.id for n in bundle.nodes if n.geometry == "mesh" and n.id not in ids):
        problems.append(f"node {nid} has geometry: mesh but no object in the layout")
    for nid in sorted(set(geometry.explode) - set(ids)):
        problems.append(f"explode offset for {nid}, which has no object in the layout")
    if problems:
        raise LayoutError(problems, geometry.file)

    # Nest each object under its nearest ancestor that also has an object (ADR 0005 §2).
    present = set(ids)
    for o in objects:
        parent = nodes[o["id"]].parent_id
        while parent is not None and parent not in present:
            parent = nodes[parent].parent_id if parent in nodes else None
        o["parent"] = parent
    # An object without parts is an empty (a gear leg on its trunnion) that
    # only holds the objects nested under it.
    parents = {o["parent"] for o in objects}
    for o in objects:
        names = [p["name"] for p in o["parts"]]
        if len(set(names)) != len(names):
            problems.append(f"{o['id']} has two parts with the same name")
        if not names and o["id"] not in parents:
            problems.append(f"{o['id']} has no parts and no objects under it")
    if problems:
        raise LayoutError(problems, geometry.file)

    layout = {
        "note": "Generated by `aircraft-research model-layout` from geometry.yaml and the "
                "research data. Do not edit; Blender builds the GLB from it.",
        "format": LAYOUT_FORMAT,
        "aircraft": bundle.aircraft.id,
        "layout": geometry.layout,
        "frame": "ADR 0005: metres; +Y up, +Z toward the nose, +X to the left; origin on the "
                 "ground below the nose tip",
        "inputs": {
            "specifications": dict(sorted(inputs.used_specs.items())),
            "dimensions": dict(sorted(inputs.used_dimensions.items())),
            "proportions": dict(sorted(inputs.used_proportions.items())),
        },
        "objects": [{"id": o["id"], "parent": o["parent"], "origin": o["origin"],
                     **({"explode": geometry.explode[o["id"]]} if o["id"] in geometry.explode
                        else {}),
                     **({"opens": o["opens"]} if "opens" in o else {}),
                     **({"schematic": True} if o.get("schematic") else {}),
                     "material": o["material"], "parts": o["parts"]} for o in objects],
    }
    layout = _round(layout)
    layout["contentHash"] = hashlib.sha256(_dump(layout).encode()).hexdigest()[:16]
    return layout


def geometry_path(paths: Paths, aircraft_id: str) -> Path:
    return paths.models_dir / aircraft_id / GEOMETRY_FILE


def layout_path(paths: Paths, aircraft_id: str) -> Path:
    return paths.models_dir / aircraft_id / LAYOUT_FILE


def render(layout: dict) -> str:
    return _dump(layout)
