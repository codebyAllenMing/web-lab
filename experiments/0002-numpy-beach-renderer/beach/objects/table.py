"""The wooden table on the veranda and the fruit cocktail on it. Phase 5.

Laid out from reference/afternoon.png like the veranda: positions measured on it in per cent of the
image, turned into metres by `x_at` / `y_at` / `z_on_floor`. The reference fixes the table's height
too: its top's two edges give the ratio of their depths, the back legs' feet (95.8 % of the height)
give the depth of the back, so the top is 0.47 m above the deck.

Parts, in the order of `static_shapes()` (see `PARTS`): top, apron, four legs; then the drink: a
shadow core, the liquid (a stack of one-pixel-high cylinders following the measured profile of the
hurricane glass), the orange slice, the straw, and the glass: the rim above the liquid, the stem and
the foot. Below the surface the liquid itself is the bowl's outline: a glass shell over it turned
its edges white, since glass goes opaque edge-on and the bowl is 20 pixels wide.
Nothing moves as geometry; `paint()` does the rest:

- the table top takes no cast shadow from the core (`shadowed=0`): the roof's shadow covers the whole
  table at 15:00, where the reference has sun and dapple. `paint()` puts back the two shadows that
  matter: the roof's, tested as if the table stood where the deck in view is, and the drink's;
- the liquid gets the light scattered inside it, and a glint that breathes and drifts (loop-safe).
"""

from __future__ import annotations

import numpy as np

from beach import config, lighting
from beach.camera import FOCAL, x_at, y_at, z_on_floor
from beach.noise import fbm, value_noise
from beach.objects.lantern import FLAME_REST, LIGHT_COLOR, LIGHT_RADIUS, light_level
from beach.objects.veranda import PARTS as VERANDA_PARTS
from beach.objects.veranda import Veranda
from beach.shapes import Box, Card, Cylinder
from beach.types import BaseObject, Frame, Material, State

# --- Table, measured on reference/afternoon.png -----------------------------------------------------
# Top: back edge 73.2 % of the height, x 35.6 .. 64.4 %; front edge 82.7 %, x 30.3 .. 69.7 %. The
# two widths ask for a depth ratio of 1.37, the two rows for 1.32: the half-width is the mean, which
# leaves each edge within 0.3 % of the frame. Front face of the top down to 86.9 %, apron to 89.7 %.
H_TOP = 0.47
Z_FRONT = z_on_floor(82.7, H_TOP)
Z_BACK = z_on_floor(73.2, H_TOP)
HALF = 0.5 * (x_at(69.7, Z_FRONT) + x_at(64.4, Z_BACK))
SLAB = H_TOP - y_at(86.9, Z_FRONT)
APRON_Z = Z_FRONT + 0.04
APRON = (H_TOP - SLAB) - y_at(89.7, APRON_Z)
# Legs: front legs 31.9 .. 35.6 % and 64.3 .. 68.1 %, back legs 36.5 .. 39.2 % and 61.0 .. 63.7 %.
LEG = 0.105
LEG_X = HALF - 0.035 - LEG   # inner face; the outer face is LEG further out
LEG_FRONT_Z = Z_FRONT + 0.02
LEG_BACK_Z = Z_BACK - 0.03 - LEG
PLANK = (Z_BACK - Z_FRONT) / 5.0
BACK_LEG_SHADE = 0.42   # the back legs stand in the table's own shade, which the sky light does not know

# --- Drink ------------------------------------------------------------------------------------------
# The foot stands at 77 % of the height, the axis at 48.4 % of the width.
ZG = z_on_floor(77.0, H_TOP)
XG = x_at(48.4, ZG)
WIDTH_PC = 2.0 * ZG / FOCAL / 100.0     # metres per 1 % of the image width at the glass
# Half-width of the bowl in per cent of the image width, by row (per cent of the height): the rim
# flares, the neck is narrow, the belly is widest at 66 %, then it closes on the stem.
PROFILE = np.array([
    (51.4, 2.90), (53.0, 2.60), (55.0, 2.38), (57.0, 2.33), (59.0, 2.45), (61.0, 2.68), (63.0, 2.95),
    (65.0, 3.15), (66.5, 3.18), (68.0, 3.00), (69.0, 2.50), (70.0, 1.95), (70.8, 1.20), (71.4, 0.50),
])
RIM_ROW, SURFACE_ROW, BOWL_ROW = 51.4, 53.1, 71.4
STEP = 100.0 / config.HEIGHT            # one pixel row
WALL = 0.002                            # the liquid is this much narrower than the glass
SLICE_C = (x_at(45.8, ZG), y_at(51.3, ZG))
SLICE_R = 2.4 * WIDTH_PC
SHADOW_SHIFT = 0.85     # metres: the roof's shadow is tested this far beyond the table (see paint)
SHADOW_THROUGH = 0.35   # share of the sun that gets through the drink onto the table

