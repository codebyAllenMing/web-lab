"""The room: what stands where, and every lamp.

Places are read off a reference picture: `on(u, v, y)` is the point of the plane at height y that shows at (u, v),
shares of the picture's width and height; `deep(u, v, d)` is the point d metres ahead, `far(u, v)` the point on the
window wall. Metres; x to the right, y up, z toward the window.
"""

from __future__ import annotations

import numpy as np

from room import cat
from room.camera import HALF, HEIGHT, HORIZON_FRAC, WIDTH, Camera
from room.shapes import Box, Disc, Ellipsoid, Scene, Sdf, capsule, ellipsoid, facing, slab, turned, union

W, H, D, T = 3.2, 3.4, 4.72, 0.18                           # the room: x X0..W, y 0..H, z 0..D
X0 = -0.24
CAM = Camera()
FRONT, DESK = 0.76, 0.72                                    # tops of the desk in the foreground and the one on the left
GLASS_Z = D + 0.09


def _ray(u, v) -> np.ndarray:
    return CAM.forward + CAM.right * (2 * u - 1) * HALF + CAM.up * (HORIZON_FRAC - v) * 2 * HALF * HEIGHT / WIDTH


def on(u, v, y) -> np.ndarray:
    d = _ray(u, v)
    return CAM.eye + d * (y - CAM.eye[1]) / d[1]


def deep(u, v, depth) -> np.ndarray:
    return CAM.eye + _ray(u, v) * depth


def far(u, v) -> np.ndarray:
    """On the window wall."""
    d = _ray(u, v)
    return CAM.eye + d * (D - CAM.eye[2]) / d[2]


WIN_X, WIN_Y = (far(0.445, 0.4)[0], far(0.865, 0.4)[0]), (far(0.6, 0.447)[1], far(0.6, 0.203)[1])
SILL = WIN_Y[0]
LAMP = deep(0.075, 0.388, 2.45)                             # the black desk lamp
BEDSIDE = deep(0.833, 0.470, 4.05)
CANDLE, CANDLE_2 = on(0.055, 0.822, FRONT) + [0, 0.105, 0], on(0.562, 0.632, 0.45) + [0, 0.085, 0]
LANTERN = deep(0.975, 0.655, 1.75)
NEON = np.array([W - 0.02, 1.60, 3.86])
MUG = on(0.790, 0.838, FRONT) + [0.034, 0.0, 0.004]             # clear of the sketchbook


# --- Shapes -------------------------------------------------------------------------------------------------------

def soft(material, center, half, r=0.05, axes=None, lumps=0.0) -> Sdf:
    half = np.asarray(half, float)

    def f(q):
        d = slab(q, (0, 0, 0), half - lumps, min(r, half.min() * 0.95))
        return d - lumps * np.sin(q[:, 0] * 17 + 2 * q[:, 2]) * np.sin(q[:, 2] * 19 + 1 + 3 * q[:, 1]) if lumps else d

    return Sdf(material, f, center, half + 0.004, axes, slow=0.8 if lumps else 0.9)


def span(material, lo, hi, r=0.05, lumps=0.0) -> Sdf:
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    return soft(material, (lo + hi) / 2, (hi - lo) / 2, r, None, lumps)


def pillow(material, at, size, normal, lean=0.0) -> Sdf:
    a, b, c = size, size * 0.78, 0.36 * size

    def f(q):
        e = np.clip(1 - np.abs(q[:, 0] / a) ** 2.8, 0, 1) * np.clip(1 - np.abs(q[:, 1] / b) ** 2.8, 0, 1)
        return (np.abs(q[:, 2]) - c * np.sqrt(e) - 0.004) * 0.7

    return Sdf(material, f, at, (a, b, c + 0.01), facing(normal, (lean, 1, 0)), slow=0.6)


def rod(material, a, b, r=0.008) -> Sdf:
    a, b = np.asarray(a, float), np.asarray(b, float)
    mid = (a + b) / 2
    return Sdf(material, lambda q: capsule(q, a - mid, b - mid, r), mid, np.abs(b - a) / 2 + r + 0.001)


def leafy(rng, at, reach, height, count, size, materials, down=0.0) -> list:
    """A bush: broad leaves on unseen stems, outward and up, or hanging."""
    out = []
    for _ in range(count):
        a, lean, far_ = rng.uniform(0, 2 * np.pi), rng.uniform(0.2, 1.0), rng.uniform(0.45, 1.0)
        way = np.array([np.cos(a) * lean, rng.uniform(0.35, 1.0) - down, np.sin(a) * lean])
        p = np.asarray(at) + np.array([way[0] * reach, way[1] * height * far_, way[2] * reach * 0.7]) * [far_, 1, far_]
        n = np.array([-way[0] * 0.4, 0.8, -0.7]) + rng.normal(0, 0.25, 3)
        out.append(Ellipsoid(materials[rng.integers(len(materials))], p, (size * 0.42, size, size * 0.07), facing(n, (way[0], way[1] * 0.4 + 0.1, way[2] + 0.01))))
    return out


