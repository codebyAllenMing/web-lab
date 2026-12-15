"""The shrubs on the sand just beyond the deck, behind the railing, stirring in the breeze. Phase 3.

Laid out from reference/afternoon.png. Each plant is a foot and a handful of leaves; each leaf is
one masked card from the foot to a tip measured on the reference (per cent of the width, per cent
of the height from the top), so the fan of leaves is the picture's. The mask draws a pointed blade
bowed to one side, with its stalk; the blade is never narrower than the stalk, about a pixel.

Depth: z = 5.0 to 5.2 m, 0.7 m beyond the far edge of the deck. The feet, seen at 75 to 79 % of the
height, are then at y = -0.03 to -0.10 m: on sand a little below the deck.

Wind: a leaf swings about its foot, downwind, with the gusts of `s.wind` (so the plants move in
step with the thatch and the palm) and a small flutter of its own, a whole number of cycles per
loop. Only the cards move; shadows ask the same cards.
"""

from __future__ import annotations

import numpy as np

from beach.camera import x_at, y_at
from beach.shapes import Card
from beach.types import BaseObject, Material, State

UP = np.array([0.0, 1.0, 0.0])

# Colours: the reference's colour (linear) divided by the light a leaf gets at 15:00 (the sun is
# ahead and high, so a leaf turned to the camera is lit through the blade).
BROAD = np.array([0.33, 0.35, 0.010])     # the left plants: deep green, (105, 111, 17) in the middle tones
SMALL = np.array([0.80, 0.74, 0.12])      # the right plants: pale yellow-green, (183, 170, 44) to (230, 215, 143)
PALE = np.array([0.75, 0.75, 0.35])       # midribs and the sheen on the broad leaves
TRANSLUCENCY = 0.5

SWAY = 0.07      # radians at full gust
FLUTTER = 0.02   # radians, the leaf's own

# Plants: name, foot (x, y), depth, colour, leaf width in metres, then the leaves: tip (x, y), depth
# of the tip beyond the foot, bow (share of the length the blade bulges to its upper side).
PLANTS = [
    ("left_edge", (1.0, 79.0), 5.0, BROAD, 0.15, [
        ((0.3, 57.0), 0.10, 0.04),
        ((1.6, 58.5), 0.02, 0.06),
        ((2.6, 60.5), -0.05, 0.10),
        ((-1.5, 61.0), 0.05, -0.08),
        ((0.5, 66.0), -0.12, 0.05),
        ((2.5, 66.0), -0.10, 0.16),
        ((-1.5, 70.0), -0.05, -0.15),
        ((2.4, 72.0), -0.12, 0.20),
        ((2.4, 77.5), -0.15, 0.22),
    ]),
    ("left", (9.6, 77.0), 5.0, BROAD, 0.14, [
        ((5.0, 64.0), 0.10, -0.08),
        ((7.4, 61.5), 0.08, -0.05),
        ((8.6, 59.5), 0.05, 0.03),
        ((10.3, 60.5), 0.02, 0.06),
        ((11.8, 62.5), 0.00, 0.10),
        ((12.8, 66.0), -0.05, 0.14),
        ((13.5, 70.5), -0.05, 0.20),
        ((13.2, 74.5), -0.10, 0.24),
        ((10.8, 66.5), -0.14, 0.08),
        ((12.2, 79.5), -0.14, 0.22),
        ((11.6, 82.0), -0.16, 0.18),
    ]),
    ("trunk_foot", (88.3, 75.5), 5.2, SMALL, 0.055, [
        ((86.2, 69.5), 0.05, -0.12),
        ((87.4, 68.2), 0.00, -0.05),
        ((89.2, 68.4), 0.05, 0.08),
        ((90.2, 70.5), -0.05, 0.15),
        ((86.0, 73.2), -0.08, -0.20),
        ((89.9, 73.6), -0.10, 0.22),
    ]),
    ("by_post", (92.4, 72.0), 5.2, SMALL * 0.7, 0.035, [
        ((92.2, 62.5), 0.03, -0.05),
        ((92.9, 64.0), -0.04, 0.10),
    ]),
    ("right_edge", (99.0, 75.5), 5.0, SMALL, 0.12, [
        ((97.7, 62.5), 0.05, -0.06),
        ((98.6, 61.5), 0.02, -0.03),
        ((99.5, 62.0), 0.00, 0.05),
        ((100.6, 63.0), 0.08, 0.10),
        ((97.6, 66.5), -0.06, -0.14),
        ((99.8, 66.0), -0.10, 0.08),
        ((98.0, 70.5), -0.10, -0.20),
        ((101.0, 68.0), -0.05, 0.18),
    ]),
]


