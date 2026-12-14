"""Turn the placeholder layout's shape records into polygon meshes.

Standard library only: Blender's bundled Python imports this module to build
the model (``assets/3d-models/build_placeholder.py``), and the tests use it to
check the geometry without Blender.

Shapes are dictionaries, as written to ``layout.json``. Coordinates are in the
ADR 0005 frame (metres; +Y up, +Z toward the nose, +X to the left):

- ``box``: ``center`` and ``size`` (x, y, z), axis-aligned.
- ``frustum``: a cylinder or cone from ``start`` to ``end`` with
  ``startRadius``, ``endRadius`` and ``segments`` around it.
- ``slab``: a flat panel (wing, tailplane, fin, control surface) from four
  ``corners`` (root leading edge, root trailing edge, tip trailing edge, tip
  leading edge), thickened along the ``normal`` axis (``x`` or ``y``) by
  ``thickness`` (root, tip).
- ``loft``: a smooth skin through cross-sections along z (fuselage, fairings).
  Each of ``sections`` is ``[z, y, halfWidth, up, down]``: an oval whose widest
  point is at height ``y``, reaching ``up`` above it and ``down`` below it. A
  first or last section with no width closes to a point. ``exponent`` 2 gives
  ellipses; larger values give squarer sections. ``segments`` around it.

``mesh(shape)`` returns ``(vertices, faces)``. Faces are vertex-index lists
wound so their normals point outward.
"""

from __future__ import annotations

import math

Vec = tuple[float, float, float]
Mesh = tuple[list[Vec], list[list[int]]]

_AXES = {"x": (1.0, 0.0, 0.0), "y": (0.0, 1.0, 0.0), "z": (0.0, 0.0, 1.0)}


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


def _slab(shape: dict) -> Mesh:
    corners = [tuple(c) for c in shape["corners"]]
    if len(corners) != 4:
        raise ValueError("a slab needs four corners")
    normal = _AXES[shape["normal"]]
    t_root, t_tip = shape["thickness"]
    half = [t_root / 2, t_root / 2, t_tip / 2, t_tip / 2]
    lower = [_sub(c, _scale(normal, h)) for c, h in zip(corners, half)]
    upper = [_add(c, _scale(normal, h)) for c, h in zip(corners, half)]
    verts = lower + upper
    faces = [
        [3, 2, 1, 0], [4, 5, 6, 7],
        [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
    ]
    return verts, faces


def _loft(shape: dict) -> Mesh:
    sections, n = shape["sections"], int(shape["segments"])
    power = 2 / shape.get("exponent", 2)
    if len(sections) < 2:
        raise ValueError("a loft needs at least two sections")
    if any(s[2] <= 0 for s in sections[1:-1]):
        raise ValueError("only the ends of a loft can have no width")

    def oval(t: float) -> float:
        return math.copysign(abs(t) ** power, t)

    verts: list[Vec] = []
    rings: list[list[int]] = []  # one vertex for an end that closes to a point
    for z, y, half_width, up, down in sections:
        first = len(verts)
        if half_width <= 0:
            verts.append((0.0, y, z))
        else:
            for i in range(n):
                a = 2 * math.pi * i / n
                # Rounded so that the sides at the widest point do not depend on sin(pi).
                c, s = round(math.cos(a), 12), round(math.sin(a), 12)
                verts.append((half_width * oval(c), y + (up if s > 0 else down) * oval(s), z))
        rings.append(list(range(first, len(verts))))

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


_BUILDERS = {"box": _box, "frustum": _frustum, "slab": _slab, "loft": _loft}


def is_smooth(shape: dict, face: list[int]) -> bool:
    """Whether a face is shaded smoothly: the skin of a loft, but not its flat end caps."""
    return shape["type"] == "loft" and len(face) <= 4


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