# --- Colours (linear albedo; solved against the light at 15:00, see NOTES phase 5) -------------------
TOP_WOOD = np.array([0.78, 0.262, 0.074])
FACE_WOOD = np.array([0.40, 0.085, 0.014])    # the top's front face, the apron and the legs
LIQUID = np.array([[0.74, 0.100, 0.000],      # bottom of the bowl: deep orange
                   [0.86, 0.170, 0.000],
                   [0.86, 0.300, 0.012],
                   [0.86, 0.400, 0.075]])     # under the surface: paler, more yellow
ICE = np.array([0.90, 0.62, 0.30])
SCATTER = 0.55          # share of the sun and the moon that glows inside the liquid and the slice,
                        # whatever side it comes from and whatever the dapple does
LAMP_SCATTER = 1.5      # the same for the lantern's light, times its falloff at the glass
LAMP_WHITE = np.array([1.0, 0.75, 0.30])   # seen through the drink the flame is whiter than on wood
RIND = np.array([0.80, 0.33, 0.060])
FLESH = np.array([0.86, 0.30, 0.004])
PITH = np.array([0.90, 0.55, 0.16])
STRAW = np.array([0.075, 0.065, 0.045])
GLASS_TINT = (0.85, 0.93, 1.0)

_LUMA = np.array([0.2126, 0.7152, 0.0722])


def _half(row) -> np.ndarray:
    """Half-width of the bowl (metres) at a row of the reference."""
    return np.interp(row, PROFILE[:, 0], PROFILE[:, 1]) * WIDTH_PC


def _top(P: np.ndarray, uv=None) -> np.ndarray:
    """The table top: five planks running left to right, grain along them, a tone per plank."""
    x, z = P[:, 0], P[:, 2]
    q = (z - Z_FRONT) / PLANK
    board = np.floor(q)
    tone = 0.90 + 0.2 * value_noise(board * 3.7 + 0.5, board * 0.0 + 5.1, 4)
    streak = np.clip((fbm(x * 2.6 + board * 7.3, z * 42.0, 3, seed=6) - 0.5) * 2.4 + 0.5, 0.0, 1.0)
    seam = np.where((np.abs(q - np.round(q)) * PLANK < 0.008) & (q > 0.3) & (q < 4.7), 0.72, 1.0)
    top = TOP_WOOD * (tone * (0.86 + 0.28 * streak) * seam)[:, None]
    edge = FACE_WOOD * (0.86 + 0.28 * streak)[:, None]     # the slab's four side faces: end grain, in shade
    return np.where((P[:, 1] < H_TOP - 1e-4)[:, None], edge, top)


