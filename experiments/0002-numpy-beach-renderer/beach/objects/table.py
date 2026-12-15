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
from beach.noise import fbm, smoothstep, value_noise
from beach.objects.lantern import FLAME_REST, LIGHT_COLOR, LIGHT_RADIUS, light_level
from beach.objects.veranda import PARTS as VERANDA_PARTS
from beach.objects.veranda import Veranda
from beach.shapes import Box, Card, Cylinder, rot_z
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

# --- What moves in the drink (asked for by the user: it stood too still) ------------------------------
# Ice: cubes floating under the surface, each (metres right of the axis, depth of its centre below the
# surface, size, cycles per loop of its bobbing, phase). They bob, drift a little sideways and turn.
ICE_CUBES = ((-0.038, 0.030, 0.050, 9, 0.00), (0.034, 0.026, 0.046, 11, 0.27), (-0.004, 0.078, 0.052, 7, 0.49),
             (0.046, 0.086, 0.044, 13, 0.70), (-0.050, 0.092, 0.046, 10, 0.88))
ICE_BOB, ICE_DRIFT, ICE_TURN = 0.008, 0.004, 12.0     # metres, metres, degrees
# Bubbles: (place across the bowl, -1 .. 1 of its half-width; lives per loop; phase). Each rises from
# the bottom of the bowl to the surface in one life, wavering.
BUBBLES = ((-0.55, 17, 0.00), (0.35, 21, 0.31), (-0.15, 15, 0.62), (0.60, 19, 0.13), (0.05, 23, 0.47),
           (-0.40, 16, 0.80), (0.25, 18, 0.93), (-0.70, 20, 0.55), (0.48, 14, 0.21))
BUBBLE_R = 0.008                                      # metres: about a pixel
# The straw leans in the glass and stirs with the wind: degrees per unit of wind above the mean, and
# a small swing of its own (cycles per loop).
STRAW_FOOT, STRAW_BEND, STRAW_TIP = (48.9, 66.0), (51.2, 45.0), (52.7, 43.8)
STRAW_LEAN, STRAW_SWING, STRAW_CYCLES = 5.0, 0.7, 17
# Light that has come through the drink onto the table: orange, gathered into bright moving streaks
# (the liquid is a lens that never keeps still).
THROUGH_TINT = np.array([1.0, 0.60, 0.16])
THROUGH_DIM, THROUGH_BRIGHT = 0.30, 1.9               # share of the light: between streaks, in a streak
# With the sun low, or by the lantern, the true patch of light falls beyond the table (the bowl stands
# 10 cm above it). sunset.png has a glow on the table all the same, on the side away from the light:
# it is painted there, GLOW_LONG by GLOW_WIDE metres, starting at the glass's foot.
GLOW, GLOW_LONG, GLOW_WIDE = 0.9, 0.17, 0.055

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
    """Orange at the bottom, paler and more yellow toward the surface. The ice is added in paint()."""
    y0, y1 = y_at(BOWL_ROW, ZG), y_at(SURFACE_ROW, ZG)
    h = np.clip((P[:, 1] - y0) / (y1 - y0), 0.0, 1.0)
    stops = np.linspace(0.0, 1.0, len(LIQUID))
    return np.stack([np.interp(h, stops, LIQUID[:, i]) for i in range(3)], axis=1)


def _ice(P: np.ndarray, s: State) -> tuple[np.ndarray, np.ndarray]:
    """The ice at this moment: how much of each point is ice (0..1), and how near it is to a cube's edge."""
    surface = y_at(SURFACE_ROW, ZG)
    body, edge = np.zeros(len(P)), np.zeros(len(P))
    for i, (dx, depth, size, cycles, phase) in enumerate(ICE_CUBES):
        u = P[:, 0] - (XG + dx + ICE_DRIFT * np.sin(s.phase(cycles - 2, 2.0 * phase)))
        v = P[:, 1] - (surface - depth + ICE_BOB * np.sin(s.phase(cycles, phase)))
        turn = np.radians(20.0 * i + ICE_TURN * np.sin(s.phase(cycles - 3, phase)))
        c, k = np.cos(turn), np.sin(turn)
        d = np.maximum(np.abs(c * u + k * v), np.abs(c * v - k * u)) - 0.5 * size   # < 0 inside the cube
        body = np.maximum(body, smoothstep(0.004, -0.004, d))
        edge = np.maximum(edge, np.exp(-(d / 0.005) ** 2) * (d < 0.004))
    return body, edge


