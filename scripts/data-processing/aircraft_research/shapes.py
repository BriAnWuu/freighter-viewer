"""Turn the placeholder layout's shape records into polygon meshes.

Standard library only: Blender's bundled Python imports this module to build
the model (``assets/3d-models/build_placeholder.py``), and the tests use it to
check the geometry without Blender.

Shapes are dictionaries, as written to ``layout.json``. Coordinates are in the
ADR 0005 frame (metres; +Y up, +Z toward the nose, +X to the left):

- ``box``: ``center`` and ``size`` (x, y, z), axis-aligned.
- ``frustum``: a cylinder or cone from ``start`` to ``end`` with
  ``startRadius``, ``endRadius`` and ``segments`` around it.
- ``loft``: a smooth skin through cross-sections along z (fuselage, fairings).
  Each of ``sections`` is ``[z, y, halfWidth, up, down]``: an oval whose widest
  point is at height ``y``, reaching ``up`` above it and ``down`` below it. A
  first or last section with no width closes to a point. ``exponent`` 2 gives
  ellipses; larger values give squarer sections. ``segments`` around it.
  ``x`` moves the whole loft sideways.
  Optionally hollow: ``hollow`` ``[fore z, aft z]`` and ``wall`` (thickness)
  add an inner skin between those stations, capped at both ends, so the loft
  becomes a closed shell with a cavity (the fuselage's inside). ``openings``
  then cut through both skins, each ``{"side": "left" | "right", "z": [fore,
  aft], "y": [bottom, top]}``, with a rim joining the two skins round the hole.
  The hole's fore and aft edges are sections of the loft; for its top and
  bottom edges, the segment nearest each is moved onto it along the opening's
  length, so the hole is the rectangle (as it lies on the skin). A door panel
  drawn over it should be a little larger.
- ``foil``: a lifting surface with an aerofoil section, or a panel lying on
  one. Each of ``sections`` is ``[leading edge, trailing edge, thickness, from,
  to]``: two points, the greatest thickness there, and the part of the chord it
  covers (0 to 1 for the whole surface). It is thickened along the ``normal``
  vector. ``proud`` lifts a panel off the surface it covers, and ``upperOnly``
  keeps it on the side the normal points to. ``chordwise`` steps along the chord.
- ``revolve``: a solid turned around an axis through ``center`` (x, y, z). The axis
  is fore-and-aft, or ``axis`` ``x`` (across) or ``y`` (up); distances then run
  along +x or +y instead of aft. Each of ``outline`` is ``[distance aft, radius, extra]``, going round the solid
  from one point on the axis to another; ``extra`` is added below the axis only.
  ``rake`` (degrees) leans the points marked in ``raked`` back towards the
  bottom, as an engine intake is. ``segments`` around it.
- ``fan``: ``blades`` thin twisted blades around a fore-and-aft axis at
  ``center``, between the radii ``hub`` and ``tip``, ``chord`` long.
- ``prism``: a solid through flat cross-sections along z (floors, cargo
  spaces). Each of ``sections`` is ``[z, [[x, y], ...]]``: a convex outline
  with the same number of points in every section, in the same order.
- ``shell``: a curved panel. ``outer`` and ``inner`` are equal grids of points on its
  two sides, as columns from front to rear, each from bottom to top with the
  outside of the panel on the left (+x); ``mirror`` flips it to the right.

``mesh(shape)`` returns ``(vertices, faces)``. Faces are vertex-index lists
wound so their normals point outward.
"""

from __future__ import annotations

import math

Vec = tuple[float, float, float]
Mesh = tuple[list[Vec], list[list[int]]]


def _add(a: Vec, b: Vec) -> Vec:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def _sub(a: Vec, b: Vec) -> Vec:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def _scale(a: Vec, k: float) -> Vec:
    return (a[0] * k, a[1] * k, a[2] * k)


def _cross(a: Vec, b: Vec) -> Vec:
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _dot(a: Vec, b: Vec) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _unit(a: Vec) -> Vec:
    n = math.sqrt(_dot(a, a))
    if n == 0:
        raise ValueError("zero-length vector")
    return _scale(a, 1 / n)


