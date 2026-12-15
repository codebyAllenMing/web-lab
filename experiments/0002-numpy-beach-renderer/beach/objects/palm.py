"""The coconut palm on the right, leaning left as it rises, its fronds moving in the breeze. Phase 3.

Laid out from reference/afternoon.png: the tables below hold positions measured on it (per cent of
the image width, per cent of the height from the top) and a chosen depth; `x_at` / `y_at`
(beach/camera.py) turn them into metres.

Depth. A single image does not fix it, so it is chosen to make the sizes believable: the foot at
z = 8.0 m and the crown at z = 9.0 m (the trunk leans a little out to sea as well as to the left).
The trunk's measured width, 4.8 % of the frame at the foot, 4.2 % a little higher and 2.4 % under
the crown, is then 0.42 m, 0.37 m and 0.20 m across (less than the width along a row, because the
trunk leans): a coconut palm's, with its swollen foot. The trunk is 2.7 m long and the long frond
3.3 m: a young palm, which is what the picture shows. The foot, seen at 67.6 % of the height, is
then at y = -0.13 m, about the level the shrubs' feet give for the sand at z = 5. The trunk is
carried on down to y = -1.6 m, so no gap can open whatever level the sand is given in phase 4.

Parts: static_shapes() = the trunk (15 cylinders, bottom to top) and the crown knot;
moving_shapes() = two masked cards per frond segment, frond by frond in the order of FRONDS.
The dapple on the deck is not this palm's shadow (at 15:00 that falls 2 to 4 m out on the sand) but
the core's (lighting.dapple). An unseen canopy of real fronds above the frame was tried for it and
removed: see NOTES, phase 3.
The blue-green of the fronds by moonlight is the core's night grade (lighting.shade), not done here.

A frond (the method settled in NOTES.md): an arched rib cut into segments; on each segment two
cards tilted down either side of the rib like a roof, so the leaflets hang. The mask draws the
leaflets (slanting toward the tip, wide at the rib and never thinner than about a pixel and a half)
and the rib. Wind changes only where the rib's nodes are: every node is pushed the same way at the
same moment, in proportion to its distance from the base (the whole frond swings from its base) and
more again toward the tip (the tip bends more), and the roof is twisted about the rib, more toward
the tip. There is no wave running along the rib. Shadows ask the same cards and masks.
"""

from __future__ import annotations

import numpy as np

from beach import config
from beach.camera import x_at, y_at
from beach.noise import value_noise
from beach.shapes import Card, Cylinder, Sphere
from beach.types import BaseObject, Material, State

UP = np.array([0.0, 1.0, 0.0])
RIGHT = np.array([1.0, 0.0, 0.0])

# --- Measured on reference/afternoon.png -----------------------------------------------------------
FOOT_Z, CROWN_Z = 8.0, 9.0
FOOT_Y, CROWN_Y = 67.6, 21.0      # per cent of the height: where the depth is FOOT_Z and CROWN_Z
# The trunk: (y, left edge, right edge), bottom to top. Rows 30 to 54 are measured edges (brown
# against the sea); the right edge at 60 and 67.6 is behind the post and continues the taper; the
# row at 24 is where the trunk enters the crown knot.
TRUNK = [
    (67.6, 90.4, 95.2),
    (60.0, 89.7, 94.2),
    (54.0, 88.6, 92.8),
    (48.0, 87.3, 90.8),
    (42.0, 85.7, 88.9),
    (36.0, 84.0, 86.7),
    (30.0, 82.2, 84.6),
    (24.0, 80.4, 82.6),
]
TRUNK_BELOW = -1.6                # the trunk goes on down to this height, under any sand level
TRUNK_SUB = 2                     # cylinders per measured interval
KNOT = (81.2, 22.6, 0.20)         # the fibrous knot where the fronds start: x, y, radius in metres