def _face(seed: int, along: int, scale: float = 1.0):
    """Wood seen side-on, streaks running along the axis `along` (0 = x, 1 = y)."""
    def albedo(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
        length = P[:, along]
        across = P[:, 0] + P[:, 1] - length + 0.3 * P[:, 2]
        streak = np.clip((fbm(across * 30.0, length * 1.6 + 9.0 * seed, 3, seed=seed) - 0.5) * 2.4 + 0.5, 0.0, 1.0)
        return FACE_WOOD * scale * (0.84 + 0.32 * streak)[:, None]
    return albedo


def _liquid(P: np.ndarray, uv=None) -> np.ndarray:
    """Orange at the bottom, paler and more yellow toward the surface, ice under the surface."""
    y0, y1 = y_at(BOWL_ROW, ZG), y_at(SURFACE_ROW, ZG)
    h = np.clip((P[:, 1] - y0) / (y1 - y0), 0.0, 1.0)
    stops = np.linspace(0.0, 1.0, len(LIQUID))
    color = np.stack([np.interp(h, stops, LIQUID[:, i]) for i in range(3)], axis=1)
    cubes = value_noise((P[:, 0] - XG) / 0.045 + 3.0, P[:, 1] / 0.05, 9)
    ice = np.clip((h - 0.62) / 0.25, 0.0, 1.0) * np.clip((cubes - 0.45) / 0.2, 0.0, 1.0)
    return color + (ICE - color) * (0.75 * ice)[:, None]


def _slice_mask(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    return (u - 0.5) ** 2 + (v - 0.5) ** 2 < 0.25


def _slice(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """A round slice of orange: rind, pale pith, flesh in ten segments."""
    du, dv = uv[:, 0] - 0.5, uv[:, 1] - 0.5
    r = np.hypot(du, dv) * 2.0
    spoke = np.abs(np.sin(np.arctan2(dv, du) * 5.0))
    flesh = FLESH + (PITH - FLESH) * (0.5 * np.clip(1.0 - spoke / 0.35, 0.0, 1.0) + 0.6 * (r < 0.12))[:, None]
    return np.where((r > 0.84)[:, None], RIND, np.where((r > 0.74)[:, None], PITH, flesh))


PARTS = ["top", "apron", "leg_fl", "leg_fr", "leg_bl", "leg_br"]


class Table(BaseObject):
    name = "table"

    def __init__(self):
        self._liquid_shapes: list = []
        self._roof = None
        self._shapes = self._build()

    def _build(self) -> list:
        top = Material(_top, shadowed=0.0)
        y_slab = H_TOP - SLAB
        shapes = [
            Box((-HALF, y_slab, Z_FRONT), (HALF, H_TOP, Z_BACK), top),
            Box((-LEG_X, y_slab - APRON, APRON_Z), (LEG_X, y_slab, APRON_Z + 0.03), Material(_face(11, 0, 0.8))),
        ]
        for z in (LEG_FRONT_Z, LEG_BACK_Z):
            for sign in (-1.0, 1.0):
                shade = 1.0 if z == LEG_FRONT_Z else BACK_LEG_SHADE
                shapes.append(Box((sign * LEG_X, 0.0, z), (sign * (LEG_X + LEG), y_slab, z + LEG),
                                  Material(_face(12 + len(shapes), 1, shade))))

        # A core hidden inside the liquid, only there to cast the drink's shadow: three cylinders
        # instead of thirty are asked by every shadow ray of every light.
        core = Material((0.5, 0.2, 0.0))
        for top_row, bottom_row in ((54.0, 60.0), (60.0, 68.5), (68.5, 71.0)):
            radius = 0.85 * float(_half(np.linspace(top_row, bottom_row, 7)).min()) - WALL
            shapes.append(Cylinder((XG, y_at(bottom_row, ZG), ZG), (XG, y_at(top_row, ZG), ZG), radius, core))

        liquid = Material(_liquid, translucency=0.5, casts_shadow=False, shadowed=0.0)
        rows = np.arange(SURFACE_ROW, BOWL_ROW - 0.01, STEP)
        for row in rows:
            lower = min(row + STEP, BOWL_ROW)
            radius = max(float(_half((row + lower) / 2)) - WALL, 0.004)
            shape = Cylinder((XG, y_at(lower, ZG), ZG), (XG, y_at(row, ZG), ZG), radius, liquid)
            self._liquid_shapes.append(shape)
            shapes.append(shape)

        # The slice sits on the rim, in front of the glass; the straw leans out of it to a bent tip.
        z_slice = ZG - float(_half(RIM_ROW)) - 0.004
        shapes.append(Card((SLICE_C[0] - SLICE_R, SLICE_C[1] + SLICE_R, z_slice), (2 * SLICE_R, 0.0, 0.0),
                           (0.0, -2 * SLICE_R, 0.0), _slice_mask,
                           Material(_slice, translucency=0.5, casts_shadow=False, shadowed=0.0)))
        straw = Material(tuple(STRAW), casts_shadow=False, shadowed=0.0)
        self._slice_part = len(shapes) - 1
        foot, bend, tip = (48.9, 66.0), (51.2, 45.0), (52.7, 43.8)

        def at(p) -> np.ndarray:
            return np.array([x_at(p[0], ZG), y_at(p[1], ZG), ZG])

        shapes.append(Cylinder(at(foot), at(bend), 0.008, straw))
        shapes.append(Cylinder(at(bend), at(tip), 0.008, straw))

        glass = Material(GLASS_TINT, "glass", alpha=0.10)
        rows = np.arange(RIM_ROW, SURFACE_ROW + 0.01, STEP)
        for row in rows:
            lower = row + STEP
            shapes.append(Cylinder((XG, y_at(lower, ZG), ZG), (XG, y_at(row, ZG), ZG),
                                   float(_half((row + lower) / 2)), glass))
        thick = Material(GLASS_TINT, "glass", alpha=0.16)
        y_stem = y_at(BOWL_ROW, ZG)
        shapes.append(Cylinder((XG, H_TOP + 0.02, ZG), (XG, y_stem, ZG), 0.4 * WIDTH_PC, thick))        # stem
        shapes.append(Cylinder((XG, H_TOP + 0.008, ZG), (XG, H_TOP + 0.03, ZG), 0.9 * WIDTH_PC, thick))  # knuckle
        shapes.append(Cylinder((XG, H_TOP, ZG), (XG, H_TOP + 0.008, ZG), 2.6 * WIDTH_PC, thick))         # foot
        return shapes

    def static_shapes(self):
        return self._shapes

    def paint(self, s: State, frame: Frame) -> None:
        self._paint_top(s, frame)
        self._paint_liquid(s, frame)

    def _paint_top(self, s: State, frame: Frame) -> None:
        """Take the sun (or the moon) off the table top where the roof or the drink is in its way.

        The top is lit by the core as if nothing shaded it. What it loses in a shadow is its albedo
        times the direct light, put through the night grade, as the core added it. (Not exactly: under
        the lit lantern the core also takes away most of the moon's light, config.LAMP_DROWNS, which
        this does not follow; the drink's moon shadow comes out about 0.03 linear too deep.)
        """
        idx = np.flatnonzero(frame.mask(self.name, part=0) & (frame.N[:, 1] > 0.5))
        if idx.size == 0:
            return
        if self._roof is None:
            veranda = Veranda().static_shapes()
            self._roof = [veranda[VERANDA_PARTS.index("roof")], veranda[VERANDA_PARTS.index("beam")]]
        P, N = frame.P[idx], frame.N[idx]
        lost = np.zeros((idx.size, 3))
        for light_dir, light_color in lighting.directional_lights(s):
            amount = np.clip(N @ light_dir, 0.0, None) ** config.GRAZING_POWER
            origins = P + N * lighting.BIAS
            # The roof: as if the table stood SHADOW_SHIFT further out, where the deck in view is, so
            # that the table goes into the roof's shade when the deck around it does.
            roof = lighting.occluded_directional(origins + (0.0, 0.0, SHADOW_SHIFT), light_dir, self._roof)
            drink = lighting.occluded_directional(origins, light_dir, self._liquid_shapes)
            seen = np.where(roof, 0.0, np.where(drink, SHADOW_THROUGH, 1.0))
            lost += light_color * (amount * lighting.dapple(P, light_dir, s) * (1.0 - seen))[:, None]
        if not lost.any():
            return
        lost *= _top(P)
        share = config.NIGHT_SHARE * s.stars
        if share > 0.0:
            lost = lost * (1.0 - share) + (lost @ _LUMA)[:, None] * np.asarray(config.NIGHT_TINT) * share
        frame.color[idx] = np.maximum(frame.color[idx] - lost, 0.0)

    def _paint_liquid(self, s: State, frame: Frame) -> None:
        """Light scattered inside the liquid, and a glint down the left of the bowl."""
        glow = np.zeros(3)
        for _, light_color in lighting.directional_lights(s):
            glow = glow + SCATTER * light_color
        share = config.NIGHT_SHARE * s.stars

        def scattered(albedo: np.ndarray) -> np.ndarray:
            inside = albedo * glow
            return inside * (1.0 - share) + (inside @ _LUMA)[:, None] * np.asarray(config.NIGHT_TINT) * share

        # By lantern light the drink glows with what it gathers from all round, and keeps its colour:
        # the blue of the night grade is taken back as the lantern comes on.
        lit = light_level(s)
        keep = 1.0 - 0.8 * lit * s.stars
        reach = 1.0 / (1.0 + (np.linalg.norm(FLAME_REST - (XG, H_TOP + 0.25, ZG)) / LIGHT_RADIUS) ** 2)
        lamp = LAMP_WHITE * (LIGHT_COLOR[0] * LAMP_SCATTER * lit * reach)

        fruit = np.flatnonzero(frame.mask(self.name, part=self._slice_part))
        if fruit.size:
            albedo = _slice(frame.P[fruit], frame.uv[fruit])
            frame.color[fruit] = frame.color[fruit] * keep + scattered(albedo) * keep + albedo * lamp
        first = len(PARTS) + 3
        own = frame.mask(self.name) & (frame.part >= first) & (frame.part < first + len(self._liquid_shapes))
        idx = np.flatnonzero(own)
        if idx.size == 0:
            return
        P = frame.P[idx]
        albedo = _liquid(P)
        frame.color[idx] *= keep
        inside = scattered(albedo) * keep + albedo * lamp
        # The glint: a soft streak at 0.55 of the radius, left of the axis. It slides a little up and
        # down (2 cycles per loop) and breathes (5), and is as bright as the light around.
        row = 100.0 * (1.0 - (P[:, 1] - y_at(100.0, ZG)) / (y_at(0.0, ZG) - y_at(100.0, ZG)))
        across = (P[:, 0] - XG) / np.maximum(_half(row), 1e-3)
        centre = 62.5 + 1.2 * np.sin(s.phase(2))
        streak = np.exp(-((across + 0.55) / 0.16) ** 2) * np.exp(-((row - centre) / 3.6) ** 2)
        around = float(s.ambient_sky @ _LUMA) + 0.25 * float(s.events.get("lantern") or 0.0)
        glint = (0.55 + 0.2 * np.sin(s.phase(5))) * around * streak
        frame.color[idx] += inside + glint[:, None] * np.array([1.0, 0.9, 0.7])
