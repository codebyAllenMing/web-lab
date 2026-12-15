"""The sailboat that crosses by day and the ferry with lights that crosses from dusk into night. Phase 5.

Both are drawn in `paint()`, not cast as shapes. On screen the sailboat is 6 x 8 pixels and the
ferry 13 x 5, with window rows one pixel high, and both move a fraction of a pixel per frame: cast
with one ray per pixel they would crawl and their windows would blink. Each boat is a small picture
in its own metres (`_sailboat`, `_ferry`: colour and coverage at a point), sampled 4 x 4 times per
pixel at the boat's exact place and blended by coverage over the sea and the sky. Pixels whose
surface is nearer than the boat (posts, palm, shrubs, the lantern) are left alone, so the boats pass
behind them; glass is composited afterwards and so lies over them.

Courses are straight, parallel to the shore, at a steady speed in scene time: the place on screen
is linear in the event's progress. `Boats.sailboat(s)` / `Boats.ferry(s)` give the hull's place for
whoever needs it (phase 6: reflections).
"""

from __future__ import annotations

from typing import Callable, Optional

import numpy as np

from beach import config, lighting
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
# Ferry (17:45-22:45): the same way. Hidden behind the right post at the start (it is 4.0 % long: the
# post is 4.35 %), 78.6 % at 18:36, 11.8 % at 22:00, off the left edge (-2.9 %) at the end.
FERRY_Z = 900.0
FERRY_START, FERRY_TRAVEL = 95.3, 98.2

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


def _ferry(u: np.ndarray, v: np.ndarray, s: State) -> tuple[np.ndarray, np.ndarray]:
    """A passenger ferry 41.6 m long and 15 m high: hull, two decks of windows, bridge, funnel."""
    hull = (v >= 0.0) & (v < 3.8) & (u > -20.8) & (u < 20.8 - 2.0 * (1.0 - v / 3.8))
    deck1 = (v >= 3.8) & (v < 7.6) & (u > -18.5) & (u < 17.5)
    deck2 = (v >= 7.6) & (v < 11.0) & (u > -14.0) & (u < 12.0)
    bridge = (v >= 11.0) & (v < 13.4) & (u > 3.0) & (u < 9.5)
    funnel = (v >= 11.0) & (v < 15.0) & (u > -8.0) & (u < -4.2)
    pane = (u / 2.4 - np.floor(u / 2.4)) < 0.72
    windows = pane & ((deck1 & (v > 4.8) & (v < 6.8) & (np.abs(u + 0.5) < 17.0))
                      | (deck2 & (v > 8.4) & (v < 10.2) & (np.abs(u + 1.0) < 12.0))
                      | (bridge & (v > 11.6) & (v < 12.8)))
    lamps = (v >= 11.0) & (v < 11.7) & ((u / 5.0 - np.floor(u / 5.0)) < 0.2) & (np.abs(u + 1.0) < 13.0)
    level = window_level(s)
    white = _lit(FERRY_WHITE, s, HULL_THROUGH) + FERRY_WHITE * WINDOW * (SPILL * level)
    color = np.zeros(u.shape + (3,))
    color[hull | deck1 | deck2 | bridge] = white
    color[hull & (v < 0.9)] = white * np.array([0.35, 0.4, 0.55])   # the boot stripe
    color[funnel] = _lit(FERRY_FUNNEL, s) + FERRY_FUNNEL * WINDOW * (SPILL * level)
    color[windows | lamps] = WINDOW * level
    return color, (hull | deck1 | deck2 | bridge | funnel | lamps).astype(float)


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
        """World position of the ferry (midships at the waterline), or None when it is not out."""
        p = s.events.get("ferry")
        if p is None:
            return None
        bob = 0.12 * np.sin(s.phase(9))
        return np.array([x_at(FERRY_START - FERRY_TRAVEL * p, FERRY_Z), SEA_LEVEL + bob, FERRY_Z])

    def paint(self, s: State, frame: Frame) -> None:
        at = self.sailboat(s)
        if at is not None:   # heeled away from the wind, rocking 7 times a loop
            heel = np.radians(4.0 + 2.0 * np.sin(s.phase(7, 0.2)))
            _stamp(frame, s, _sailboat, at, 7.5, 17.0, -1.0, heel)
        at = self.ferry(s)
        if at is not None:
            pitch = np.radians(0.5 * np.sin(s.phase(11)))
            _stamp(frame, s, _ferry, at, 21.0, 15.5, -1.0, pitch)