def _box(shape: dict) -> Mesh:
    (cx, cy, cz), (sx, sy, sz) = shape["center"], shape["size"]
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    verts = [
        (cx + dx * hx, cy + dy * hy, cz + dz * hz)
        for dx in (-1, 1) for dy in (-1, 1) for dz in (-1, 1)
    ]
    # Index = 4*ix + 2*iy + iz, where i = 0 for -1 and 1 for +1.
    faces = [
        [0, 1, 3, 2], [4, 6, 7, 5],  # -x, +x
        [0, 4, 5, 1], [2, 3, 7, 6],  # -y, +y
        [0, 2, 6, 4], [1, 5, 7, 3],  # -z, +z
    ]
    return verts, faces


def _frustum(shape: dict) -> Mesh:
    start, end = tuple(shape["start"]), tuple(shape["end"])
    r0, r1, n = shape["startRadius"], shape["endRadius"], int(shape["segments"])
    axis = _unit(_sub(end, start))
    helper = (0.0, 1.0, 0.0) if abs(axis[1]) < 0.9 else (1.0, 0.0, 0.0)
    u = _unit(_cross(axis, helper))
    v = _cross(axis, u)
    verts: list[Vec] = []
    for centre, r in ((start, r0), (end, r1)):
        for i in range(n):
            a = 2 * math.pi * i / n
            offset = _add(_scale(u, r * math.cos(a)), _scale(v, r * math.sin(a)))
            verts.append(_add(centre, offset))
    faces = [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    faces.append(list(range(n - 1, -1, -1)))
    faces.append(list(range(n, 2 * n)))
    return verts, faces


def _skin(verts: list[Vec], rings: list[list[int]]) -> Mesh:
    """Join rings of vertices into a closed skin; a one-vertex ring is a point."""
    n = max(len(r) for r in rings)
    faces: list[list[int]] = []
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            if len(a) == 1:
                faces.append([a[0], b[j], b[i]])
            elif len(b) == 1:
                faces.append([a[i], a[j], b[0]])
            else:
                faces.append([a[i], a[j], b[j], b[i]])
    if len(rings[0]) > 1:
        faces.append(list(reversed(rings[0])))
    if len(rings[-1]) > 1:
        faces.append(list(rings[-1]))
    return verts, faces


def foil_half_thickness(c: float) -> float:
    """Half-thickness at chord fraction ``c`` for a greatest thickness of 1.

    The NACA four-digit thickness curve with a closed trailing edge: a generic
    aerofoil, not the aircraft's own section.
    """
    return 5 * (0.2969 * math.sqrt(c) - 0.1260 * c - 0.3516 * c**2 + 0.2843 * c**3 - 0.1036 * c**4)


def _foil(shape: dict) -> Mesh:
    normal, n = _unit(tuple(shape["normal"])), int(shape["chordwise"])
    proud, upper_only = shape.get("proud", 0.0), shape.get("upperOnly", False)
    verts: list[Vec] = []
    rings: list[list[int]] = []
    for leading, trailing, thickness, start, end in shape["sections"]:
        chord = _sub(tuple(trailing), tuple(leading))
        extra = proud / math.sqrt(_dot(chord, chord))

        def at(c: float, off: float) -> Vec:
            return _add(_add(tuple(leading), _scale(chord, c)), _scale(normal, off))

        # Closer together at the leading edge, where the section curves most.
        steps = [(1 - math.cos(math.pi / 2 * i / n)) if start == 0 else i / n for i in range(n + 1)]
        upper, lower = [], []
        for c in (start + (end - start) * u for u in steps):
            half = thickness * foil_half_thickness(c)
            upper.append(at(c, half + proud))
            lower.append(at(c, half * 0.3 if upper_only else -half - proud))
        ring = [*reversed(upper), *lower]
        if end == 1:  # the two sides meet at the trailing edge
            ring = [at(1 + extra, 0), *ring[1:-1]]
        if start == 0:  # and at the leading edge
            k = len(ring) // 2 if end == 1 else n
            del ring[k:k + 2]
            ring.insert(k, at(-extra, 0))
        rings.append(list(range(len(verts), len(verts) + len(ring))))
        verts += ring
    return _skin(verts, rings)


_EPS = 1e-9


def _with_stations(sections: list, stations: list[float]) -> list:
    """Sections with extra ones at the given z, interpolated linearly.

    A loft's skin is straight between sections, and each vertex is linear in a
    section's values, so an interpolated section lies exactly on the skin.
    """
    out = [list(s) for s in sections]
    for z in stations:
        if any(abs(sec[0] - z) < _EPS for sec in out):
            continue
        for k in range(len(out) - 1):
            a, b = out[k], out[k + 1]
            if min(a[0], b[0]) < z < max(a[0], b[0]):
                t = (z - a[0]) / (b[0] - a[0])
                out.insert(k + 1, [z, *(a[i] + t * (b[i] - a[i]) for i in range(1, 5))])
                break
        else:
            raise ValueError(f"station z={z} is outside the loft")
    return out


def _loft(shape: dict) -> Mesh:
    sections, n = shape["sections"], int(shape["segments"])
    power = 2 / shape.get("exponent", 2)
    if len(sections) < 2:
        raise ValueError("a loft needs at least two sections")
    if any(s[2] <= 0 for s in sections[1:-1]):
        raise ValueError("only the ends of a loft can have no width")
    hollow, wall = shape.get("hollow"), shape.get("wall", 0.0)
    openings = shape.get("openings", [])
    if openings and not hollow:
        raise ValueError("openings need a hollow loft")
    if hollow:
        if wall <= 0:
            raise ValueError("a hollow loft needs a wall thickness")
        fore, aft = max(hollow), min(hollow)
        stations = [fore, aft]
        for o in openings:
            if o.get("side") not in ("left", "right"):
                raise ValueError("an opening's side is left or right")
            if not (aft < min(o["z"]) < max(o["z"]) < fore) or not o["y"][0] < o["y"][1]:
                raise ValueError("an opening must lie inside the hollow part of the loft")
            stations += list(o["z"])
        sections = _with_stations(sections, stations)

    def oval(t: float) -> float:
        return math.copysign(abs(t) ** power, t)

    x0 = shape.get("x", 0.0)
    verts: list[Vec] = []

    def angle_at(height: float, side: str, y: float, up: float, down: float) -> float:
        """The angle round a section at which its skin, on that side, is at ``height``."""
        t = (height - y) / (up if height >= y else down)
        t = max(-1.0, min(1.0, t))
        a = math.asin(math.copysign(abs(t) ** (1 / power), t))
        return a % (2 * math.pi) if side == "left" else math.pi - a

    # Along each opening, the segments nearest its top and bottom edges (chosen at
    # its middle section) move onto them. Each moves less than half a segment, so
    # the segments keep their order.
    moves: list[tuple[float, float, dict[int, tuple[str, float]]]] = []
    for o in openings:
        z_mid = sum(o["z"]) / 2
        mid = min(sections, key=lambda sec: abs(sec[0] - z_mid))
        columns: dict[int, tuple[str, float]] = {}
        for height in o["y"]:
            a = angle_at(height, o["side"], mid[1], mid[3], mid[4])
            i = round(a / (2 * math.pi / n)) % n
            if i in columns:
                raise ValueError("an opening is too short for the loft's segments")
            columns[i] = (o["side"], height)
        moves.append((min(o["z"]), max(o["z"]), columns))

    def ring(z: float, y: float, half_width: float, up: float, down: float,
             at: dict[int, float] | None = None) -> list[int]:
        first = len(verts)
        if half_width <= 0:
            verts.append((x0, y, z))
        else:
            for i in range(n):
                a = at[i] if at and i in at else 2 * math.pi * i / n
                # Rounded so that the sides at the widest point do not depend on sin(pi).
                c, s = round(math.cos(a), 12), round(math.sin(a), 12)
                verts.append((x0 + half_width * oval(c), y + (up if s > 0 else down) * oval(s), z))
        return list(range(first, len(verts)))

    def moved(sec: list[float]) -> dict[int, float]:
        """The angles of the segments moved onto opening edges at this section."""
        z, y, _, up, down = sec
        return {i: angle_at(height, side, y, up, down)
                for lo, hi, columns in moves if lo - _EPS <= z <= hi + _EPS
                for i, (side, height) in columns.items()}

    angles = [moved(sec) for sec in sections]
    # One vertex for an end that closes to a point.
    rings = [ring(*sec, at) for sec, at in zip(sections, angles)]
    if not hollow:
        return _skin(verts, rings)

    # The cavity: an inner ring for every section between the hollow's ends.
    inside = [k for k, sec in enumerate(sections) if aft - _EPS <= sec[0] <= fore + _EPS]
    inner: dict[int, list[int]] = {}
    for k in inside:
        z, y, half_width, up, down = sections[k]
        if min(half_width, up, down) <= wall:
            raise ValueError(f"the wall is thicker than the loft at z={z}")
        # The same angles as the outer skin: the rim round a hole runs straight through.
        inner[k] = ring(z, y, half_width - wall, up - wall, down - wall, angles[k])

    def cut(k: int, i: int) -> bool:
        """Whether the outer face between rings k and k + 1, segment i, is in an opening."""
        if k not in inner or k + 1 not in inner:
            return False
        pts = [verts[r[m]] for r in (rings[k], rings[k + 1]) for m in (i, (i + 1) % n)]
        for o in openings:
            sign = 1 if o["side"] == "left" else -1
            if (all(min(o["z"]) - _EPS <= p[2] <= max(o["z"]) + _EPS for p in pts)
                    and all(o["y"][0] - _EPS <= p[1] <= o["y"][1] + _EPS for p in pts)
                    and all(sign * (p[0] - x0) > _EPS for p in pts)):
                return True
        return False

    faces: list[list[int]] = []
    for k, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(n):
            j = (i + 1) % n
            if len(a) == 1:
                faces.append([a[0], b[j], b[i]])
            elif len(b) == 1:
                faces.append([a[i], a[j], b[0]])
            elif not cut(k, i):
                faces.append([a[i], a[j], b[j], b[i]])
    if len(rings[0]) > 1:
        faces.append(list(reversed(rings[0])))
    if len(rings[-1]) > 1:
        faces.append(list(rings[-1]))

    # The inner skin faces into the cavity: the outer winding, reversed.
    for k in inside[:-1]:
        a, b = inner[k], inner[k + 1]
        for i in range(n):
            j = (i + 1) % n
            if not cut(k, i):
                faces.append([b[i], b[j], a[j], a[i]])
    faces.append(list(inner[inside[0]]))
    faces.append(list(reversed(inner[inside[-1]])))

    # The rim: one quad for each edge of an opening, from the outer skin to the inner.
    for k in inside[:-1]:
        a, b, ia, ib = rings[k], rings[k + 1], inner[k], inner[k + 1]
        for i in range(n):
            if not cut(k, i):
                continue
            j = (i + 1) % n
            edges = [((a[i], a[j]), (ia[i], ia[j]), cut(k - 1, i)),
                     ((a[j], b[j]), (ia[j], ib[j]), cut(k, j)),
                     ((b[j], b[i]), (ib[j], ib[i]), cut(k + 1, i)),
                     ((b[i], a[i]), (ib[i], ia[i]), cut(k, (i - 1) % n))]
            for (p, q), (pi, qi), shared in edges:
                if not shared:
                    faces.append([p, q, qi, pi])
    return verts, faces


def _revolve(shape: dict) -> Mesh:
    (cx, cy, cz), n = shape["center"], int(shape["segments"])
    outline, raked = shape["outline"], set(shape.get("raked", []))
    axis = shape.get("axis", "z")
    lean = math.tan(math.radians(shape.get("rake", 0)))
    if outline[0][1] != 0 or outline[-1][1] != 0:
        raise ValueError("a revolved outline must start and end on the axis")
    # Lean about the top of the foremost raked ring, which stays where it is.
    top = min((outline[k] for k in raked), default=outline[0])[1]
    verts: list[Vec] = []
    rings: list[list[int]] = []
    for k, (d, r, extra) in enumerate(outline):
        first = len(verts)
        for i in range(n if r > 0 else 1):
            a = 2 * math.pi * i / n
            c, s = round(math.cos(a), 12), round(math.sin(a), 12)
            y = (r + (extra if s < 0 else 0)) * s
            back = d + (lean * (top - y) if k in raked else 0)
            if axis == "x":
                verts.append((cx + back, cy + y, cz + r * c))
            elif axis == "y":
                verts.append((cx + r * c, cy + back, cz + y))
            else:
                verts.append((cx + r * c, cy + y, cz - back))
        rings.append(list(range(first, len(verts))))
    return _skin(verts, rings)


def _fan(shape: dict) -> Mesh:
    (cx, cy, cz), n = shape["center"], int(shape["blades"])
    thickness, steps = 0.02, 4
    verts: list[Vec] = []
    faces: list[list[int]] = []
    for k in range(n):
        a = 2 * math.pi * k / n
        out, side = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
        first = len(verts)
        # The blade turns from mostly fore-and-aft at the hub to mostly across at the tip,
        # in steps: over one long step its two thin faces would cross when triangulated.
        for step in range(steps + 1):
            t = step / steps
            r, angle = shape["hub"] + (shape["tip"] - shape["hub"]) * t, 30 + 30 * t
            s, c = math.sin(math.radians(angle)), math.cos(math.radians(angle))
            for along, across in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                u, v = along * shape["chord"] / 2, across * thickness / 2
                turn, aft = u * s + v * c, u * c - v * s
                verts.append((cx + r * out[0] + turn * side[0],
                              cy + r * out[1] + turn * side[1], cz - aft))
        end = first + 4 * steps
        faces += [[first + 3, first + 2, first + 1, first], [end, end + 1, end + 2, end + 3]]
        for b in range(first, end, 4):
            faces += [[b + i, b + (i + 1) % 4, b + 4 + (i + 1) % 4, b + 4 + i] for i in range(4)]
    return verts, faces


def _shell(shape: dict) -> Mesh:
    outer, inner = shape["outer"], shape["inner"]
    cols, rows = len(outer), len(outer[0])
    if any(len(c) != rows for c in [*outer, *inner]) or len(inner) != cols:
        raise ValueError("a shell's two sides must be equal grids")
    side = -1 if shape.get("mirror") else 1
    verts = [(side * x, y, z) for grid in (outer, inner) for col in grid for x, y, z in col]

    def at(layer: int, i: int, j: int) -> int:
        return (layer * cols + i) * rows + j

    faces: list[list[int]] = []
    for i in range(cols - 1):
        for j in range(rows - 1):
            faces.append([at(0, i, j), at(0, i, j + 1), at(0, i + 1, j + 1), at(0, i + 1, j)])
            faces.append([at(1, i, j), at(1, i + 1, j), at(1, i + 1, j + 1), at(1, i, j + 1)])
    # The rim, around the panel's edge in the outer side's winding.
    rim = [*((i, 0) for i in range(cols - 1, 0, -1)), *((0, j) for j in range(rows - 1)),
           *((i, rows - 1) for i in range(cols - 1)),
           *((cols - 1, j) for j in range(rows - 1, 0, -1))]
    for a, b in zip(rim, rim[1:] + rim[:1]):
        faces.append([at(0, *b), at(0, *a), at(1, *a), at(1, *b)])
    if side < 0:
        faces = [f[::-1] for f in faces]
    return verts, faces


def _prism(shape: dict) -> Mesh:
    sections = shape["sections"]
    if len(sections) < 2:
        raise ValueError("a prism needs at least two sections")
    n = len(sections[0][1])
    if n < 3 or any(len(outline) != n for _, outline in sections):
        raise ValueError("a prism's sections need the same number of points, at least 3")
    zs = [z for z, _ in sections]
    if not (all(a > b for a, b in zip(zs, zs[1:])) or all(a < b for a, b in zip(zs, zs[1:]))):
        raise ValueError("a prism's sections must run one way along z")
    verts: list[Vec] = [(x, y, z) for z, outline in sections for x, y in outline]
    return _skin(verts, [list(range(k * n, (k + 1) * n)) for k in range(len(sections))])


_BUILDERS = {"box": _box, "frustum": _frustum, "loft": _loft, "foil": _foil,
             "revolve": _revolve, "fan": _fan, "shell": _shell, "prism": _prism}


def is_smooth(shape: dict, face: list[int]) -> bool:
    """Whether a face is shaded smoothly: the skin of a curved shape, not its flat end caps."""
    return shape["type"] in ("loft", "foil", "revolve", "shell") and len(face) <= 4


def signed_volume(verts: list[Vec], faces: list[list[int]]) -> float:
    """Positive when the faces wind outward (divergence theorem over a fan of each face)."""
    total = 0.0
    for f in faces:
        a = verts[f[0]]
        for i in range(1, len(f) - 1):
            total += _dot(a, _cross(verts[f[i]], verts[f[i + 1]]))
    return total / 6


def mesh(shape: dict) -> Mesh:
    try:
        build = _BUILDERS[shape["type"]]
    except KeyError:
        raise ValueError(f"unknown shape type {shape.get('type')!r}") from None
    verts, faces = build(shape)
    # Mirrored or inverted shapes come out inside-out: flip them back.
    if signed_volume(verts, faces) < 0:
        faces = [list(reversed(f)) for f in faces]
    return verts, faces


def bounds(shape: dict) -> tuple[Vec, Vec]:
    verts, _ = mesh(shape)
    lo = tuple(min(v[i] for v in verts) for i in range(3))
    hi = tuple(max(v[i] for v in verts) for i in range(3))
    return lo, hi  # type: ignore[return-value]
