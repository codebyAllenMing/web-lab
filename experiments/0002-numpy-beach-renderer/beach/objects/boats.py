"""The sailboat that crosses by day and the cruise ship that lies at anchor through the night. Phase 5.

Both are drawn in `paint()`, not cast as shapes. On screen the sailboat is 6 x 8 pixels and the
ship 30 x 10, with window rows about a pixel high, and both move a fraction of a pixel per frame:
cast with one ray per pixel they would crawl and their windows would blink. Each boat is a small
picture in its own metres (`_sailboat`, `_ferry`: colour and coverage at a point), sampled 4 x 4
times per pixel at the boat's exact place and blended by coverage over the sea and the sky. Pixels
whose surface is nearer than the boat (posts, palm, shrubs, the lantern) are left alone, so the
boats pass behind them; glass is composited afterwards and so lies over them.

The sailboat's course is straight and steady in scene time. The ship ("ferry" in the names, from the
script) was first a 13 x 5 pixel ferry crossing right to left from dusk to 22:45; the user could not
tell what it was, and it could not be where both `sunset.png` and `night.png` have it, at 30 % of the
width. Now it is a small cruise ship, nearer and so larger: it comes in from the left at dusk, drops
anchor at 30 %, lies there lit all night and sails out to the right in the morning. Its place is
eased in loop time, not scene time, so it moves evenly on screen although the night is compressed.
`Boats.sailboat(s)` / `Boats.ferry(s)` give the hull's place for whoever needs it (the reflections).
"""

from __future__ import annotations

from typing import Callable, Optional

import numpy as np

from beach import clock, config, lighting
from beach.camera import FOCAL, x_at
from beach.noise import smoothstep
from beach.objects.shore import SEA_LEVEL
from beach.types import BaseObject, Frame, State

SAMPLES = 4   # per pixel, each way

# --- Courses: x in per cent of the image width = START - TRAVEL * progress --------------------------------
# Sailboat (12:30-16:30): 28.3 % at 15:00 (progress 0.625, as in afternoon.png). It starts hidden behind
# the right post (93.15 .. 97.5 %; the boat is 2.2 % long), sails south (right to left), passes behind
# the palm's trunk and leaves by the left edge of the frame: -11.9 % at progress 1.
SAIL_Z = 600.0
SAIL_START, SAIL_TRAVEL = 95.3, 107.2
# The ship: x in per cent of the width against loop time. Off the left edge at 17:45, at anchor by
# 18:30 (so it is there in the sunset of sunset.png at 18:36), swinging a little at anchor until
# 05:30, off the right edge by 09:30. It is 46 m long, 9.5 % of the width at this distance.
FERRY_Z = 420.0
FERRY_IN, FERRY_ANCHOR, FERRY_SWING, FERRY_OUT = -6.0, 30.0, 0.8, 106.0
_T_IN, _T_ANCHOR = clock.t_at_hour(17.75), clock.t_at_hour(18.5)
_T_UP, _T_OUT = clock.t_at_hour(5.5), clock.t_at_hour(9.5) + 1.0   # loop time counted on from _T_IN
# Smoke from the funnel: puffs that rise, spread and thin out. Each lives 1 / SMOKE_PUFFS of a loop (2.5 s)
# and there are SMOKE_ALIVE of them at a time. At anchor it is thin and leans downwind (to the right,
# toward the bow); under way it is thicker and trails astern.
SMOKE_PUFFS, SMOKE_ALIVE = 24, 7
SMOKE = np.array([0.50, 0.50, 0.54])
SMOKE_RISE, SMOKE_DRIFT, SMOKE_TRAIL = 13.0, 7.0, 15.0   # metres over a puff's life
_FULL_SPEED = 150.0                                      # per cent of the width per loop: smoke trails fully

# --- Colours (linear albedo) ---------------------------------------------------------------------------------
SAIL = np.array([0.97, 0.97, 0.97])
SAIL_THROUGH = 0.85                      # share of the sun that comes through the cloth
SAIL_HULL = np.array([1.00, 0.88, 0.90])
HULL_THROUGH = 0.6                       # stands for the sunlit deck and cabin seen over the gunwale
FERRY_WHITE = np.array([0.90, 0.90, 0.92])
FERRY_FUNNEL = np.array([0.55, 0.12, 0.06])
WINDOW = np.array([1.0, 0.76, 0.38])     # lit windows; times the level below
WINDOW_DAY, WINDOW_NIGHT = 0.30, 1.9
SPILL = 0.16                             # share of the window light that falls on the ferry's own walls