def _palm(rng, at) -> list:
    """Long leaves on stems of their own, fanned out."""
    out = []
    for i, lean in enumerate(np.linspace(-1.15, 1.15, 17)):
        long = rng.uniform(0.30, 0.46) if i % 2 else rng.uniform(0.18, 0.30)
        way = np.array([np.sin(lean), np.cos(lean) * 1.05, rng.uniform(-0.35, 0.05)])
        tip = np.asarray(at) + way * long
        droop = np.array([np.sin(lean * 1.35), np.cos(lean * 1.35), -0.15])
        out += [rod("stem", at, tip, 0.005), Ellipsoid(("leaf", "leaf 2")[i % 3 == 0], tip + droop * 0.06, (0.036, 0.125, 0.008), facing((rng.uniform(-0.5, 0.5), 0.35, -1), droop))]
    return out


def _marshmallow(at, size, lean) -> Sdf:
    """A small soft cylinder, its edges melting, half sunk."""
    def f(q):
        side, end = np.hypot(q[:, 0], q[:, 2]) - size * 0.62, np.abs(q[:, 1]) - size * 0.50
        out = np.hypot(np.maximum(side, 0), np.maximum(end, 0)) + np.minimum(np.maximum(side, end), 0) - size * 0.36
        return out + size * 0.05 * np.sin(q[:, 0] * 420 + size * 900) * np.sin(q[:, 2] * 380)
    axes = facing(np.cross(lean, (0.3, 0.1, 1.0)), lean)
    return Sdf("marshmallow", f, at, (size * 1.05, size * 0.95, size * 1.05), axes, slow=0.7)


def _owl(at, toward, k=1.0) -> list:
    """A round toy owl of our own, asleep, with a ribbon on its head; own z looks `toward`. k = 1: 8 cm tall."""
    own = facing(toward)

    def part(material, center, half, f=None):
        center, half = np.asarray(center, float) * k, np.asarray(half, float) * k
        place = np.asarray(at) + center @ own
        return Ellipsoid(material, place, half, own) if f is None else Sdf(material, f, place, half, own)

    def body(q):
        q = q / np.float32(k)
        trunk = union(ellipsoid(q, (0, -0.004, 0), (0.0430, 0.0385, 0.0390)), ellipsoid(q, (0, 0.015, 0), (0.0385, 0.0290, 0.0350)), k=0.012)
        return union(trunk, *[ellipsoid(q, (0.0410 * i, -0.008, 0), (0.0080, 0.0200, 0.0175)) for i in (-1, 1)], k=0.003) * k
    return [part("owl", (0, 0.0425, 0), (0.051, 0.054, 0.041), body), part("beak", (0, 0.0505, 0.0375), (0.0046, 0.0056, 0.0052)),
            *[part("beak", (0.0135 * i, 0.003, 0.029), (0.0085, 0.0042, 0.0090)) for i in (-1, 1)],
            *[part("ribbon", (0.0185 + 0.0085 * i, 0.0800, 0.016), (0.0090, 0.0068, 0.0050)) for i in (-1, 1)], part("ribbon knot", (0.0185, 0.0800, 0.020), (0.0038, 0.0040, 0.0040))]


def bouquet(rng, at, reach, height, count, colors, size=0.022) -> list:
    out = []
    for _ in range(count):
        a, r = rng.uniform(0, 2 * np.pi), reach * np.sqrt(rng.uniform(0, 1))
        up = height * rng.uniform(0.55, 1.0)
        p = np.asarray(at) + [np.cos(a) * r, up, np.sin(a) * r * 0.7]
        out.append(Ellipsoid(colors[rng.integers(len(colors))] if up > height * 0.64 else "stem", p, (size, size * 1.25, size)))
    return out


def books(rng, x0, x1, y, z0, z1, tall=(0.17, 0.25)) -> list:
    out, x = [], x0
    while x < x1:
        w = rng.uniform(0.018, 0.036)
        out.append(Box(f"book {rng.integers(8)}", (x, y, z0 + rng.uniform(0, 0.03)), (x + w - 0.002, y + rng.uniform(*tall), z1)))
        x += w
    return out


BED_X, BED_Z = float(deep(0.385, 0.5, 3.60)[0]) - 0.015, 3.60      # the near left corner of the quilt


