"""The shore: sand, the sea out to the horizon, the waves and the wash on the shoreline. Phase 4.

Geometry (three static shapes, in this order):

    berm   Box   the nearly level sand from under the deck out to RIDGE_Z
    face   Box   the beach face, sloping from the ridge down under the sea
    sea    Plane at SEA_LEVEL, out to the horizon

Everything that moves is done in `paint()`, on the shore's own pixels, as a function of the world
position of each pixel: the colour of the sea (a body colour by distance, lit by the light that
really falls there, plus the sky mirrored by Fresnel), the swell streaks, the breaking waves, the
wash running up the sand and the wet band it leaves. Nothing here casts a shadow, and shadows that
fall on the shore survive, because every colour is built from the light already in the frame.

Phase 6 adds what the sea mirrors besides the sky: the golden path under a low sun, the silver path
under the moon, the ferry's lights, a smudge under the sailboat, and the dark troughs between the
swells. The dashes of a path are the crests of the swell streaks, lit: see `_Field.streaks`.

The sea is a *diffuse white* plane on purpose, not `kind="water"`: lit by the core it then holds the
light that reaches the water (sun or moon with cast shadows, sky light, night grade), which is what
`paint()` needs and what `Frame` does not give otherwise. See NOTES, phase 4.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import numpy as np

from beach import config
from beach.camera import ASPECT, FOCAL
from beach.lighting import directional_lights, sky_gradient
from beach.noise import fbm, smoothstep, value_noise
from beach.shapes import Box, Plane, rot_x
from beach.types import BaseObject, Frame, Material, State

# --- Levels (for other objects too; these could move to config.py) ----------------------------------
# The sand is nearly level from the deck to a ridge and then slopes down into the sea. The palm's
# foot (z = 8.0, y = -0.13) and the shrubs' roots (z = 5.0 .. 5.2, y = -0.03 .. -0.10) lie on it.
RIDGE_Z = 8.0            # where the berm ends and the beach face begins
RIDGE_Y = -0.13          # height of the sand there
BERM_SLOPE = 0.02        # metres down per metre out to sea, from the deck to the ridge
FACE_SLOPE = 0.08        # the same on the beach face (4.6 degrees)
SEA_LEVEL = -0.50        # still water
SAND_LAMPLIT = 0.25      # share of the lantern's light the sand takes (Material.lamplit): cold in night.png
SEA_SHADOW = 0.2         # share of a cast shadow that shows on the water (Material.shadowed): on real
#                          water a shadow is faint, and the veranda's lay across the sea at 07:00
Z_WATER = RIDGE_Z + (RIDGE_Y - SEA_LEVEL) / FACE_SLOPE   # 12.625: where still water meets the sand


def sand_height(z):
    """Height of the sand at depth z (any x)."""
    z = np.asarray(z, dtype=float)
    return RIDGE_Y - np.where(z < RIDGE_Z, BERM_SLOPE, FACE_SLOPE) * (z - RIDGE_Z)


# --- The wash ---------------------------------------------------------------------------------------
# D = z - Z_WATER: metres out to sea from the still waterline (negative = up the sand).
WAVES = 12               # waves per loop (must be even: a wave lives two periods), 5 s each
RUNUP = 2.3              # metres the wash runs up the sand from the still waterline
WET_REACH = 2.6          # the sand stays wet up to here
BREAK_START = 5.5        # a crest first shows this far out
_TAU = np.linspace(0.0, 2.0, 81)   # a wave's life, in periods: approach, run-up, backwash


def _front(tau: np.ndarray) -> np.ndarray:
    """Position D of a wave's front edge through its life (tau in periods, 0..2)."""
    approach = BREAK_START * (1.0 - np.clip(tau / 1.25, 0.0, 1.0)) ** 1.25
    up = -RUNUP * np.sin(np.pi / 2 * np.clip((tau - 1.25) / 0.33, 0.0, 1.0))
    back = RUNUP * (1.0 - np.cos(np.pi / 2 * np.clip((tau - 1.58) / 0.42, 0.0, 1.0)))
    return np.where(tau < 1.25, approach, up + back)


_FRONT = _front(_TAU)
# Width of the foam behind the front, and how white it is, through the wave's life.
_WIDTH = np.interp(_TAU, [0.0, 0.6, 0.8, 1.0, 1.25, 1.58, 2.0], [0.25, 0.35, 1.0, 2.0, 3.0, 2.6, 1.6])
_FOAM = np.interp(_TAU, [0.0, 0.3, 0.6, 0.85, 1.58, 1.85, 2.0], [0.0, 0.6, 0.65, 1.0, 1.0, 0.55, 0.0])
_SHEET = np.interp(_TAU, [0.0, 1.15, 1.3, 1.9, 2.0], [0.0, 0.0, 1.0, 1.0, 0.0])   # water film on the sand