_LUMA = np.array([0.2126, 0.7152, 0.0722])


def _lit(albedo: np.ndarray, s: State, through: float = 0.0) -> np.ndarray:
    """A surface facing the camera (normal -z) under this frame's light, as the core would light it:
    sky and ground light, sun or moon on its face or through it from behind, the night grade."""
    N = np.array([[0.0, 0.0, -1.0]])
    light = lighting.ambient(N, s)[0]
    for light_dir, light_color in lighting.directional_lights(s):
        ndl = float(N[0] @ light_dir)
        amount = max(ndl, 0.0) ** config.GRAZING_POWER + max(-ndl, 0.0) ** config.GRAZING_POWER * through
        light = light + light_color * amount
    out = albedo * light
    share = config.NIGHT_SHARE * s.stars
    return out * (1.0 - share) + (out @ _LUMA) * np.asarray(config.NIGHT_TINT) * share


def _triangle(u, v, a, b, c) -> np.ndarray:
    """Points inside the triangle a, b, c."""
    def side(p, q):
        return (u - p[0]) * (q[1] - p[1]) - (v - p[1]) * (q[0] - p[0])
    d0, d1, d2 = side(a, b), side(b, c), side(c, a)
    return ((d0 >= 0) & (d1 >= 0) & (d2 >= 0)) | ((d0 <= 0) & (d1 <= 0) & (d2 <= 0))


def _sailboat(u: np.ndarray, v: np.ndarray, s: State) -> tuple[np.ndarray, np.ndarray]:
    """u: metres toward the bow from midships, v: metres above the waterline -> colour, coverage."""
    main = _triangle(u, v, (-0.5, 2.4), (-0.5, 16.2), (-6.4, 2.6))
    jib = _triangle(u, v, (-0.1, 14.8), (6.7, 2.0), (-0.1, 2.3))
    mast = (np.abs(u + 0.3) < 0.14) & (v > 1.5) & (v < 16.6)
    hull = (v >= 0.0) & (v < 1.9) & (u > -6.6) & (u < 7.2 - 1.3 * (1.0 - v / 1.9))
    cloth = _lit(SAIL, s, SAIL_THROUGH)
    color = np.zeros(u.shape + (3,))
    color[main] = cloth
    color[jib] = cloth * np.array([0.90, 0.93, 0.97])   # the jib is a little in the mainsail's shade
    color[mast] = _lit(np.array([0.35, 0.3, 0.25]), s)
    color[hull] = _lit(SAIL_HULL, s, HULL_THROUGH)
    return color, (main | jib | mast | hull).astype(float)


def window_level(s: State) -> float:
    """How bright the ferry's windows are: faint while the sun is up, full when it is dark."""
    return WINDOW_DAY + (WINDOW_NIGHT - WINDOW_DAY) * float(smoothstep(8.0, -6.0, s.sun_elevation))


def _ferry_x(loop_t: float) -> Optional[float]:
    """The ship's place in per cent of the width at loop position loop_t, or None when it is not out."""
    t = loop_t if loop_t >= _T_IN else loop_t + 1.0
    if t >= _T_OUT:
        return None
    if t < _T_ANCHOR:    # coming in, slowing down to a stop
        k = (t - _T_IN) / (_T_ANCHOR - _T_IN)
        return FERRY_IN + (FERRY_ANCHOR - FERRY_IN) * (1.0 - (1.0 - k) ** 2)
    if t < _T_UP:        # at anchor, swinging slowly round
        return FERRY_ANCHOR + FERRY_SWING * (t - _T_ANCHOR) / (_T_UP - _T_ANCHOR)
    return FERRY_ANCHOR + FERRY_SWING + (FERRY_OUT - FERRY_ANCHOR - FERRY_SWING) * (   # away, gathering speed
        (t - _T_UP) / (_T_OUT - _T_UP)) ** 2