# Colours: the reference's colour (linear) divided by the light that surface gets at 15:00.
BARK = np.array([0.42, 0.215, 0.115])      # (112, 80, 63) on the shaded middle of the trunk
KNOT_BROWN = np.array([0.33, 0.105, 0.03])
# Leaflets, between two colours. SUN_LEAF is a leaflet with the sun through it: the reference's
# brightest quarter, (224, 197, 84) on the long frond and up to (245, 231, 156) on the right-hand
# fronds, under a light of about 1.05; it is kept under 1.0. DEEP_LEAF is a leaflet in the crown's
# shade: the reference's darkest quarter, (83, 81, 23), is 0.09 linear, and such a leaflet still gets
# 0.45 to 1.0 of light here (no ambient occlusion in the core), so the albedo has to be this dark.
# Each frond side has a `shade` (see FRONDS): where its leaflets sit between the two, 0 deep .. 1
# sunlit, read off the reference window by window. Leaflets differ from one another by LEAF_SPREAD
# (less on the shaded sides, which are even in the reference).
SUN_LEAF = np.array([0.93, 0.80, 0.16])
DEEP_LEAF = np.array([0.085, 0.115, 0.022])
LEAF_SPREAD = 0.50
RIB = np.array([0.95, 0.82, 0.16])         # stalks and ribs: pale yellow, the brightest thing in the crown
TRANSLUCENCY = 0.55               # the sun is behind the crown at 15:00: single leaves glow
RING = 0.11                       # metres between the rings of the bark
SPACING = 0.12                    # metres between leaflets along the rib: 3.6 pixels at z = 9
SLANT = 0.55                      # leaflets point toward the tip: metres along the rib per metre out
OVERLAP = 0.06                    # each card runs this share of a segment past its ends (no wedge gaps)


def _pt(xp: float, yp: float, z: float) -> np.ndarray:
    return np.array([x_at(xp, z), y_at(yp, z), z])


def _unit(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v)


# Fronds: where the rib is on the reference. (x, y) of the base, then (x, y, depth beyond the crown)
# of a point half-way along and of the tip; segments; leaflet length in metres; the roof's tilt
# below the rib on the side toward the camera and on the far side, in degrees; the shade of those
# two sides (see SUN_LEAF) and the share of it lost by the tip (the left-hand fronds go dull toward
# their tips); whole cycles per loop of its own two motions; its phase (fraction of a cycle).
#   name   base          half-way            tip                 seg  leaf  tilt      shade              cycles    phase
FRONDS = [
    ("up_l", (80.3, 20.5), (76.0, 9.0, 0.3), (72.0, 2.0, 0.5), 4, 0.45, (50, 50), (0.80, 0.55, 0), (7, 17), 0.10),
    ("up_m", (80.8, 20.3), (80.5, 8.0, 0.5), (79.5, -2.0, 0.9), 4, 0.45, (50, 50), (0.80, 0.55, 0), (9, 19), 0.55),
    ("up_r", (81.2, 20.4), (84.5, 9.0, 0.2), (86.5, 1.0, 0.3), 4, 0.45, (50, 50), (0.80, 0.62, 0), (5, 13), 0.80),
    ("back_l", (80.3, 20.4), (71.0, 10.0, 0.6), (62.0, 6.0, 0.9), 5, 0.45, (35, 60), (0.45, 0.35, 0.2), (7, 19), 0.35),
    ("thatch", (80.4, 20.4), (67.5, 10.8, 0.5), (53.5, 14.5, 0.6), 7, 0.50, (30, 60), (0.40, 0.36, 0.2), (5, 17), 0.65),
    ("over_r", (81.4, 20.6), (89.5, 10.8, -0.2), (97.8, 13.0, -0.4), 6, 0.50, (20, 60), (0.86, 0.72, 0), (9, 13), 0.25),
    ("post_r", (81.6, 21.2), (91.5, 20.5, -0.3), (98.8, 36.0, -0.6), 7, 0.55, (20, 65), (0.74, 0.62, 0), (7, 13), 0.90),
    ("long_l", (80.6, 20.8), (66.5, 15.9, -0.2), (52.7, 31.5, -0.5), 8, 0.6, (15, 70), (0.74, 0.38, 0.6), (5, 19), 0.0),
    ("low_l", (80.2, 21.2), (70, 25.5, -0.7), (64.3, 39.0, -1.3), 7, 0.75, (25, 30), (0.28, 0.22, 0.2), (9, 17), 0.45),
    ("down", (80.6, 21.8), (79.6, 29.0, -0.5), (77.6, 35.0, -0.7), 5, 0.42, (20, 20), (0.85, 0.70, 0), (7, 13), 0.70),
    # Added for a crown as full as the reference's (about fifteen fronds), measured on a crop of it.
    ("mid_l", (80.3, 20.8), (72.0, 14.5, 0.3), (61.5, 12.5, 0.4), 5, 0.45, (25, 60), (0.55, 0.32, 0.3), (9, 13), 0.15),
    ("up_r2", (81.3, 20.6), (85.5, 13.5, 0.1), (91.5, 8.5, 0.1), 4, 0.45, (25, 55), (0.82, 0.66, 0), (7, 17), 0.50),
    ("right", (81.8, 21.6), (84.2, 24.0, 0.3), (85.2, 29.5, 0.4), 3, 0.38, (30, 30), (0.80, 0.55, 0), (5, 13), 0.30),
    ("up_m2", (81.0, 20.3), (82.4, 11.0, 0.4), (83.0, 3.0, 0.7), 3, 0.40, (50, 50), (0.85, 0.65, 0), (9, 19), 0.85),
    ("spear", (80.6, 20.6), (79.9, 14.5, 0.1), (79.2, 8.5, 0.2), 2, 0.10, (60, 60), (0.90, 0.90, 0), (5, 17), 0.60),
]