def _caustic(P: np.ndarray, s: State) -> np.ndarray:
    """Streaks of gathered light on the table under the drink, 0..1, sliding as the liquid stirs."""
    x, z = P[:, 0] - XG, P[:, 2] - ZG
    a = np.sin(70.0 * x + 22.0 * z + s.phase(7)) * np.sin(31.0 * z - 14.0 * x - s.phase(5, 0.2))
    b = np.sin(44.0 * x - 37.0 * z + s.phase(4, 0.6))
    return np.clip(0.55 * a + 0.45 * b, 0.0, 1.0) ** 1.5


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
        self._slice_part = len(shapes) - 1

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

    def moving_shapes(self, s: State):
        """The straw: it rests on the bottom of the bowl and leans with the wind, stirring a little."""
        def at(p) -> np.ndarray:
            return np.array([x_at(p[0], ZG), y_at(p[1], ZG), ZG])

        gust, _ = s.wind(XG, H_TOP + 0.4, ZG)
        lean = STRAW_LEAN * (float(gust) - 0.6) + STRAW_SWING * np.sin(s.phase(STRAW_CYCLES))
        turn = rot_z(-lean)   # the wind blows to the right: the top of the straw goes with it
        foot = at(STRAW_FOOT)
        bend, tip = foot + turn @ (at(STRAW_BEND) - foot), foot + turn @ (at(STRAW_TIP) - foot)
        straw = Material(tuple(STRAW), casts_shadow=False, shadowed=0.0)
        return [Cylinder(foot, bend, 0.008, straw), Cylinder(bend, tip, 0.008, straw)]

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
        # What comes through the drink: orange, dim between the streaks and brighter than the light around
        # in them (the bowl gathers it).
        through = THROUGH_TINT * (THROUGH_DIM + (THROUGH_BRIGHT - THROUGH_DIM) * _caustic(P, s))[:, None]
        for light_dir, light_color in lighting.directional_lights(s):
            amount = np.clip(N @ light_dir, 0.0, None) ** config.GRAZING_POWER
            origins = P + N * lighting.BIAS
            # The roof: as if the table stood SHADOW_SHIFT further out, where the deck in view is, so
            # that the table goes into the roof's shade when the deck around it does.
            roof = lighting.occluded_directional(origins + (0.0, 0.0, SHADOW_SHIFT), light_dir, self._roof)
            drink = lighting.occluded_directional(origins, light_dir, self._liquid_shapes)
            seen = np.where(roof, 0.0, 1.0)[:, None] * np.ones(3)
            seen[drink & ~roof] = through[drink & ~roof]
            lost += light_color * (amount * lighting.dapple(P, light_dir, s))[:, None] * (1.0 - seen)
        lost *= _top(P)
        share = config.NIGHT_SHARE * s.stars
        if share > 0.0:
            lost = lost * (1.0 - share) + (lost @ _LUMA)[:, None] * np.asarray(config.NIGHT_TINT) * share
        frame.color[idx] = np.maximum(frame.color[idx] - lost, 0.0)
        # The glow on the table away from a low sun, and away from the lantern (see GLOW).
        wood = _top(P)
        low = float(smoothstep(32.0, 12.0, s.sun_elevation))
        if low > 0.0 and s.sun_color.max() > 0.0:
            frame.color[idx] += wood * self._glow(P, -s.sun_dir, s) * (s.sun_color * low)
        level = light_level(s)
        if level > 0.0:
            away = np.array([XG, 0.0, ZG]) - FLAME_REST
            reach = 1.0 / (1.0 + (np.linalg.norm(away) / LIGHT_RADIUS) ** 2)
            frame.color[idx] += wood * self._glow(P, away, s) * (LIGHT_COLOR * (level * reach * 1.6))

    @staticmethod
    def _glow(P: np.ndarray, away, s: State) -> np.ndarray:
        """Orange light on the table top, (n, 3): a streak from the glass's foot in the direction `away`
        (only its horizontal part counts), gathered into moving bright streaks like the true patch."""
        d = np.array([away[0], away[2]], dtype=float)
        d /= max(float(np.linalg.norm(d)), 1e-6)
        x, z = P[:, 0] - XG, P[:, 2] - ZG
        along, across = x * d[0] + z * d[1], -x * d[1] + z * d[0]
        shape = (np.exp(-((along - 0.9 * GLOW_LONG) / GLOW_LONG) ** 2 - (across / GLOW_WIDE) ** 2)
                 * smoothstep(-0.02, 0.05, along))
        return GLOW * THROUGH_TINT * (shape * (0.45 + 0.9 * _caustic(P, s)))[:, None]

    def _paint_liquid(self, s: State, frame: Frame) -> None:
        """Light scattered inside the liquid, the floating ice, a glint down the left of the bowl, bubbles."""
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
        base = _liquid(P)
        ice, edge = _ice(P, s)
        albedo = base + (ICE - base) * (0.75 * ice)[:, None] + (0.35 * edge)[:, None] * (1.0 - base)
        # The core lit the liquid without ice (the static albedo): turn that into the liquid with ice.
        frame.color[idx] *= np.where(ice[:, None] + edge[:, None] > 0.0, albedo / np.maximum(base, 0.004), 1.0)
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
        # Bubbles: bright specks rising from the bottom of the bowl to the surface, hidden behind the ice.
        y0, y1 = y_at(BOWL_ROW, ZG), y_at(SURFACE_ROW, ZG)
        half = np.maximum(_half(row), 1e-3)
        specks = np.zeros(idx.size)
        for i, (place, lives, phase) in enumerate(BUBBLES):
            age = (lives * s.t + phase) % 1.0
            x = XG + (place + 0.07 * np.sin(2.0 * np.pi * 3.0 * age + i)) * half * 0.8
            y = y0 + 0.02 + age * (y1 - y0 - 0.02)
            near = np.exp(-((P[:, 0] - x) ** 2 + (P[:, 1] - y) ** 2) / BUBBLE_R ** 2)
            specks += near * min(age / 0.08, 1.0) * min((1.0 - age) / 0.06, 1.0) * (0.6 + 0.4 * age)
        specks *= 1.0 - 0.8 * ice
        shine = glint + 0.9 * around * np.clip(specks, 0.0, 1.0)
        frame.color[idx] += inside + shine[:, None] * np.array([1.0, 0.9, 0.7])