def _pt(xp: float, yp: float, z: float) -> np.ndarray:
    return np.array([x_at(xp, z), y_at(yp, z), z])


def _unit(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v)


class _Leaf:
    def __init__(self, number: int, foot: np.ndarray, tip: np.ndarray, width: float, bow: float, color: np.ndarray):
        self.number = number
        self.foot, self.tip = foot, tip
        self.length = float(np.linalg.norm(tip - foot))
        self.width = width * (0.6 + 0.4 * min(self.length / 0.45, 1.0))   # short leaves are narrower
        self.bow = bow
        # The blade is turned to the camera and a little up, each leaf by its own amount.
        self.facing = _unit(np.array([0.5 * np.sin(number * 2.4), 0.25 + 0.3 * np.cos(number * 1.7), -1.0]))
        self.cycles = 11 + 4 * (number % 4)          # 11, 15, 19, 23 cycles per loop: 5.5 s to 2.6 s
        self.offset = 0.37 * number
        self.card_width = self.width + 2.0 * abs(bow) * self.length
        tone = 0.6 + 0.8 * (0.5 + 0.5 * np.sin(number * 5.3))     # some leaves in the light, some under others
        self.material = Material(self._albedo(color * tone), translucency=TRANSLUCENCY)

    def _blade(self, u: np.ndarray, v: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """-> (distance from the midrib in metres, signed; half-width of the blade there)."""
        x = (u - 0.5) * self.card_width
        centre = self.bow * self.length * 4.0 * v * (1.0 - v)
        grow = np.clip((v - 0.10) / 0.90, 0.0, 1.0)
        half = 0.5 * self.width * np.sin(np.pi * grow ** 0.65) ** 0.5
        return x - centre, half

    def _mask(self, u, v):
        off, half = self._blade(u, v)
        return np.abs(off) < np.maximum(half, 0.009)

    def _albedo(self, color: np.ndarray):
        gloss = 0.3 if self.width > 0.09 else 0.0     # only the broad leaves are glossy

        def albedo(P, uv):
            off, half = self._blade(uv[:, 0], uv[:, 1])
            rel = off / np.maximum(half, 1e-3)
            tone = np.where(rel > 0, 1.0, 0.7)                                 # the two halves catch the light apart
            tone = tone * (1.0 - 0.12 * (np.sin(uv[:, 1] * 38.0 + np.abs(rel) * 4.0) > 0.6))   # side veins
            sheen = np.clip(1.0 - np.abs(rel - 0.45) / 0.3, 0.0, 1.0) * gloss   # a pale streak along the lit half
            sheen = np.where(np.abs(off) < 0.008, 0.6, sheen)                  # the midrib
            return color * tone[:, None] * (1.0 - sheen[:, None]) + PALE * sheen[:, None]
        return albedo

    def card(self, s: State) -> Card:
        strength, direction = s.wind(*self.foot)
        angle = SWAY * (float(strength) - 0.6) / 0.45 + FLUTTER * np.sin(s.phase(self.cycles, self.offset))
        along = _unit(self.tip - self.foot)
        push = direction - (direction @ along) * along            # the wind, across the leaf
        b = self.tip - self.foot + self.length * angle * push
        across = _unit(np.cross(b, self.facing))
        if abs(across[1]) > 0.2:
            across = across * np.sign(across[1])                  # a positive bow arches the blade upward
        else:
            across = across * (np.sign(across[0] * b[0]) or 1.0)  # upright leaves bow outward
        a = self.card_width * across
        return Card(self.foot - 0.5 * a, a, b, self._mask, self.material)


class Shrubs(BaseObject):
    name = "shrubs"

    def __init__(self):
        self.leaves = []
        for _, (fx, fy), z, color, width, leaves in PLANTS:
            foot = _pt(fx, fy, z)
            for (tx, ty), deeper, bow in leaves:
                self.leaves.append(_Leaf(len(self.leaves), foot, _pt(tx, ty, z + deeper), width, bow, color))

    def moving_shapes(self, s: State):
        return [leaf.card(s) for leaf in self.leaves]