SWING = 0.032        # radians: sideways swing of the whole frond at full drive
LIFT = 0.018         # radians: up and down
TIP_BEND = 1.0       # the tip is pushed this much more again than a rigid swing would
TWIST_DEG = 6.0      # twist of the roof about the rib at the tip
GUST_WINDOW = np.linspace(-0.4, 0.4, 7) / config.LOOP_SECONDS   # in loop positions: 0.8 s


def _profile(s: np.ndarray) -> np.ndarray:
    """Leaflet length along the frond, 0..1: none on the stalk, longest a third of the way, short at the tip."""
    body = 0.3 + 0.7 * np.sin(np.pi * np.clip(s, 0.0, 1.0) ** 0.7) ** 0.8
    return np.where(s < 0.07, 0.0, body)


class _Frond:
    """One frond at rest: rib nodes at equal steps of arc length, and its own frame."""

    def __init__(self, index: int, name: str, p0, p1, p2, n: int, leaf: float, tilt, shade, cycles, offset: float,
                 coarse: float = 1.0, sway: float = 1.0):
        """p0, p1, p2: the rib's base, a point half-way along and its tip, in metres. coarse: leaflet
        spacing, least leaflet width and rib thickness, as a multiple of the palm's own."""
        self.index, self.name, self.n, self.leaf, self.coarse, self.sway = index, name, n, leaf, coarse, sway
        self.spacing = SPACING * coarse
        self.gaps = 0.0 if coarse == 1.0 else 0.3       # share of leaflets missing: a coarse frond is ragged
        self.tilt, self.shade, self.cycles, self.offset = np.radians(tilt), shade, cycles, offset
        ctrl = 2.0 * p1 - 0.5 * (p0 + p2)          # quadratic Bezier through the half-way point
        u = np.linspace(0.0, 1.0, 97)[:, None]
        curve = (1 - u) ** 2 * p0 + 2 * u * (1 - u) * ctrl + u ** 2 * p2
        arc = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(curve, axis=0), axis=1))])
        self.length = float(arc[-1])
        at = np.linspace(0.0, self.length, self.n + 1)
        self.rest = np.stack([np.interp(at, arc, curve[:, k]) for k in range(3)], axis=1)
        self.s = at / self.length                                   # 0 at the base .. 1 at the tip
        self.reach = np.linalg.norm(self.rest - self.rest[0], axis=1)

        # The frond's own plane: `side` is across it, turned toward the camera; `under` is set per
        # segment in shapes(). The arch's inside is its underside.
        normal = np.cross(p2 - p0, p1 - p0)
        if np.linalg.norm(normal) < 1e-3:
            normal = np.cross(p2 - p0, UP)
        self.side = _unit(normal) * (1.0 if normal[2] < 0 else -1.0)
        inside = 0.5 * (p0 + p2) - p1
        self.inside = inside if np.linalg.norm(inside) > 0.05 else -UP

        flat = np.array([p2[0] - p0[0], 0.0, p2[2] - p0[2]])
        self.across = _unit(np.cross(UP, flat))                     # level, at right angles to the frond

    def nodes(self, s: State) -> tuple[np.ndarray, float]:
        """Rib nodes this frame and the twist of the roof at the tip, in radians."""
        # The shared gusts, averaged over 0.8 s: a frond is heavy and does not follow the quickest
        # gust (1.4 s), which only made its leaflet tips flicker. Still periodic, so the loop closes.
        x, y, z = self.rest[0]
        strength, direction = s.wind(x, y, z, s.t + GUST_WINDOW)
        drive = (float(np.mean(strength)) - 0.6) / 0.45             # about -1 .. 1
        own_a = np.sin(s.phase(self.cycles[0], self.offset))
        own_b = np.sin(s.phase(self.cycles[1], self.offset * 1.7))
        push = float(direction @ self.across)
        push = np.sign(push) * max(abs(push), 0.3)                  # every frond gives a little sideways
        swing = self.sway * SWING * (0.6 * drive * push + 0.4 * own_a)
        lift = self.sway * LIFT * (-0.5 * drive + 0.5 * own_b)
        amount = (self.reach * (1.0 + TIP_BEND * self.s))[:, None]
        nodes = self.rest + amount * (swing * self.across + lift * UP)
        return nodes, self.sway * np.radians(TWIST_DEG) * (0.6 * drive + 0.4 * own_a)

    def shapes(self, s: State) -> list:
        nodes, twist = self.nodes(s)
        out = []
        for i in range(self.n):
            a = nodes[i + 1] - nodes[i]
            along = _unit(a)
            under = np.cross(along, self.side)
            if under @ self.inside < 0:
                under = -under
            angle = twist * (i + 0.5) / self.n
            side = np.cos(angle) * self.side + np.sin(angle) * under
            under = _unit(np.cross(along, side)) * np.sign(np.cross(along, side) @ under)
            for k, sign in enumerate((1.0, -1.0)):                  # toward the camera, then the far side
                tilt = self.tilt[k]
                b = self.leaf * (np.cos(tilt) * sign * side + np.sin(tilt) * under)
                out.append(Card(nodes[i] - OVERLAP * a, (1.0 + 2.0 * OVERLAP) * a, b,
                                self._mask(i, k), self._material(i, k)))
        return out

    # --- What is on a card --------------------------------------------------------------------
    def _leaflets(self, i: int, k: int, u: np.ndarray, v: np.ndarray):
        """-> (s along the frond, distance from the rib in metres, leaflet number, where across it 0..1,
        that leaflet's length in metres)."""
        s = (i + u * (1.0 + 2.0 * OVERLAP) - OVERLAP) / self.n
        out = v * self.leaf
        q = (s * self.length - SLANT * out) / self.spacing + 0.5 * k
        number = np.floor(q)
        seed = 2 * self.index + k
        root = (number + 0.5 - 0.5 * k) * self.spacing / self.length
        length = self.leaf * _profile(root) * (0.72 + 0.28 * value_noise(number, number * 0.0 + 3.0, seed))
        if self.gaps:
            length = np.where(value_noise(number, number * 0.0 + 11.0, seed) < self.gaps, 0.0, length)
        return s, out, number, q - number, length

    def _rib_half(self, s: np.ndarray) -> np.ndarray:
        # The stalk: 3.5 px across at the knot, 1 px at the tip.
        return (0.058 - 0.042 * np.clip(s, 0.0, 1.0) ** 0.6) * self.coarse

    def _mask(self, i: int, k: int):
        def mask(u, v):
            s, out, _, across, length = self._leaflets(i, k, u, v)
            along = out / np.maximum(length, 1e-6)
            # Solid by the rib, narrowing to 45 % of the spacing at the tip: about 1.6 pixels.
            width = 1.0 - 0.55 * np.clip((along - 0.2) / 0.8, 0.0, 1.0)
            leaflet = (along < 1.0) & (np.abs(across - 0.5) < 0.5 * width)
            return (s >= 0.0) & (s <= 1.0) & (leaflet | (out < self._rib_half(s)))
        return mask

    def _material(self, i: int, k: int) -> Material:
        seed = 2 * self.index + k
        shade = self.shade[k]
        fade = self.shade[2]
        spread = LEAF_SPREAD * (0.35 + 0.65 * shade)      # the shaded sides are also the even ones
        rib = RIB * (0.75 + 0.25 * shade)

        def albedo(P, uv):
            s, out, number, _, length = self._leaflets(i, k, uv[:, 0], uv[:, 1])
            # value_noise at whole numbers is the table's own value: one even random number per leaflet.
            own = 2.0 * value_noise(number, number * 0.0 + 7.0, seed) - 1.0
            tip = np.clip(out / np.maximum(length, 1e-6), 0.0, 1.0)
            here = shade * (1.0 - fade * np.clip(s, 0.0, 1.0))
            sunlit = np.clip(here + spread * own + 0.08 * (tip - 0.5), 0.0, 1.0)[:, None]
            leaf = DEEP_LEAF + (SUN_LEAF - DEEP_LEAF) * sunlit
            return np.where((out < self._rib_half(s))[:, None], rib, leaf)

        return Material(albedo, translucency=TRANSLUCENCY)