def _ferry_speed(loop_t: float) -> float:
    """Per cent of the width per loop, positive to the right; 0 when it is not out."""
    a, b = _ferry_x(loop_t), _ferry_x((loop_t + 1e-4) % 1.0)
    return 0.0 if a is None or b is None else (b - a) / 1e-4


def _near(u, v, a, b, width: float) -> np.ndarray:
    """Points within `width` of the segment a-b."""
    ax, ay, bx, by = a[0], a[1], b[0], b[1]
    k = np.clip(((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0.0, 1.0)
    return np.hypot(u - ax - k * (bx - ax), v - ay - k * (by - ay)) < width


def _ferry(u: np.ndarray, v: np.ndarray, s: State) -> tuple[np.ndarray, np.ndarray]:
    """A small cruise ship, 46 m long and 16 m high. u: metres toward the bow, v: above the waterline.

    A raked bow, three decks each shorter than the one below and stepped back at the stern, a row of
    lit windows on each, the bridge forward, a raked funnel aft, a mast, and a string of lights from
    the bow over the mast to the stern.
    """
    hull = (v >= 0.0) & (v < 3.8) & (u > -23.0 + 0.4 * (3.8 - v)) & (u < 19.0 + 4.0 * v / 3.8)
    deck1 = (v >= 3.8) & (v < 6.3) & (u > -20.5) & (u < 16.5)
    deck2 = (v >= 6.3) & (v < 8.7) & (u > -17.5) & (u < 13.5)
    deck3 = (v >= 8.7) & (v < 10.9) & (u > -13.5) & (u < 10.5)
    bridge = (v >= 10.9) & (v < 12.6) & (u > 4.0) & (u < 10.0)
    funnel = (v >= 10.9) & (v < 15.2) & (u > -9.6 - 0.25 * (v - 10.9)) & (u < -4.8 - 0.25 * (v - 10.9))
    band = funnel & (v > 13.2) & (v < 14.2)
    mast = (np.abs(u - 7.0) < 0.22) & (v >= 12.6) & (v < 16.0)
    pane = (u / 1.9 - np.floor(u / 1.9)) < 0.68
    windows = pane & ((deck1 & (v > 4.4) & (v < 5.7)) | (deck2 & (v > 6.9) & (v < 8.1))
                      | (deck3 & (v > 9.2) & (v < 10.3)) | (bridge & (v > 11.3) & (v < 12.2)))
    ports = hull & (v > 2.1) & (v < 2.8) & ((u / 2.6 - np.floor(u / 2.6)) < 0.3) & (np.abs(u) < 19.0)
    string = ((_near(u, v, (22.5, 4.2), (7.0, 16.0), 0.34) | _near(u, v, (7.0, 16.0), (-22.0, 4.4), 0.34))
              & ((u / 2.4 - np.floor(u / 2.4)) < 0.42))
    level = window_level(s)
    spill = WINDOW * (SPILL * level)
    white = _lit(FERRY_WHITE, s, 0.3) + FERRY_WHITE * spill   # darker than the sky behind it at sunset
    color = np.zeros(u.shape + (3,))
    color[hull | deck1 | deck2 | deck3 | bridge] = white
    color[hull & (v < 1.0)] = white * np.array([0.22, 0.30, 0.55])   # the dark blue boot stripe
    color[funnel] = _lit(FERRY_FUNNEL, s) + FERRY_FUNNEL * spill
    color[band] = white
    color[mast] = white * 0.8
    color[windows | ports] = WINDOW * level
    color[string] = WINDOW * (0.25 + 0.75 * level / WINDOW_NIGHT) * 1.4   # the string is lit by day too, faintly
    cover = (hull | deck1 | deck2 | deck3 | bridge | funnel | mast | string).astype(float)
    # Smoke, behind the ship: where the ship is, the ship shows.
    speed = float(np.clip(abs(_ferry_speed(s.t)) / _FULL_SPEED, 0.0, 1.0))
    lean = SMOKE_DRIFT * (1.0 - speed) - SMOKE_TRAIL * speed          # metres toward the bow over a life
    clear = np.ones(u.shape)
    for i in range(SMOKE_ALIVE):
        age = (SMOKE_PUFFS * s.t + i / SMOKE_ALIVE) % 1.0
        radius = 1.1 + 4.2 * age
        du = u - (-8.3 + lean * age ** 0.8 + 1.2 * np.sin(6.0 * age + i))
        dv = v - (15.6 + SMOKE_RISE * age ** 0.7)
        blob = np.exp(-2.0 * (du * du + dv * dv) / (radius * radius))
        thick = (0.30 + 0.45 * speed) * min(age / 0.08, 1.0) * (1.0 - age) ** 1.3
        clear = clear * (1.0 - thick * blob)
    smoke = (1.0 - clear) * (cover == 0.0)
    color[cover == 0.0] = _lit(SMOKE, s)
    return color, cover + smoke


def _stamp(frame: Frame, s: State, picture: Callable, centre: np.ndarray, half_length: float, height: float,
           bow: float, tilt: float) -> None:
    """Blend a boat's picture into the frame by coverage.

    centre: world position of midships at the waterline; bow: +1 if the bow points to screen right,
    -1 to the left; tilt: radians, heel or pitch about midships at the waterline.
    """
    px, py, depth = frame.camera.project(centre)
    cx, wy, depth = float(px[0]), float(py[0]), float(depth[0])
    scale = frame.width * FOCAL / (2.0 * depth)   # pixels per metre
    reach = np.hypot(half_length, height) * scale + 1.0
    x0, x1 = max(int(np.floor(cx - reach)), 0), min(int(np.ceil(cx + reach)), frame.width)
    y0, y1 = max(int(np.floor(wy - reach)), 0), min(int(np.ceil(wy)) + 1, frame.height)
    if x0 >= x1 or y0 >= y1:
        return
    sub = (np.arange(SAMPLES) + 0.5) / SAMPLES
    gx = (np.arange(x0, x1)[:, None] + sub[None, :]).ravel()
    gy = (np.arange(y0, y1)[:, None] + sub[None, :]).ravel()
    X, Y = np.meshgrid(gx, gy)
    u, v = (X - cx) / scale * bow, (wy - Y) / scale
    c, k = np.cos(tilt), np.sin(tilt)
    color, cover = picture(c * u + k * v, c * v - k * u, s)
    cover = cover * (v > 0.0)   # nothing shows below the water
    ny, nx = y1 - y0, x1 - x0
    alpha = cover.reshape(ny, SAMPLES, nx, SAMPLES).mean(axis=(1, 3)).ravel()
    color = (color * cover[..., None]).reshape(ny, SAMPLES, nx, SAMPLES, 3).mean(axis=(1, 3)).reshape(-1, 3)
    idx = (np.arange(y0, y1)[:, None] * frame.width + np.arange(x0, x1)[None, :]).ravel()
    show = (alpha > 0.0) & (frame.depth[idx] > depth)
    idx = idx[show]
    frame.color[idx] = frame.color[idx] * (1.0 - alpha[show, None]) + color[show]


class Boats(BaseObject):
    name = "boats"

    @staticmethod
    def sailboat(s: State) -> Optional[np.ndarray]:
        """World position of the sailboat (midships at the waterline), or None when it is not out."""
        p = s.events.get("sailboat")
        if p is None:
            return None
        bob = 0.25 * np.sin(s.phase(13))
        return np.array([x_at(SAIL_START - SAIL_TRAVEL * p, SAIL_Z), SEA_LEVEL + bob, SAIL_Z])

    @staticmethod
    def ferry(s: State) -> Optional[np.ndarray]:
        """World position of the ship (midships at the waterline), or None when it is not out."""
        x = _ferry_x(s.t)
        if x is None:
            return None
        bob = 0.10 * np.sin(s.phase(9))
        return np.array([x_at(x, FERRY_Z), SEA_LEVEL + bob, FERRY_Z])

    def paint(self, s: State, frame: Frame) -> None:
        at = self.sailboat(s)
        if at is not None:   # heeled away from the wind, rocking 7 times a loop
            heel = np.radians(4.0 + 2.0 * np.sin(s.phase(7, 0.2)))
            _stamp(frame, s, _sailboat, at, 7.5, 17.0, -1.0, heel)
        at = self.ferry(s)
        if at is not None:
            pitch = np.radians(0.5 * np.sin(s.phase(11)))
            _stamp(frame, s, _ferry, at, 32.0, 36.0, 1.0, pitch)   # room for the smoke
