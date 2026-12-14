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


def _loft(shape: dict) -> Mesh:
    sections, n = shape["sections"], int(shape["segments"])
    power = 2 / shape.get("exponent", 2)
    if len(sections) < 2:
        raise ValueError("a loft needs at least two sections")
    if any(s[2] <= 0 for s in sections[1:-1]):
        raise ValueError("only the ends of a loft can have no width")

    def oval(t: float) -> float:
        return math.copysign(abs(t) ** power, t)

    x0 = shape.get("x", 0.0)
    verts: list[Vec] = []
    rings: list[list[int]] = []  # one vertex for an end that closes to a point
    for z, y, half_width, up, down in sections:
        first = len(verts)
        if half_width <= 0:
            verts.append((x0, y, z))
        else:
            for i in range(n):
                a = 2 * math.pi * i / n
                # Rounded so that the sides at the widest point do not depend on sin(pi).
                c, s = round(math.cos(a), 12), round(math.sin(a), 12)
                verts.append((x0 + half_width * oval(c), y + (up if s > 0 else down) * oval(s), z))
        rings.append(list(range(first, len(verts))))
    return _skin(verts, rings)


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


_BUILDERS = {"box": _box, "frustum": _frustum, "loft": _loft, "foil": _foil,
             "revolve": _revolve, "fan": _fan, "shell": _shell}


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