# --- Colours (linear) -------------------------------------------------------------------------------
# Solved as target / light, as for the veranda (NOTES, phase 2): at 15:00 level sand gets about
# (1.25, 1.28, 1.41), and the reference's sand, (251, 224, 196) to (253, 233, 201) sRGB, is above the
# tone map's knee in red. So the albedo is redder than config.SAND_COLOR.
SAND = np.array([1.00, 0.615, 0.385])
WET = np.array([0.54, 0.65, 0.70])        # wet sand keeps this share of the dry sand's colour
WET_MIRROR = 0.30                         # and mirrors this share of the sky
FOAM = np.array([0.93, 0.93, 0.95])
# The body colour of the sea: what the water gives back of the light on it, apart from the mirrored
# sky. Keyed by the row of the reference (per cent from the top) where it was fitted; see NOTES.
BODY = [
    (44.2, (0.000, 0.100, 0.160)),
    (45.3, (0.000, 0.190, 0.240)),
    (46.4, (0.000, 0.240, 0.290)),
    (47.5, (0.000, 0.270, 0.320)),
    (48.6, (0.005, 0.315, 0.365)),
    (50.0, (0.015, 0.370, 0.420)),
    (52.0, (0.030, 0.400, 0.435)),
    (53.5, (0.045, 0.430, 0.440)),
    (55.3, (0.060, 0.470, 0.400)),
    (56.4, (0.090, 0.515, 0.440)),
    (57.5, (0.150, 0.535, 0.380)),
    (58.6, (0.240, 0.550, 0.280)),
    (60.0, (0.330, 0.480, 0.270)),
    (63.5, (0.480, 0.550, 0.420)),
]
MIRROR_LOW, MIRROR_HIGH = 0.07, 0.60      # a rough sea mirrors the sky from just above the horizon ...
MIRROR_LOW_SHARE = 0.1                    # ... to high up: this share from low down, the rest from high
ROUGH = 0.12                              # keeps Fresnel under about 0.5 at the horizon
# By night the core's grade (config.NIGHT_TINT) leaves too much red for water: night.png's sea is
# (1, 30, 65) sRGB. The sea's body colour is graded with this tint instead.
SEA_NIGHT_TINT = np.array([0.12, 0.75, 1.5])
FOAM_NIGHT_TINT = np.array([0.55, 1.1, 2.4])    # foam under the moon: (77, 108, 167) in night.png
NIGHT_SAND = np.array([1.25, 0.86, 0.95])       # the graded sand is greener than night.png's (80, 78, 96)