def _trunk_nodes() -> tuple[np.ndarray, np.ndarray]:
    """Centre line and radius of the trunk, bottom (under the sand) to top."""
    centre, half = [], []
    for yp, left, right in TRUNK:
        z = FOOT_Z + (CROWN_Z - FOOT_Z) * (FOOT_Y - yp) / (FOOT_Y - CROWN_Y)
        centre.append(_pt(0.5 * (left + right), yp, z))
        half.append(0.5 * (x_at(right, z) - x_at(left, z)))
    centre, half = np.array(centre), np.array(half)
    # The edges were measured along rows, so across a leaning trunk: the radius is that half-width
    # times the cosine of the lean.
    tangent = np.gradient(centre, axis=0)
    lean = np.abs(tangent[:, 1]) / np.linalg.norm(tangent[:, :2], axis=1)
    radius = half * lean * 0.95      # the render's edges fall on whole pixels: half a pixel wider each side
    # Finer steps, so the taper has no visible stairs.
    fine = np.linspace(0, len(centre) - 1, (len(centre) - 1) * TRUNK_SUB + 1)
    rows = np.arange(len(centre))
    centre = np.stack([np.interp(fine, rows, centre[:, k]) for k in range(3)], axis=1)
    radius = np.interp(fine, rows, radius)
    # Below the foot: straight on down, the same lean, the bole a little thicker.
    down = _unit(centre[0] - centre[1])
    below = centre[0] + down * (centre[0][1] - TRUNK_BELOW) / -down[1]
    return np.vstack([below, centre]), np.concatenate([[radius[0] * 1.1], radius])