def build(pose: cat.State | None = None) -> Scene:
    """The room, with the cat in this pose if there is one."""
    rng = np.random.default_rng(4)
    (x0, x1), (y0, y1) = WIN_X, WIN_Y
    shell = [Box("floor", (X0 - T, -T, -T), (W + T, 0, D + T)), Box("ceiling", (X0 - T, H, -T), (W + T, H + T, D + T)),
             Box("wall", (X0 - T, 0, -T), (X0, H, D + T)), Box("wall", (W, 0, -T), (W + T, H, D + T)), Box("wall", (X0, 0, -T), (W, H, 0)),
             Box("wall", (X0, 0, D), (x0, H, D + T)), Box("wall", (x1, 0, D), (W, H, D + T)),
             Box("wall", (x0, 0, D), (x1, y0, D + T)), Box("wall", (x0, y1, D), (x1, H, D + T))]
    groups = [[s] for s in shell]
    a, b = D + 0.06, D + 0.12
    m1, m2 = far(0.522, 0.4)[0], far(0.725, 0.4)[0]
    groups.append([Box("trim", (x0, y0, a), (x0 + 0.06, y1, b)), Box("trim", (x1 - 0.06, y0, a), (x1, y1, b)), Box("trim", (x0, y0, a), (x1, y0 + 0.05, b)),
                   Box("trim", (x0, y1 - 0.06, a), (x1, y1, b)), Box("trim", (m1 - 0.035, y0, a), (m1 + 0.035, y1, b)),
                   Box("trim", (m2 - 0.035, y0, a), (m2 + 0.035, y1, b)), Box("trim", (x0 - 0.14, y0 - 0.05, D - 0.30), (x1 + 0.2, y0, a)),
                   Box("trim", (x0 - 0.07, y1, D - 0.02), (x1 + 0.07, y1 + 0.09, D))])

    def curtain(u_top, u_tie, tie_v):
        """Gathered to the side: wide at the rail, narrow where it is tied, hanging a little wider below."""
        tops, ties = [far(u, 0.19)[0] for u in u_top], [far(u, 0.19)[0] for u in u_tie]
        tie, top, low = far(0.6, tie_v)[1], y1 + 0.10, y0 - 0.02
        cx, cy = (min(tops + ties) + max(tops + ties)) / 2, (top + low) / 2

        def f(q):
            x, y = q[:, 0] + cx, q[:, 1] + cy
            k = np.where(y > tie, np.clip((y - tie) / (top - tie), 0, 1) ** 0.7, 0.35 * np.clip((tie - y) / 0.3, 0, 1))
            lo, hi = ties[0] + (tops[0] - ties[0]) * k, ties[1] + (tops[1] - ties[1]) * k
            s = (x - lo) / np.maximum(hi - lo, 0.03)
            wave = 0.022 * np.sin(s * 34)
            return np.maximum(np.abs(q[:, 2] - wave) - 0.006, np.maximum(lo - x, x - hi)) * 0.45
        return Sdf("curtain", f, (cx, cy, D - 0.14), ((max(tops + ties) - min(tops + ties)) / 2 + 0.01, (top - low) / 2, 0.035), slow=0.7)

    groups += [[curtain((0.385, 0.480), (0.392, 0.428), 0.385)], [curtain((0.760, 0.900), (0.868, 0.902), 0.375)], [rod("brass", (x0 - 0.4, y1 + 0.11, D - 0.14), (x1 + 0.25, y1 + 0.11, D - 0.14), 0.012)]]

    # On the window sill.
    def sill(u):
        return np.array([far(u, 0.44)[0], SILL, D - 0.13])
    vases = []
    for u, colors in ((0.432, ("flower", "flower 2")), (0.490, ("flower", "pillow")), (0.548, ("flower 2", "flower"))):
        p = sill(u)
        tall = 0.34 if u < 0.54 else 0.22
        vases += [Disc("pot 2" if u > 0.54 else "book 7", p + [0, 0.06, 0], (0.055, 0.06, 0.055)), *bouquet(rng, p + [0, 0.08, 0], 0.15 if u < 0.54 else 0.10, tall, 46, colors, 0.026)]
    groups.append(vases)
    globe = sill(0.688)
    groups.append([Ellipsoid("globe", globe + [0, 0.20, 0], (0.125, 0.125, 0.125)), Disc("brass", globe + [0, 0.012, 0], (0.06, 0.012, 0.06)), rod("brass", globe + [0, 0.02, 0], globe + [0, 0.08, 0], 0.009)])
    big = sill(0.797)
    groups.append([Disc("pot", big + [0, 0.09, 0], (0.095, 0.09, 0.095)), *_palm(rng, big + [0, 0.16, -0.04])])
    groups.append([Disc("pot 2", sill(0.885) + [0, 0.05, 0], (0.05, 0.05, 0.05)), *leafy(rng, sill(0.885) + [0, 0.10, 0], 0.12, 0.18, 14, 0.06, ("leaf", "leaf 2"))])

    # The bed under the window, the sign, the pillows, a lamp beside it.
    bx0, bx1, z0 = deep(0.385, 0.5, 3.60)[0], 2.95, 3.62
    groups += [[span("wood", (bx0 + 0.03, 0.06, z0 + 0.03), (bx1, 0.26, D - 0.04), 0.02), span("sheet", (bx0, 0.20, z0), (bx1, 0.47, D - 0.04), 0.07, 0.006)],
               [span("bedding", (BED_X, 0.115, BED_Z), (bx1 + 0.015, 0.49, D - 0.34), 0.055, 0.005)]]
    for u, v, size, name, depth in ((0.462, 0.481, 0.23, "case 1", 4.24), (0.580, 0.481, 0.23, "case 2", 4.24), (0.700, 0.481, 0.23, "case 1", 4.24), (0.800, 0.483, 0.20, "pillow", 4.24), (0.640, 0.492, 0.145, "pillow 2", 4.04)):
        groups.append([pillow(name, deep(u, v, depth), size, (rng.uniform(-0.3, 0.3), 0.45, -1), rng.uniform(-0.15, 0.15))])
    # Clothes folded on the bed: a pile of four, and a shirt by itself.
    folded = []
    for u, pile, turn in ((0.498, (("denim", 0.158, 0.050), ("cream", 0.150, 0.064), ("sage", 0.143, 0.050)), 4), (0.418, (("white", 0.100, 0.046),), -5)):
        at, y = deep(u, 0.5, 3.80), 0.492
        for i, (name, wide, thick) in enumerate(pile):
            half = np.array([wide, thick / 2, 0.115])
            def cloth(q, half=half, i=i):                           # plump in the middle, thin at the sides, one fold in front
                side = np.clip(np.abs(q[:, 0]) / half[0], 0, 1)
                tall = half[1] * (1 - 0.42 * side ** 4) + 0.003 * np.sin(q[:, 0] * 37 + i * 2) - 0.004
                flat = np.hypot(np.maximum(np.abs(q[:, 2]) - half[2] + half[1], 0), q[:, 1] * half[1] / np.maximum(tall, 0.004)) - half[1] * 0.96
                return np.maximum(flat, np.abs(q[:, 0]) - half[0] + 0.012 * (q[:, 1] / half[1]) ** 2)
            folded.append(Sdf(f"folded {name}", cloth, (at[0] + 0.005 * (-1) ** i, y + thick / 2, at[2]), half + 0.004, turned(turn + 3.5 * (-1) ** i), slow=0.6))
            y += thick * 0.86
    groups.append(folded)
    toys = []
    for u, v, r, name in ((0.752, 0.500, 0.075, "toy"), (0.785, 0.497, 0.085, "toy"), (0.722, 0.515, 0.060, "toy 2")):
        p = deep(u, v, 3.78)
        toys += [Ellipsoid(name, p - [0, r * 0.7, 0], (r * 1.1, r, r)), Ellipsoid(name, p + [0, r * 0.5, 0], (r * 0.85, r * 0.75, r * 0.75)),
                 *[Ellipsoid(name, p + [k * r * 0.55, r * 1.2, 0], (r * 0.28, r * 0.34, r * 0.2)) for k in (-1, 1)]]
    groups.append(toys)
    q0 = BEDSIDE
    groups.append([Sdf("lit shade", lambda q: np.maximum(np.hypot(q[:, 0], q[:, 2]) - 0.098 + 0.35 * q[:, 1], np.abs(q[:, 1]) - 0.085) * 0.8, q0, (0.135, 0.087, 0.135)),
                   rod("brass", q0 - [0, 0.09, 0], q0 - [0, 0.26, 0], 0.011), Box("wood", (q0[0] - 0.20, 0, q0[2] - 0.16), (q0[0] + 0.28, q0[1] - 0.26, q0[2] + 0.16))])

    # The sofa on the right, with a knitted blanket; the round table in front of it.
    sx = 2.06
    groups += [[span("sofa", (sx, 0.05, 1.72), (W - 0.02, 0.36, 3.30), 0.08, 0.006), span("sofa", (2.84, 0.2, 1.72), (W - 0.02, 0.80, 3.30), 0.11, 0.006)], [span("sofa", (sx + 0.03, 0.08, 3.06), (W - 0.02, 0.55, 3.34), 0.10, 0.006)]]
    for u, v, depth, size, name, n in ((0.790, 0.541, 2.95, 0.155, "knit", (-0.5, 0.35, -1)), (0.885, 0.522, 2.95, 0.20, "pillow 2", (-0.7, 0.35, -1)), (0.985, 0.525, 2.75, 0.22, "pillow", (-1, 0.4, -0.7))):
        groups.append([pillow(name, deep(u, v, depth), size, n, 0.2)])
    blanket = Sdf("knit", lambda q: union(*[ellipsoid(q, c, r) for c, r in (((0.08, 0.06, 0.10), (0.34, 0.15, 0.30)), ((-0.18, -0.06, -0.12), (0.22, 0.16, 0.26)), ((-0.30, -0.20, -0.20), (0.10, 0.22, 0.17)), ((0.22, 0.14, -0.10), (0.18, 0.18, 0.28)))], k=0.08)
                  + 0.008 * np.sin(q[:, 0] * 60 + 20 * q[:, 1]) + 0.012 * np.sin(q[:, 2] * 24 + 9 * q[:, 0]), (2.50, 0.50, 2.28), (0.44, 0.44, 0.44), slow=0.6)
    groups.append([blanket])
    t0 = on(0.610, 0.628, 0.45)
    groups.append([Disc("wood", t0 - [0, 0.012, 0], (0.215, 0.012, 0.215)), *[rod("wood", t0 + [0.10 * c, -0.02, 0.10 * s], [t0[0] + 0.19 * c, 0, t0[2] + 0.19 * s], 0.012) for c, s in ((-0.9, -0.4), (0.9, -0.4), (0, 1))]])
    p = on(0.645, 0.622, 0.45)
    groups.append([Box("book 1", p + [-0.085, 0, -0.06], p + [0.085, 0.028, 0.06], 14), Box("book 5", p + [-0.080, 0.028, -0.058], p + [0.080, 0.054, 0.058], 4), Box("book 6", p + [-0.074, 0.054, -0.055], p + [0.076, 0.078, 0.055], 20)])
    vase = p + [-0.03, 0.078, 0.0]
    groups.append([Sdf("glass", lambda q: np.maximum(np.hypot(q[:, 0], q[:, 2]) - 0.034 - 0.008 * np.cos(q[:, 1] * 45), np.abs(q[:, 1]) - 0.062) * 0.8, vase + [0, 0.062, 0], (0.046, 0.064, 0.046)), *[x for i in range(9) for tip in [vase + [0.085 * np.cos(i * 2.4) * (0.3 + i / 11), 0.165 + 0.030 * ((i * 5) % 4) / 3, 0.07 * np.sin(i * 2.4) * (0.3 + i / 11)]] for x in (rod("stem", vase + [0, 0.10, 0], tip, 0.004), Ellipsoid("tulip", tip + [0, 0.012, 0], (0.017, 0.025, 0.017)))],
                   *[Ellipsoid("leaf 2", vase + [k * 0.045, 0.150, -0.01], (0.010, 0.045, 0.004), facing((0, 0.2, -1), (k * 0.6, 1, 0))) for k in (-1, 1)]])
    groups.append([Disc("lit glass", CANDLE_2 - [0, 0.050, 0], (0.034, 0.035, 0.034))])

    # The desk on the left: its front edge runs from A to B.
    A, B = on(0.095, 0.537, DESK), on(0.385, 0.483, DESK)
    way = (B - A) / np.linalg.norm(B - A)
    own = np.array([way, [0, 1, 0], np.cross(way, [0, 1, 0])])
    back = own[2] if own[2][0] < 0 else -own[2]
    mid, long = (A + B) / 2 + back * 0.42, np.linalg.norm(B - A) / 2
    legs = [Sdf("wood", lambda q: slab(q, (0, 0, 0), (0.025, 0.34, 0.40), 0.004), mid + way * k * (long - 0.03) - [0, 0.38, 0], (0.026, 0.341, 0.401), own) for k in (-1, 1)]
    groups.append([Sdf("wood", lambda q: slab(q, (0, 0, 0), (long, 0.02, 0.42), 0.004), mid - [0, 0.02, 0], (long + 0.001, 0.021, 0.421), own), *legs])
    lap = on(0.160, 0.503, DESK)
    screen = facing((0.75, 0.15, -0.65))
    base = np.array([screen[0], [0, 1, 0], np.cross(screen[0], [0, 1, 0])])      # own z comes toward whoever sits there
    hinge = lap + [0, 0.012, 0] - base[2] * 0.112
    groups.append([Sdf("aluminium", lambda q: slab(q, (0, 0, 0), (0.160, 0.0055, 0.112), 0.005), lap + [0, 0.006, 0], (0.161, 0.0065, 0.113), base),
                   Sdf("aluminium", lambda q: slab(q, (0, 0, 0), (0.160, 0.106, 0.0035), 0.003), hinge + screen[1] * 0.106, (0.161, 0.107, 0.0045), screen),
                   Box("display", (-1, -1, -1), (1, 1, 1))])
    display = groups[-1][-1]                                              # the glass, a hair in front of the lid
    display.origin = (hinge + screen[1] * 0.107 + screen[2] * 0.0042).astype(np.float32)
    display.half, display.axes, display.straight = np.array([0.157, 0.102, 0.0006], np.float32), screen.astype(np.float32), False
    cup = on(0.026, 0.508, DESK)
    groups.append([Disc("chair", cup + [0, 0.055, 0], (0.040, 0.055, 0.040)), *[rod(f"book {i}", cup + [0, 0.1, 0], cup + [dx, 0.19, dz], 0.006) for i, (dx, dz) in enumerate(((0.02, 0.01), (-0.02, 0.02), (0.0, -0.02), (0.03, -0.01)))]])
    toy = on(0.076, 0.519, DESK)                                     # a toy next to the laptop
    groups.append(_owl(toy, (CAM.eye - toy) * [1, 0, 1] + [0.35, 0.02, 0], 1.95))
    axis = np.array([-0.35, 0.90, 0.25]) / np.linalg.norm([0.35, 0.90, 0.25])
    shade = Sdf("black", lambda q: np.maximum(np.abs(np.hypot(q[:, 0], q[:, 1]) - 0.088 + 0.55 * np.maximum(q[:, 2] + 0.02, 0)) - 0.004, np.abs(q[:, 2]) - 0.07) * 0.75, LAMP + axis * 0.045, (0.095, 0.095, 0.072), facing(axis, (1, 0, 0)), slow=0.8)
    joint = LAMP + [-0.28, 0.14, 0.0]
    groups.append([shade, Ellipsoid("bulb", LAMP, (0.042, 0.030, 0.042)), rod("black", LAMP + axis * 0.11, joint, 0.009), rod("black", joint, [joint[0] - 0.02, DESK, joint[2] + 0.1], 0.009)])
    # Chair: a moulded seat on splayed wooden legs, its back toward us and the bed, a cardigan over it.
    c0 = on(0.245, 0.618, 0.0)
    seat = c0 + [0, 0.43, 0]
    shell_ = Sdf("chair", lambda q: np.maximum(np.abs(ellipsoid(q, (-0.06, 0.22, 0), (0.28, 0.30, 0.25))) - 0.012, np.maximum(np.maximum(0.05 - q[:, 0], q[:, 1] - 0.42), -0.02 - q[:, 1])) * 0.7,
                 seat, (0.27, 0.43, 0.26), turned(-28), slow=0.7)
    groups.append([shell_, soft("chair", seat + [-0.02, 0.0, 0], (0.20, 0.025, 0.20), 0.024, turned(-18)), *[rod("wood", seat + [0.07 * c, -0.01, 0.07 * s], c0 + [0.21 * c, 0, 0.21 * s], 0.013) for c, s in ((1, 1), (1, -1), (-1, 1), (-1, -1))]])
    groups.append([Sdf("cardigan", lambda q: slab(q, (0, 0, 0), (0.035, 0.22, 0.10), 0.03) - 0.012 * np.sin(q[:, 2] * 60) * np.clip(0.4 - q[:, 1], 0, 1), seat + [0.25, 0.22, 0.07], (0.055, 0.24, 0.12), turned(-18), slow=0.7)])

    # Shelves at the end of the desk, with books, plants and a little lamp.
    sh0, sh1 = deep(0.238, 0.3, 4.15), deep(0.386, 0.3, 4.15)
    xa, xb, za, zb = max(sh0[0], X0 + 0.02), sh1[0], sh0[2] - 0.02, sh0[2] + 0.28
    levels = [deep(0.31, v, 4.15)[1] for v in (0.316, 0.364, 0.410, 0.452)]
    groups.append([Box("wood", (xa, y - 0.025, za), (xb, y, zb)) for y in levels] + [Box("wood", (x, 0, z), (x + 0.03, levels[0], z + 0.03)) for x in (xa, xb - 0.03) for z in (za, zb - 0.03)])
    groups.append(books(rng, xa + 0.22, xb - 0.10, levels[1], za + 0.03, zb - 0.02) + books(rng, xa + 0.03, xa + 0.24, levels[2], za + 0.03, zb - 0.02, (0.14, 0.2)) + [Box("book 1", (xa + 0.06, levels[0], za + 0.04), (xa + 0.24, levels[0] + 0.07, zb - 0.04))])
    for x, y, reach, tall, down in ((xb - 0.14, levels[0], 0.17, 0.30, 0.0), (xb - 0.28, levels[2], 0.11, 0.15, 0.0), (xb - 0.10, levels[3], 0.10, 0.16, 0.0)):
        groups.append([Disc("pot", (x, y + 0.045, za + 0.12), (0.055, 0.045, 0.055)), *leafy(rng, (x, y + 0.10, za + 0.11), reach, tall, 20, 0.075, ("leaf", "leaf 2"), down)])
    groups.append([Box("frame", (xa + 0.18, levels[3], za + 0.02), (xa + 0.40, levels[3] + 0.28, za + 0.04)), Box("pillow", (xa + 0.20, levels[3] + 0.02, za + 0.016), (xa + 0.38, levels[3] + 0.26, za + 0.024))])
    groups.append([Sdf("lit shade", lambda q: np.maximum(np.hypot(q[:, 0], q[:, 2]) - 0.050 + 0.45 * q[:, 1], np.abs(q[:, 1]) - 0.045) * 0.8, SHELF_LAMP, (0.075, 0.047, 0.075))])
    groups.append([Box("basket", (xb + 0.02, 0, D - 0.42), (xb + 0.50, 0.62, D - 0.05))])

    # Instant photos on the left wall.
    prints = []
    for row, y in enumerate(np.arange(1.52, 2.75, 0.195)):
        for col, z in enumerate(np.arange(2.15, 4.15, 0.175)):
            if rng.random() < 0.80 and not (y < 1.8 and z < 2.75):
                y_, z_ = y + rng.normal(0, 0.018), z + rng.normal(0, 0.016) + 0.05 * (row % 2)
                prints.append(Sdf(f"print {rng.integers(12)}", lambda q: slab(q, (0, 0, 0), (0.062, 0.074, 0.004), 0.001), (X0 + 0.006, y_, z_), (0.0625, 0.0745, 0.005), facing((1, 0, 0), (0, 1, rng.normal(0, 0.06)))))
    min(prints, key=lambda p: np.hypot(*(np.array(CAM.project(p.origin)) * (WIDTH, HEIGHT) - (15, 146)))).material = "own print"
    groups += [prints[i:i + 8] for i in range(0, len(prints), 8)]

    # Right wall: two shelves, the neon, books and plants below.
    right = []
    for y in (1.93, 2.45):
        right += [Box("wood", (W - 0.26, y - 0.03, 3.25), (W, y, 4.45))]
        right += [Box(f"book {rng.integers(8)}", (W - 0.22, y, z), (W - 0.02, y + rng.uniform(0.13, 0.2), z + 0.028)) for z in np.arange(3.35, 3.75 if y < 2 else 3.55, 0.032)]
    groups.append(right)
    groups += [leafy(rng, (W - 0.14, 2.00, 4.15), 0.14, 0.25, 16, 0.08, ("leaf", "leaf 2")), leafy(rng, (W - 0.14, 2.52, 4.0), 0.18, 0.28, 26, 0.09, ("leaf", "leaf 2"), 0.45)]
    th = np.linspace(0, 2 * np.pi, 23)
    curve = np.stack([th * 0, 13 * np.cos(th) - 5 * np.cos(2 * th) - 2 * np.cos(3 * th) - np.cos(4 * th), 16 * np.sin(th) ** 3], axis=1) * 0.0095
    heart = Sdf("neon", lambda q: union(*[capsule(q, i, j, 0.010) for i, j in zip(curve, curve[1:])]), NEON, (0.012, 0.175, 0.165))
    groups.append([heart])
    low = np.array([W - 0.30, 0.0, 3.50])
    groups.append([Box("wood", low, low + [0.30, 0.86, 0.75]), *[Box(f"book {rng.integers(8)}", (W - 0.26, 0.86, z), (W - 0.05, 0.86 + rng.uniform(0.16, 0.23), z + 0.03)) for z in np.arange(3.86, 4.2, 0.033)]])
    groups.append([Disc("pot", (W - 0.16, 0.92, 3.66), (0.065, 0.06, 0.065)), *leafy(rng, (W - 0.16, 1.0, 3.66), 0.17, 0.22, 24, 0.08, ("leaf", "leaf 2"))])
    groups.append([Disc("lit glass", LANTERN, (0.075, 0.085, 0.075)), Disc("brass", LANTERN + [0, 0.10, 0], (0.060, 0.018, 0.060)), Box("wood", (LANTERN[0] - 0.12, 0, LANTERN[2] - 0.12), (LANTERN[0] + 0.3, LANTERN[1] - 0.087, LANTERN[2] + 0.12))])

    if pose:
        groups.append([cat.shape(pose)])

    # On the floor to the left: a plant, and a tube for rolled drawings.
    tube = on(0.098, 0.695, 0.0)
    groups.append([Disc("tube", tube + [0, 0.19, 0], (0.070, 0.19, 0.070)), *[rod("pages", tube + [dx, 0.1, dz], tube + [dx * 1.6, 0.50, dz * 1.6], 0.018) for dx, dz in ((0.02, 0.01), (-0.025, 0.015), (0.0, -0.03))]])
    low_plant = on(0.02, 0.66, 0.0)
    groups.append([Disc("pot 2", low_plant + [0, 0.11, 0], (0.11, 0.11, 0.11)), *leafy(rng, low_plant + [0, 0.24, 0], 0.26, 0.36, 26, 0.13, ("leaf", "leaf", "leaf 2"))])

    # The desk in front of us.
    groups.append([span("dark wood", (0.2, FRONT - 0.05, 0.18), (W - 0.1, FRONT, on(0.5, 0.742, FRONT)[2]), 0.008)])
    L, R, N = on(0.155, 0.772, FRONT), on(0.665, 0.748, FRONT), on(0.262, 0.985, FRONT)
    right_, half = (R - L) / np.linalg.norm(R - L), np.linalg.norm(R - L) / 2
    up_ = np.array([-right_[2], 0, right_[0]])
    deep_ = abs((L - N) @ up_) / 2
    center, own = (L + R) / 2 - up_ * deep_, np.array([right_, [0, 1, 0], up_])
    groups.append([Sdf("cover", lambda q: slab(q, (0, 0, 0), (half + 0.008, 0.004, deep_ + 0.006), 0.002), center + [0, 0.004, 0], (half + 0.01, 0.005, deep_ + 0.008), own),
                   Sdf("pages", lambda q: np.maximum(np.maximum(q[:, 1] - (0.002 + 0.015 * np.sqrt(np.clip(np.abs(q[:, 0]) / half * 4, 0, 1)) - 0.008 * (np.abs(q[:, 0]) / half) ** 3), -0.014 - q[:, 1]),
                                                     np.maximum(np.abs(q[:, 0]) - half, np.abs(q[:, 2]) - deep_)) * 0.7, center + [0, 0.022, 0], (half, 0.018, deep_), own, slow=0.8)])
    pa, pb = on(0.395, 0.805, FRONT + 0.05), on(0.440, 0.975, FRONT + 0.045)
    groups.append([rod("pen", pa, pb, 0.0045)])
    m0 = MUG
    tall, r = 0.128, 0.064
    to_us = facing((CAM.eye - m0) * [1, 0, 1])
    to_us = np.array([CAM.right, [0, 1, 0], -CAM.forward])
    groups.append([Sdf("mug", lambda q: np.minimum(np.maximum(np.maximum(np.hypot(q[:, 0], q[:, 2]) - r - 0.05 * np.minimum(q[:, 1] + 0.03, 0), 0.006 - r + np.where(q[:, 1] > -0.05, r * 2 - 0.012 - np.hypot(q[:, 0], q[:, 2]) - 0.0, 1) - 0.0 * q[:, 1]) * 1.0, np.abs(q[:, 1]) - tall / 2),
                                                   np.maximum(np.hypot(np.hypot(q[:, 0] - r, (q[:, 1] + 0.002) * 0.85) - 0.036, q[:, 2]) - 0.009, r - 0.002 - q[:, 0])), m0 + [0, tall / 2, 0], (r + 0.05, tall / 2 + 0.001, r + 0.002), to_us, slow=0.8),
                   Disc("cocoa", m0 + [0, tall - 0.018, 0], (r - 0.005, 0.004, r - 0.005)),
                   *[_marshmallow(m0 + [x, tall - 0.0165 + up, z], size, lean) for x, z, up, size, lean in
                     ((-0.021, 0.012, 0.0015, 0.0125, (0.35, 1, 0.2)), (0.004, 0.021, -0.001, 0.0105, (-0.9, 0.7, 0.3)), (-0.003, -0.005, -0.003, 0.0095, (0.2, 1, -0.6)))]])
    c1 = CANDLE - [0, 0.105, 0]
    groups.append([Disc("lit glass", c1 + [0, 0.036, 0], (0.046, 0.036, 0.046)), Disc("lit wax", c1 + [0, 0.074, 0], (0.041, 0.002, 0.041)), rod("pen", c1 + [0, 0.074, 0], c1 + [0, 0.09, 0], 0.002)])
    k0 = on(0.137, 0.920, FRONT)
    groups.append([Sdf("pages", lambda q: slab(q, (0, 0, 0), (0.066, 0.019, 0.088), 0.002), k0 + [0.0, 0.021, 0], (0.067, 0.020, 0.089), turned(24)),
                   Sdf("book cover", lambda q: slab(q, (0, 0, 0), (0.069, 0.003, 0.091), 0.001), k0 + [0, 0.043, 0], (0.069, 0.0035, 0.091), turned(24))])
    for s in groups[-1][:1]:
        s.material = "shade"
    l0 = on(0.302, 0.905, FRONT + 0.043)
    groups.append([Sdf("letter", lambda q: slab(q, (0, 0, 0), (0.056, 0.0012, 0.076), 0.0005), l0, (0.056, 0.0016, 0.076), turned(9))])
    e0 = on(0.905, 0.958, FRONT)
    groups.append([Sdf("envelope", lambda q: slab(q, (0, 0, 0), (0.066, 0.002, 0.045), 0.001), e0 + [0, 0.002, 0], (0.066, 0.0025, 0.045), turned(16))])
    f0 = on(0.800, 0.940, FRONT + 0.004)
    groups.append([Sdf("sunset", lambda q: slab(q, (0, 0, 0), (0.046, 0.002, 0.056), 0.001), f0 + [0, 0.003, 0], (0.046, 0.003, 0.056), turned(-14))])
    p = on(0.985, 0.800, FRONT) + [0.035, 0.0, 0.03]
    groups.append([Disc("pot 2", p + [0.01, 0.04, 0], (0.042, 0.04, 0.042)), *leafy(rng, p + [0.01, 0.09, 0], 0.085, 0.10, 26, 0.034, ("leaf", "leaf 2"))])
    return Scene(groups)


SHELF_LAMP = deep(0.368, 0.376, 4.10)
_x0, _x1 = WIN_X
BULBS = [np.array([x, WIN_Y[1] - 0.05 - 0.13 * abs(np.sin((x - _x0) * 3.1)), D - 0.20]) for x in np.arange(_x0, _x1, 0.10)]
BULBS += [np.array([X0 + 0.04, 2.72 - 0.16 * abs(np.sin(z * 2.6)) - 0.12 * (z - 2), z]) for z in np.arange(2.2, 4.6, 0.12)]
BULBS += [np.array([X0 + 0.04, 1.95 - 0.12 * abs(np.sin(z * 3.1 + 1)), z]) for z in np.arange(2.3, 4.2, 0.15)]
BULBS += [deep(0.39 + 0.012 * np.sin(v * 130), v, 4.1) for v in np.arange(0.24, 0.46, 0.012)]
BULBS += [np.array([W - 0.27, y - 0.05 - 0.05 * abs(np.sin(z * 5)), z]) for y in (1.93, 2.45) for z in np.arange(3.3, 4.45, 0.10)]
BULBS += [np.array([x, SILL + 0.03, D - 0.27]) for x in np.arange(_x0 + 0.1, _x1, 0.16)]