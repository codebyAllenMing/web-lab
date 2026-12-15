"""The veranda: deck floor, two posts, railing, roof (beam, rafters, slab) and the thatch fringe. Phase 2.

Everything is laid out from reference/afternoon.png: the tables below hold positions measured on it
(per cent of the image width or height) and `x_at` / `y_at` (beach/camera.py) turn them into metres
through the calibrated camera. Nothing here has a proportion that was not measured.

Parts, in the order of `static_shapes()` (see `PARTS`), then the one moving shape:

    floor, post_l, post_r, beam, roof, rafters (7), rail, uprights (8), braces (4)   static
    fringe                                                                           moving

The fringe is one masked card hanging from the eave. Its mask and its colour are rebuilt every
frame from the wind, so its shadow moves with it.
"""

from __future__ import annotations

import numpy as np

from beach import config
from beach.camera import ASPECT, FOCAL, x_at, y_at, z_on_floor
from beach.noise import fbm, value_noise
from beach.shapes import Box, Card, rot_x, rot_z
from beach.types import BaseObject, Material, State

# --- Measured on reference/afternoon.png -----------------------------------------------------------
Z = config.POST_Z                 # the plane of the posts and the railing
W = config.POST_WIDTH / 2

# Floor: sand turns to wood at 84.2 % in the open panels and the uprights stand down to 83.7 %; the
# far edge is put just behind the uprights. Gaps between planks at 92.7, 96.0 and 99.9 % of the
# height: z = 3.48, 3.26, 3.03, so planks 0.22 m wide.
FLOOR_EDGE = Z + 0.03
PLANK = 0.22
PLANK_ORIGIN = z_on_floor(99.9)
GAP = 0.025

# Railing. Top rail: 67.4 % (back top edge) to 70.65 % (front bottom edge). No bottom rail.
RAIL_FRONT, RAIL_BACK = Z - 0.04, Z + 0.04
RAIL_BOTTOM = y_at(70.65, RAIL_FRONT)
RAIL_TOP = y_at(67.4, RAIL_BACK)
UPRIGHT_FRONT, UPRIGHT_BACK = Z - 0.03, Z + 0.025
# Front faces of the uprights, left and right edge in per cent of the width (the visible side face,
# 0.15 to 0.5 %, already taken off). The first and the last stand outside the posts, cut by the frame.
UPRIGHTS = [(-1.0, 1.2), (7.66, 9.52), (23.42, 25.57), (37.6, 39.8),
            (60.08, 62.56), (75.21, 77.48), (90.72, 92.5), (98.8, 101.0)]
# X braces only in the two outer panels: between the inner edges of their uprights.
BRACE_PANELS = [(10.05, 23.42), (77.48, 90.19)]
BRACE_THICK = 0.07

# Roof. Beam front face 3.0 % .. 6.6 %, flush with the posts' front. Rafters cross it at these
# centres (per cent of the width); their edges converge on a point at about 90 % of the height,
# which is a pitch of about 17 degrees down toward the sea.
BEAM_FRONT, BEAM_BACK = Z - W, Z - W + 0.08
BEAM_BOTTOM, BEAM_TOP = y_at(6.6, BEAM_FRONT), y_at(3.0, BEAM_FRONT)
PITCH_DEG = 16.7
RAFTERS = [3.0, 16.9, 33.1, 49.4, 65.6, 83.0, 97.6]
RAFTER_WIDTH, RAFTER_HEIGHT = 0.11, 0.16
ROOF_PIVOT = np.array([0.0, BEAM_TOP + 0.045, BEAM_FRONT - 0.006])  # the underside passes through here
ROOF_BACK = 6.0     # metres up the slope from the pivot: over and behind the camera
EAVE = 0.26         # metres down the slope from the pivot to the roof's edge
ROOF_THICK = 0.15

# Thatch fringe: hangs from the eave. Lower edge on the reference: median 10.3 %, 5th..95th
# percentile 8.4 .. 12.4 %, a few strands down to 14 %; about one clump every 2 pixels at 320 wide.
FRINGE_Z = ROOF_PIVOT[2] + EAVE * np.cos(np.radians(PITCH_DEG))
FRINGE_TOP = y_at(5.5, FRINGE_Z)          # hidden behind the beam and inside the roof
FRINGE_SHORT = FRINGE_TOP - y_at(7.4, FRINGE_Z)
FRINGE_LONG = FRINGE_TOP - y_at(12.0, FRINGE_Z)
FRINGE_SPIKE = y_at(12.0, FRINGE_Z) - y_at(14.0, FRINGE_Z)
FRINGE_HEIGHT = FRINGE_LONG + FRINGE_SPIKE + 0.01
FRINGE_HALF_WIDTH = 2.9
FRINGE_SWAY = 0.05   # metres a free tip is pushed downwind per unit of wind strength