def _bark(a: np.ndarray, axis: np.ndarray, start: float):
    """Ringed bark: bands across the trunk that follow its lean, paler on the left (the upper side
    of a trunk that leans left), with a little streaking along it."""
    across = _unit(RIGHT - (RIGHT @ axis) * axis)

    def albedo(P, uv):
        rel = P - a
        along = start + rel @ axis
        side = np.clip((rel @ across) / 0.2, -1.0, 1.0)                 # -1 left limb .. 1 right limb
        ring = along / RING + 0.08 * value_noise(side * 3.0 + 5.0, along * 2.0, 6)
        band = np.abs(2.0 * (ring - np.floor(ring)) - 1.0)              # 0 in the groove .. 1 mid-band
        tone = 0.68 + 0.42 * np.clip(band * 1.6, 0.0, 1.0)
        tone = tone * (0.9 + 0.2 * value_noise(side * 9.0 + 3.0, along * 1.5, 7))
        tone = tone * np.where(side < 0, 1.0 - 0.6 * side, 1.0 - 0.08 * side)   # (142, 102, 81) on the left third
        return BARK * tone[:, None]

    return albedo


def _knot(P, uv):
    fibre = 0.75 + 0.5 * value_noise(P[:, 0] * 40.0, P[:, 1] * 14.0, 5)
    return KNOT_BROWN * fibre[:, None]


class Palm(BaseObject):
    name = "palm"

    def __init__(self):
        self.fronds = []
        for name, base, mid, tip, *rest in FRONDS:                 # measured on the picture
            self.fronds.append(_Frond(len(self.fronds), name, _pt(base[0], base[1], CROWN_Z),
                                      _pt(mid[0], mid[1], CROWN_Z + mid[2]), _pt(tip[0], tip[1], CROWN_Z + tip[2]),
                                      *rest))

    def static_shapes(self):
        centre, radius = _trunk_nodes()
        shapes, start = [], 0.0
        for i in range(len(centre) - 1):
            a, b = centre[i], centre[i + 1]
            axis = _unit(b - a)
            shapes.append(Cylinder(a - 0.01 * axis, b + 0.01 * axis, 0.5 * (radius[i] + radius[i + 1]),
                                   Material(_bark(a, axis, start))))
            start += float(np.linalg.norm(b - a))
        x, y, r = KNOT
        shapes.append(Sphere(_pt(x, y, CROWN_Z), r, Material(_knot)))
        return shapes

    def moving_shapes(self, s: State):
        return [card for frond in self.fronds for card in frond.shapes(s)]