# --- Reflections (phase 6; measured on sunset.png and night.png, see NOTES) -------------------------
# A path is a column of lit crests under its light. Everything is in screen terms, per cent of the
# image: it is centred on the light's column and its half-width grows with the rows below the horizon
# (PATH_HALF at PATH_BELOW), and is never less than PATH_RISE[0] + PATH_RISE[1] * the light's elevation
# in degrees: the sun on the horizon gives a path as narrow as its disc, the moon 9 degrees up a broad one.
PATH_BELOW = [0.0, 2.0, 5.0, 7.0, 16.0, 22.0]
PATH_HALF = [1.0, 2.2, 5.2, 6.6, 10.0, 12.5]
PATH_RISE = (0.8, 0.62)
PATH_EDGE = (1.25, 0.3)                   # share of the half-width where a path ends, and where it is full
PATH_ABOVE = (8.0, 8.0)                   # a light more than 8 degrees above a pixel's mirror ray fades out over 8 more
SUN_LOW = np.array([1.10, 0.43, 0.11])    # the path's colour with the sun on the horizon: (247, 172, 88) ...
SUN_HIGH = np.array([1.00, 0.95, 0.86])   # ... and high up, when the path is the glitter by the shore
HORIZON_RED = np.array([1.30, 0.90, 0.40])   # the gold right under the sun: (253, 166, 54) in sunset.png
GOLD_SHEEN = 0.55                         # the water between the dashes takes this much of the sun's colour ...
SHEEN = 0.55                              # ... this strongly, in the middle of the path
SILVER = np.array([0.46, 0.53, 0.69])     # a moonlit crest: (165, 177, 200) in night.png
MOON_FULL = 0.288                         # the moon's light at its brightest (clock: 0.32 * 0.90)
SILVER_SHEEN = np.array([0.04, 0.10, 0.21])
SILVER_SHEEN_SHARE = 0.4
WET_PATH = 0.8                            # share of a path that the wet sand mirrors (it is a mirror in the references)
FOAM_PATH = 0.75                          # and how much of it colours the foam
FERRY_GLOW = 0.24                         # the ferry's streak: boats.WINDOW * FERRY_TINT * window_level * this
FERRY_TINT = np.array([1.0, 0.80, 0.60])  # (179, 139, 81) under the hull in night.png
FERRY_HALF, FERRY_REACH = 3.6, 8.0        # per cent of the width; rows (per cent) in which it fades to 1/e
FERRY_DEEP = np.array([1.0, 0.72, 0.80])  # the streak reddens away from the hull: (120, 80, 70)
SAIL_SMUDGE, SAIL_HALF, SAIL_REACH = 0.3, 1.0, 1.2
# Troughs: the near side of a swell tilts toward the camera and mirrors the dark high sky. With the
# light low, sunset.png has dark teal bands, (65, 101, 114) between (102, 114, 138).
TROUGH = np.array([0.45, 0.80, 0.70])     # what a trough keeps of the water's colour
TROUGH_AT, TROUGH_WIDTH = 0.28, 2.0       # spacings in front of its crest; width in crest thicknesses
# Around sunset the far sea loses some blue, (102, 88, 126) where the render had (102, 94, 141), and the
# sea nearer the shore is warmer and lighter, (105, 108, 135) for (88, 101, 141). Fitted per row as
# reference / render on the medians beside the path (NOTES, phase 6): tints by rows under the horizon.
EVENING_UNDER = [0.0, 2.0, 3.8, 6.0, 10.0, 13.0, 16.0]
EVENING = np.array([(0.97, 0.86, 0.80), (0.95, 0.88, 0.83), (1.04, 1.02, 0.90), (1.40, 1.17, 0.92),
                    (1.50, 1.25, 0.97), (1.20, 1.20, 1.05), (1.55, 1.40, 1.15)])
# night.png's sea is (2, 29, 67) at the horizon and (2, 39, 80) half way down; with SEA_NIGHT_TINT alone
# the render had (5, 29, 52) and (9, 42, 65). On the whole of the sea's colour, mirrored sky included:
NIGHT_SEA = np.array([0.25, 0.88, 1.55])

_LUMA = np.array([0.2126, 0.7152, 0.0722])
_ROW = 2.0 / config.HEIGHT                # one pixel row, in the units of 1 - 2 * (row / height)