# --- Colours (linear albedo) ----------------------------------------------------------------------
# Solved as target / light: the colour sampled on the reference, divided by the light that kind of
# surface really gets at 15:00 (see NOTES, phase 2), not converted from the reference directly.
WOOD = np.array([0.52, 0.165, 0.040])        # posts, rail, uprights, braces, beam
DECK = np.array([0.47, 0.172, 0.058])
ROOF_WOOD = np.array([0.61, 0.203, 0.051])   # the underside of the roof
RAFTER_WOOD = np.array([0.86, 0.29, 0.078])  # paler timber in the reference
THATCH = np.array([0.37, 0.105, 0.020])
STRAW_TIP = np.array([0.075, 0.052, 0.015])  # added toward the end of a strand: paler, more yellow

PARTS = (["floor", "post_l", "post_r", "beam", "roof"] + [f"rafter_{i}" for i in range(len(RAFTERS))]
         + ["rail"] + [f"upright_{i}" for i in range(len(UPRIGHTS))]
         + [f"brace_{i}" for i in range(2 * len(BRACE_PANELS))] + ["fringe"])

_PIXEL = 2.0 / config.HEIGHT   # one pixel row, in the units of 1 - 2 * (row / height)


def _deck(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """Planks running left to right: a tone per plank, grain along the plank, a dark gap between."""
    x, z = P[:, 0], P[:, 2]
    q = (z - PLANK_ORIGIN) / PLANK
    board = np.floor(q)
    tone = 0.78 + 0.44 * value_noise(board * 5.37 + 0.5, board * 0.0 + 3.3, 1)
    streak = np.clip((fbm(x * 2.2 + board * 13.7, z * 38.0, 3, seed=2) - 0.5) * 2.4 + 0.5, 0.0, 1.0)
    grain = 0.84 + 0.32 * streak
    # A gap is narrower than a pixel row far away. Widen it to one row and lighten it by the same
    # factor (its share of the row), so that no gap falls between two rows and none is too heavy.
    row = z * z * _PIXEL / (config.EYE_HEIGHT * FOCAL * ASPECT)   # depth covered by one pixel row
    half = np.maximum(GAP, row) / 2
    in_gap = np.abs((q - np.round(q)) * PLANK) < half
    gap = np.where(in_gap, 1.0 - 0.7 * GAP / (2 * half), 1.0)
    return DECK * (tone * grain * gap)[:, None]


def _grain(base: np.ndarray, along: int, seed: int, fine: float = 26.0, depth: float = 0.36):
    """Wood with streaks running along the axis `along` (0 = x, 1 = y, 2 = z)."""
    def albedo(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
        length = P[:, along]
        across = P.sum(axis=1) - length   # the two other coordinates: either gives streaks on a face
        streak = fbm(across * fine, length * 1.3 + 11.0 * seed, 3, seed=seed)
        streak = np.clip((streak - 0.5) * 2.4 + 0.5, 0.0, 1.0)   # fbm stays near 0.5: spread it out
        return base * (1.0 - depth / 2 + depth * streak)[:, None]
    return albedo


def _roof_boards(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """The underside of the roof: boards running down the slope, each a slightly different tone."""
    board = np.floor(P[:, 0] / 0.16)
    tone = 0.88 + 0.2 * value_noise(board * 3.1, board * 0.0 + 7.7, 3)
    seam = np.where(P[:, 0] / 0.16 - board < 0.12, 0.8, 1.0)
    return ROOF_WOOD * (tone * seam)[:, None]


def _fringe_length(x: np.ndarray) -> np.ndarray:
    """How far the thatch hangs below FRINGE_TOP at x.

    Two rows of pointed clumps, 3 to 4 pixels wide, each with its own length; the longer one wins.
    The points are blunt (about a pixel and a half across), so that no tip is a single pixel that
    crawls when the fringe sways. A few clumps carry a long strand.
    """
    length = 0.0
    for seed, width, offset in ((4, 0.052, 0.0), (5, 0.067, 0.37)):
        q = x / width + offset
        k = np.floor(q)
        own = value_noise(k, k * 0.0, seed)            # at whole numbers: one random value per clump
        strand = np.clip((value_noise(k, k * 0.0 + 9.0, seed + 2) - 0.8) / 0.2, 0.0, 1.0)
        point = np.clip(1.6 * (1.0 - np.abs(2.0 * (q - k) - 1.0)), 0.0, 1.0)
        full = FRINGE_SHORT + (FRINGE_LONG - FRINGE_SHORT) * own + FRINGE_SPIKE * strand
        length = np.maximum(length, full * (0.5 + 0.5 * point))
    return length


class Veranda(BaseObject):
    name = "veranda"

    def static_shapes(self):
        post = Material(_grain(WOOD, 1, 1))
        rail = Material(_grain(WOOD * 0.97, 0, 2))
        upright = Material(_grain(WOOD, 1, 3))
        beam = Material(_grain(WOOD * 1.15, 0, 4))
        rafter = Material(_grain(RAFTER_WOOD, 2, 5, fine=18.0, depth=0.3))
        pitch = rot_x(PITCH_DEG)   # the local z axis runs down the slope, toward the sea

        shapes = [
            Box((-6.0, -0.12, -3.0), (6.0, 0.0, FLOOR_EDGE), Material(_deck)),
            Box((-config.POST_X - W, -0.5, Z - W), (-config.POST_X + W, BEAM_TOP + 0.1, Z + W), post),
            Box((config.POST_X - W, -0.5, Z - W), (config.POST_X + W, BEAM_TOP + 0.1, Z + W), post),
            Box((-3.0, BEAM_BOTTOM, BEAM_FRONT), (3.0, BEAM_TOP, BEAM_BACK), beam),
            Box(ROOF_PIVOT + (-4.5, 0.0, -ROOF_BACK), ROOF_PIVOT + (4.5, ROOF_THICK, EAVE),
                Material(_roof_boards), rot=pitch, pivot=ROOF_PIVOT),
        ]
        for percent in RAFTERS:   # under the roof, ending just in front of the beam
            x = x_at(percent, BEAM_FRONT - 0.05)
            shapes.append(Box(ROOF_PIVOT + (x - RAFTER_WIDTH / 2, -RAFTER_HEIGHT, -3.0),
                              ROOF_PIVOT + (x + RAFTER_WIDTH / 2, 0.0, -0.005), rafter, rot=pitch, pivot=ROOF_PIVOT))
        shapes.append(Box((-2.9, RAIL_BOTTOM, RAIL_FRONT), (2.9, RAIL_TOP, RAIL_BACK), rail))
        for left, right in UPRIGHTS:
            shapes.append(Box((x_at(left, UPRIGHT_FRONT), 0.0, UPRIGHT_FRONT),
                              (x_at(right, UPRIGHT_FRONT), RAIL_BOTTOM, UPRIGHT_BACK), upright))
        for left, right in BRACE_PANELS:   # two crossing diagonals, corner to corner
            x0, x1 = x_at(left, Z), x_at(right, Z)
            centre = np.array([(x0 + x1) / 2, RAIL_BOTTOM / 2, Z])
            length = float(np.hypot(x1 - x0, RAIL_BOTTOM))
            angle = float(np.degrees(np.arctan2(RAIL_BOTTOM, x1 - x0)))
            for sign in (1.0, -1.0):
                shapes.append(Box(centre - (length / 2, BRACE_THICK / 2, 0.015),
                                  centre + (length / 2, BRACE_THICK / 2, 0.015),
                                  Material(_grain(WOOD * 1.03, 0, 6)), rot=rot_z(sign * angle)))
        assert len(shapes) == len(PARTS) - 1
        return shapes

    def moving_shapes(self, s: State):
        """The fringe. Each strand hangs from the eave and its free end is pushed downwind by the
        local wind, more the further down it is; the ragged edge and the strands' colours go with it."""
        x_left = -FRINGE_HALF_WIDTH
        width = 2 * FRINGE_HALF_WIDTH
        root = FRINGE_TOP - y_at(7.0, FRINGE_Z)   # down to here the thatch is tied and does not move

        def hang(u: np.ndarray, v: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
            x, drop = x_left + u * width, v * FRINGE_HEIGHT
            strength, direction = s.wind(x, FRINGE_TOP - drop, FRINGE_Z)
            free = np.clip((drop - root) / (FRINGE_LONG - root), 0.0, 1.5) ** 1.5
            x_rest = x - FRINGE_SWAY * direction[0] * strength * free   # where this point hangs in still air
            return x_rest, drop, _fringe_length(x_rest)

        def mask(u: np.ndarray, v: np.ndarray) -> np.ndarray:
            _, drop, length = hang(u, v)
            return drop < length

        def albedo(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
            x_rest, drop, length = hang(uv[:, 0], uv[:, 1])
            strand = 0.78 + 0.44 * value_noise(x_rest / 0.022, x_rest * 0.0 + 2.5, 7)
            tip = np.clip(1.0 - (length - drop) / 0.07, 0.0, 1.0)   # 1 at the very end of a strand
            return THATCH * (strand * (1.0 + 0.6 * tip))[:, None] + STRAW_TIP * tip[:, None]

        return [Card((x_left, FRINGE_TOP, FRINGE_Z), (width, 0.0, 0.0), (0.0, -FRINGE_HEIGHT, 0.0), mask,
                     Material(albedo, translucency=0.25))]