def _sand_tone(x: np.ndarray, z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """-> (tone, height). Broad patches of tone, and the relief: dimples and low ripples (metres)."""
    tone = 0.94 + 0.12 * fbm(x * 0.7 + 3.0, z * 0.7, 2, seed=1)
    dimple = smoothstep(0.56, 0.78, value_noise(x / 0.22 + 5.0, z / 0.30, 6))
    ripple = fbm(x / 0.9, z / 0.28 + 7.0, 2, seed=4)
    return tone * (1.0 - 0.28 * dimple), -0.06 * dimple + 0.035 * ripple


def _sand(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
    return SAND * _sand_tone(P[:, 0], P[:, 2])[0][:, None]


def _shapes() -> list:
    sand = Material(_sand, casts_shadow=False, lamplit=SAND_LAMPLIT)
    pivot = np.array([0.0, RIDGE_Y, RIDGE_Z])
    return [
        Box(pivot + (-60.0, -2.0, -4.6), pivot + (60.0, 0.0, 0.0), sand,
            rot=rot_x(np.degrees(np.arctan(BERM_SLOPE))), pivot=pivot),
        Box(pivot + (-60.0, -2.0, 0.0), pivot + (60.0, 0.0, 40.0), sand,
            rot=rot_x(np.degrees(np.arctan(FACE_SLOPE))), pivot=pivot),
        # White and diffuse: after the core's light, these pixels hold the light on the water.
        Plane((0.0, SEA_LEVEL, 0.0), (0.0, 1.0, 0.0),
              Material((1.0, 1.0, 1.0), casts_shadow=False, shadowed=SEA_SHADOW, lamplit=0.0)),
    ]


@dataclass
class _Source:
    """Something the sea mirrors besides the sky (phase 6). Columns and widths are per cent of the image."""

    centre: float                          # the column it stands over
    level: float                           # 0..1: how much of it there is this frame
    color: Optional[np.ndarray]            # a lit crest (linear); None = a pale smudge of the light on the water
    sheen: Optional[np.ndarray]            # the water between the crests goes toward this colour ...
    sheen_share: float                     # ... by this much in the middle of the column
    half: float = 0.0                      # least half-width; it grows toward the shore as PATH_HALF says
    fixed: Optional[float] = None          # or: a half-width that does not grow
    elevation: Optional[float] = None      # degrees above the horizon, for a light in the sky
    reach: Optional[float] = None          # rows (per cent) below the horizon in which it fades to 1/e
    far: Optional[np.ndarray] = None       # tint of the dashes at the horizon ...
    near: Optional[np.ndarray] = None      # ... and toward the shore
    adds: bool = False                     # True: only ever brightens the water
    wet: bool = True                       # the wet sand and the foam mirror it too


class _Field:
    """Everything about the shore's pixels that never changes, computed once per camera.

    All arrays have one entry per pixel of the image, so a frame picks its own pixels by index.
    """

    def __init__(self, cam):
        n = cam.n
        depth, part = np.full(n, np.inf), np.full(n, -1)
        for i, shape in enumerate(_shapes()):
            t = shape.intersect(cam.eye, cam.dirs).t
            closer = t < depth
            depth[closer], part[closer] = t[closer], i
        P = cam.eye + cam.dirs * np.where(np.isfinite(depth), depth, 0.0)[:, None]
        x, z = P[:, 0], P[:, 2]
        self.sea = part == 2
        self.x, self.D = x, z - Z_WATER
        # Screen terms, for the reflections: column and rows below the horizon in per cent of the image,
        # and how far below the horizontal each pixel looks (= how high its mirror ray points), in degrees.
        pixel = np.arange(n)
        self.col = (pixel % cam.width + 0.5) / cam.width * 100.0
        self.under = np.maximum((pixel // cam.width + 0.5) / cam.height * 100.0 - 100.0 * config.HORIZON_FRAC, 0.0)
        self.spread = np.interp(self.under, PATH_BELOW, PATH_HALF)
        self.dip = np.degrees(np.arcsin(np.clip(-cam.dirs[:, 1], 0.0, 1.0)))
        self.evening = np.stack([np.interp(self.under, EVENING_UNDER, EVENING[:, c]) for c in range(3)], axis=1)
        # Depth covered by one pixel row at this pixel: every moving edge is at least this soft.
        self.row = z * z * _ROW / np.maximum((cam.eye[1] - P[:, 1]) * FOCAL * ASPECT, 1e-6)
        self.soft = np.maximum(0.14, 0.7 * self.row)

        # Sand: albedo (for dividing the light out), and the relief's slopes for the sun to rake.
        tone, _ = _sand_tone(x, z)
        self.albedo = np.where(self.sea[:, None], 1.0, SAND * tone[:, None])
        self.albedo_luma = self.albedo @ _LUMA
        e = 0.04
        fade = np.clip(0.25 / np.maximum(self.row, 1e-6), 0.0, 1.0)   # no relief finer than a pixel row
        self.slope_x = (_sand_tone(x + e, z)[1] - _sand_tone(x - e, z)[1]) / (2 * e) * fade
        self.slope_z = (_sand_tone(x, z + e)[1] - _sand_tone(x, z - e)[1]) / (2 * e) * fade
        # The wet band's upper edge wanders along the shore, and the wash runs further where it does.
        wander = np.clip(2.6 * (fbm(x / 2.2, x * 0.0 + 1.5, 2, seed=3) - 0.5), -0.6, 0.6)
        self.wet = smoothstep(-0.45, 0.45, (self.D + WET_REACH + wander) / np.maximum(self.soft, 0.3))
        self.runup = 1.0 + 0.9 * wander / RUNUP

        # Sea: body colour, Fresnel, the two directions in which the rough surface mirrors the sky.
        percent = 100.0 * config.HORIZON_FRAC + 50.0 * (cam.eye[1] - SEA_LEVEL) * FOCAL * ASPECT / np.maximum(z, 1.0)
        keys = np.array([p for p, _ in BODY])
        table = np.array([c for _, c in BODY]) ** (1 / 2.2)   # interpolate gamma-encoded
        self.body = np.stack([np.interp(percent, keys, table[:, i]) for i in range(3)], axis=1) ** 2.2
        self.body_luma = self.body @ _LUMA
        down = np.abs(cam.dirs[:, 1])
        self.fresnel = 0.02 + 0.98 * (1.0 - np.minimum(down + ROUGH, 1.0)) ** 5
        self.mirror_low = _lifted(cam.dirs, MIRROR_LOW)
        self.mirror_high = _lifted(cam.dirs, MIRROR_HIGH)

        # Swell streaks live in screen-like coordinates, so that they are never finer than a pixel:
        # v = sqrt(rows below the horizon, in per cent), azimuth = x / z.
        below = np.maximum(percent - 100.0 * config.HORIZON_FRAC, 1e-3)
        azimuth = x / np.maximum(z, 1.0)
        v = np.sqrt(below)
        row_percent = 100.0 / cam.height
        self.streaks = []
        for spacing, cycles, seed in ((0.62, 12, 0), (0.41, 18, 2)):
            rows = 2.0 * v * spacing / row_percent                 # rows between two crests here
            sigma = np.maximum(0.75, 0.11 * rows)                   # a crest is at least this thick
            patch = value_noise(azimuth * 5.0 + 3.0 * seed, v / spacing * 0.45 + 7.0 * seed, seed)
            amount = smoothstep(0.5, 0.78, patch) * np.clip(0.11 * rows / sigma, 0.0, 1.0) ** 1.5
            amount *= smoothstep(-0.5, 2.5, self.D)                 # none in the wash
            warp = 1.3 * value_noise(azimuth * 2.2 + seed, v * 0.8 + 5.0, seed + 1)
            coord = v / spacing + warp
            # Phase 6. Where a light is mirrored, every crest of this set is lit, not only those in the
            # patchwork above. `grain` breaks a lit crest into dashes one row high and 2 to 4 pixels long
            # (longer toward the shore): a fixed pattern that the crest moves through. `fine` is how much of
            # that breaking there is: none close to the horizon, where the crests crowd together and the
            # path is solid, as in the references.
            cell = (self.col - 50.0) * cam.width / 100.0 / (1.5 + 0.06 * self.under)
            grain = value_noise(cell + 31.0 * seed, self.under / row_percent * 0.9 + 11.0 * seed + 3.0, seed + 3)
            fine = np.clip((rows - 2.0) / 3.0, 0.0, 1.0)
            # Troughs show in broader patches than the pale crests do.
            hollow = smoothstep(0.5, 0.72, patch) * np.clip(0.11 * rows / sigma, 0.0, 1.0) ** 1.5
            hollow *= smoothstep(-0.5, 2.5, self.D)
            self.streaks.append((coord, rows, sigma, amount, cycles, grain, fine, hollow))

        # Sparkles: a fixed sprinkle of sea pixels, each with its own rhythm.
        rng = np.random.default_rng(4)
        chosen = self.sea & (rng.random(n) < 0.014) & (below > 1.5) & (self.D > 2.0)
        self.spark = np.flatnonzero(chosen)
        self.spark_azimuth = np.arctan2(x, z)[self.spark]
        self.spark_cycles = rng.integers(24, 60, self.spark.size)
        self.spark_offset = rng.random(self.spark.size)

        # The wash: where the wave arrives late or early along the shore, and the lace of the foam.
        self.lag = 0.9 * (fbm(x / 7.0 + 11.0, x * 0.0 + 0.5, 2, seed=2) - 0.5)
        self.lace = value_noise(x / 0.42, z / 0.85 + 13.0, 7)
        self.near = np.flatnonzero((part >= 0) & (self.D > -WET_REACH - 1.2) & (self.D < BREAK_START + 3.0))
        self.is_near = np.zeros(n, bool)
        self.is_near[self.near] = True


def _lifted(dirs: np.ndarray, lift: float) -> np.ndarray:
    """The mirror image of each view direction in still water, tilted up by `lift` (rough water)."""
    out = dirs.copy()
    out[:, 1] = np.abs(out[:, 1]) + lift
    return out / np.linalg.norm(out, axis=1, keepdims=True)


class Shore(BaseObject):
    name = "shore"

    def __init__(self):
        self._fields: dict = {}

    def static_shapes(self):
        return _shapes()

    def paint(self, s: State, frame: Frame) -> None:
        cam = frame.camera
        key = (cam.width, cam.height, tuple(cam.eye), cam.focal, cam.shift_y)
        f = self._fields.get(key)
        if f is None:
            f = self._fields[key] = _Field(cam)
        ids = np.flatnonzero(frame.mask(self.name))
        if ids.size == 0:
            return
        share = config.NIGHT_SHARE * s.stars
        tint = np.asarray(config.NIGHT_TINT) * share

        def grade(albedo: np.ndarray, luma, tint: np.ndarray = tint) -> np.ndarray:
            """What the core's night grade makes of an albedo (the light taken as grey)."""
            return albedo * (1.0 - share) + np.multiply.outer(luma, tint)

        lit = frame.color[ids]
        light = lit / np.maximum(grade(f.albedo[ids], f.albedo_luma[ids]), 1e-6)   # the light on each pixel
        sea = f.sea[ids]
        low = sky_gradient(f.mirror_low[ids], s)
        mirror = MIRROR_LOW_SHARE * low + (1.0 - MIRROR_LOW_SHARE) * sky_gradient(f.mirror_high[ids], s)
        out = lit.copy()

        # --- The sea: body colour under the light, the sky mirrored by Fresnel, streaks, sparkles ---
        i = ids[sea]
        fresnel = f.fresnel[i][:, None]
        deep = grade(f.body[i], f.body_luma[i], SEA_NIGHT_TINT * share)
        water = deep * light[sea] * (1.0 - fresnel) + mirror[sea] * fresnel
        sources = self._sources(s, frame)
        streak, trough, crests = np.zeros(i.size), np.zeros(i.size), []
        for coord, rows, sigma, amount, cycles, grain, fine, hollow in f.streaks:
            off = (coord[i] - cycles * s.t) % 1.0 - 0.5              # cycles from the nearest crest
            thick = rows[i] / sigma[i]
            crest = np.exp(-(off * thick) ** 2)
            streak += amount[i] * crest
            trough += hollow[i] * np.exp(-(np.sin(np.pi * (off - TROUGH_AT)) * thick / (np.pi * TROUGH_WIDTH)) ** 2)
            if sources:
                crests.append((crest, grain[i], fine[i]))            # the crests a mirrored light catches
        # With the light low the troughs go dark and teal; around sunset the far sea loses some blue.
        low_light = float(smoothstep(30.0, 10.0, s.sun_elevation))
        if low_light > 0.0:
            water *= 1.0 - (low_light * np.clip(trough, 0.0, 1.0))[:, None] * (1.0 - TROUGH)
        evening = float(smoothstep(12.0, 4.0, s.sun_elevation) * smoothstep(-8.0, -2.0, s.sun_elevation))
        if evening > 0.0 and s.hour >= 12.0:
            water *= 1.0 + evening * (f.evening[i] - 1.0)
        pale = 0.55 * low[sea] + 0.3 * grade(FOAM, FOAM @ _LUMA) * light[sea]
        water += np.clip(streak, 0.0, 1.0)[:, None] * 0.6 * (pale - water)
        if share > 0.0:
            water *= 1.0 + s.stars * (NIGHT_SEA - 1.0)
        for src in sources:
            self._mirror(water, i, crests, f, src, light[sea])
        out[sea] = water

        # --- The sand: the relief raked by the sun or the moon; the wet band mirrors the sky --------
        j = ids[~sea]
        rake, strength = np.zeros(3), 0.0
        for light_dir, light_color in directional_lights(s):
            power = float(light_color.max()) * max(float(light_dir[1]), 0.0) ** config.GRAZING_POWER
            rake += power * light_dir / max(float(light_dir[1]), 0.25)
            strength += power
        if strength > 0.0:
            direct = strength / (strength + float(s.ambient_sky.max()))   # share of the light that is direct
            tilt = -(f.slope_x[j] * rake[0] + f.slope_z[j] * rake[2]) / strength
            relief = 1.0 + direct * np.clip(tilt, -0.75, 0.45) * (1.0 - f.wet[j])
            out[~sea] *= relief[:, None]
        if share > 0.0:
            out[~sea] *= 1.0 + s.stars * (NIGHT_SAND - 1.0)
        wet = f.wet[j][:, None]
        out[~sea] = out[~sea] * (1.0 - wet) + (out[~sea] * WET + WET_MIRROR * mirror[~sea]) * wet
        if any(src.wet for src in sources):   # the wet band is a mirror: it takes a share of the paths,
            ripple = 0.45 + 0.55 * smoothstep(0.35, 0.6, f.streaks[0][5][j])   # broken by the sand's ripples (fixed)
            for src in sources:
                if src.wet:
                    sand = out[~sea]
                    glow = self._column(f, j, src) * ripple * WET_PATH
                    out[~sea] = sand + (glow[:, None] * wet) * (src.color - sand)

        # --- The waves: two alive at any time, half a life apart ------------------------------------
        near = f.is_near[ids]
        k = ids[near]
        D, soft, x = f.D[k], f.soft[k], f.x[k]
        # Scallops: rounded tongues up the beach with cusps between, sliding along the shore.
        scallop = (0.95 * np.abs(np.sin(np.pi * x / 3.4 + 0.5 * s.phase(2)))
                   + 0.55 * np.abs(np.sin(np.pi * x / 1.9 - 0.5 * s.phase(4) + 1.3)) - 0.85)
        foam, sheet = np.zeros(k.size), np.zeros(k.size)
        for wave in (0.0, 1.0):
            tau = (WAVES * s.t - f.lag[k] + wave) % 2.0
            front = np.interp(tau, _TAU, _FRONT)
            front = np.where(front < 0.0, front * f.runup[k], front)
            behind = D - front + scallop * np.clip(1.0 - front / 4.0, 0.25, 1.0)   # metres behind the front
            width = np.interp(tau, _TAU, _WIDTH)
            lead = smoothstep(-1.0, 1.0, behind / soft)
            tail = np.clip(behind / (width + soft), 0.0, 1.5)
            body = np.clip(2.6 * (1.0 - tail) - 1.1 * f.lace[k] * tail, 0.0, 1.0)
            thin = np.clip((width + 0.2) / np.maximum(soft * 1.6, 1e-6), 0.0, 1.0)   # a far crest is under a pixel
            foam = np.maximum(foam, np.interp(tau, _TAU, _FOAM) * lead * body * thin)
            sheet = np.maximum(sheet, np.interp(tau, _TAU, _SHEET) * lead * (D < 0.3))
        # Lace left floating in the shallows between two waves.
        left = 0.3 * smoothstep(0.62, 0.8, f.lace[k]) * smoothstep(-0.3, 0.6, D) * smoothstep(3.5, 1.2, D)
        foam = np.maximum(foam, left)
        col = out[near]
        # Water film on the sand behind the front: darker and glossier than the wet band.
        film = (sheet * ~f.sea[k])[:, None]
        col = col * (1.0 - 0.25 * film) + 0.3 * film * mirror[near]
        white = grade(FOAM, FOAM @ _LUMA, FOAM_NIGHT_TINT * share) * light[near]
        col += foam[:, None] * (white - col)
        for src in sources:   # foam in a path is lit by it: (245, 173, 112) in sunset.png
            if src.wet:
                col += (self._column(f, k, src) * foam * FOAM_PATH)[:, None] * (src.color - col)
        out[near] = col

        frame.color[ids] = out
        self._sparkle(s, frame, f)

    @staticmethod
    def _sources(s: State, frame: Frame) -> list[_Source]:
        """What the sea mirrors this frame besides the sky: sun, moon, the ferry's lights, the sailboat."""
        cam, out = frame.camera, []

        def column(point: np.ndarray) -> float:
            px, _, depth = cam.project(point)
            return float(px[0]) / cam.width * 100.0 if depth[0] > 0.0 else -1e3

        # The sun: only in front of the camera, gone when its disc is under, and above 20 to 38 degrees
        # it is no path any more but the sparkle (`_sparkle`).
        el = s.sun_elevation
        level = float(smoothstep(-2.5, 0.5, el) * smoothstep(0.0, 0.3, s.sun_dir[2]) * smoothstep(38.0, 20.0, el))
        if level > 0.0:
            hue = SUN_LOW + (SUN_HIGH - SUN_LOW) * float(smoothstep(2.0, 30.0, el))
            out.append(_Source(column(cam.eye + s.sun_dir * 1e7), level, hue, hue * GOLD_SHEEN, SHEEN,
                               half=PATH_RISE[0] + PATH_RISE[1] * max(el, 0.0), elevation=el, far=HORIZON_RED))
        level = float(np.clip(s.moon_color.max() / MOON_FULL, 0.0, 1.0) * smoothstep(0.0, 0.3, s.moon_dir[2]))
        if level > 0.0:
            el = s.moon_elevation
            out.append(_Source(column(cam.eye + s.moon_dir * 1e7), level, SILVER, SILVER_SHEEN, SILVER_SHEEN_SHARE,
                               half=PATH_RISE[0] + PATH_RISE[1] * max(el, 0.0), elevation=el))
        if "boats" in frame.names:
            # Imported here and not at the top of the file: boats.py imports this module.
            from beach.objects import boats
            at = boats.Boats.ferry(s)
            if at is not None:
                glow = boats.WINDOW * FERRY_TINT * (boats.window_level(s) * FERRY_GLOW)
                out.append(_Source(column(at), 1.0, glow, glow * 0.35, 0.5, fixed=FERRY_HALF, reach=FERRY_REACH,
                                   near=FERRY_DEEP, adds=True, wet=False))
            at = boats.Boats.sailboat(s)
            if at is not None:
                out.append(_Source(column(at), SAIL_SMUDGE, None, None, 0.0, fixed=SAIL_HALF, reach=SAIL_REACH,
                                   wet=False))
        return out

    @staticmethod
    def _column(f: _Field, idx: np.ndarray, src: _Source) -> np.ndarray:
        """How far inside the source's column each pixel is: `level` in its middle, 0 at its edge and beyond."""
        half = src.fixed if src.fixed is not None else np.maximum(src.half, f.spread[idx])
        inside = smoothstep(PATH_EDGE[0], PATH_EDGE[1], np.abs(f.col[idx] - src.centre) / half) * src.level
        if src.elevation is not None:   # a high light is mirrored only by the water close to the camera
            above = np.maximum(src.elevation - f.dip[idx] - PATH_ABOVE[0], 0.0)
            inside = inside * np.exp(-(above / PATH_ABOVE[1]) ** 2)
        if src.reach is not None:
            inside = inside * np.exp(-f.under[idx] / src.reach)
        return inside

    def _mirror(self, water: np.ndarray, i: np.ndarray, crests: list, f: _Field, src: _Source,
                light: np.ndarray) -> None:
        """Add one source's reflection to the sea's colours `water` (pixels i), in place.

        crests: per set of swell streaks, (how much of a crest each pixel is, its grain, how fine the
        breaking is there); light: the light on each pixel.
        """
        inside = self._column(f, i, src)
        on = np.flatnonzero(inside > 1e-4)
        if on.size == 0:
            return
        inside, under, col = inside[on], f.under[i[on]], water[on]
        if src.color is None:                 # the sailboat: a pale smudge of its sails, no dashes
            col += inside[:, None] * np.maximum(FOAM * light[on] - col, 0.0)
            water[on] = col
            return
        color = np.broadcast_to(src.color, col.shape)
        if src.far is not None:
            color = color * (1.0 + (src.far - 1.0) * smoothstep(5.0, 0.0, under)[:, None])
        if src.near is not None:
            color = color * (1.0 + (src.near - 1.0) * smoothstep(0.0, 6.0, under)[:, None])
        # A crest is lit where it rises above a threshold that is low in the middle of the column and
        # high at its edge, and where the grain lets it: dense bright dashes inside, a few dim crest tops
        # at the sides.
        middle = np.minimum(inside / src.level, 1.0)
        dashes = np.zeros(on.size)
        for crest, grain, fine in crests:
            gap = 0.7 - 0.3 * middle
            whole = 1.0 - fine[on] * (1.0 - smoothstep(gap, gap + 0.1, grain[on]))
            dashes = np.maximum(dashes, smoothstep(0.0, 0.45, crest[on] - (0.9 - 0.85 * middle)) * whole)
        dashes = (dashes * (0.5 + 0.5 * middle) * np.minimum(inside * 4.0, 1.0) * src.level)[:, None]
        sheen = (inside * middle * middle * src.sheen_share)[:, None]
        if src.adds:      # a small light on the water: it only ever brightens
            col += sheen * np.maximum(src.sheen - col, 0.0)
            col += dashes * np.maximum(color - col, 0.0)
        else:             # the sun and the moon take the water's own colour away: gold has no blue in it
            col += sheen * (src.sheen - col)
            col += dashes * (color - col)
        water[on] = col

    def _sparkle(self, s: State, frame: Frame, f: _Field) -> None:
        """Points of sunlight on the sea toward the sun, by day only (the paths are phase 6)."""
        power = float(smoothstep(8.0, 22.0, s.sun_elevation) * smoothstep(0.0, 0.3, s.sun_dir[2]))
        if power <= 0.0 or f.spark.size == 0:
            return
        own = frame.obj[f.spark] == frame.names.index(self.name)
        toward = np.exp(-((f.spark_azimuth - np.arctan2(s.sun_dir[0], s.sun_dir[2])) / 0.35) ** 2)
        blink = np.clip(np.sin(2 * np.pi * (f.spark_cycles * s.t + f.spark_offset)), 0.0, 1.0) ** 6
        amount = power * toward * blink * own
        frame.color[f.spark] += s.sun_color * (0.6 * amount)[:, None]
