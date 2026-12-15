"""The glass lantern hanging from the roof by the right post: it swings in the breeze and lights
up at dusk. Phase 5.

Measured on reference/afternoon.png (per cent of the image; see the tables below). The chain runs
out of the top of the frame in front of the beam and the thatch, so the lantern hangs under the
roof, nearer than the beam: from the rafter that crosses the beam at 83 % of the width, which fixes
its depth (3.46 m) by the lantern's place on screen (89.3 %). That depth is also what lets it light
the faces of the posts and the railing that look toward the camera, as in night.png.

Everything is a moving shape: the lantern is a rigid pendulum from its hook, turned by one rotation
per frame (`_swing`). Parts in the order returned, see `PARTS`; the flame comes last and only while
the lantern is lit. No part casts a shadow: the candle and the base would shut the light in.
`paint()` adds the glow of the candle and a small halo round the flame.
"""

from __future__ import annotations

import numpy as np

from beach.camera import FOCAL, x_at, y_at
from beach.noise import smoothstep
from beach.objects import veranda
from beach.shapes import Card, Cylinder, rot_axis
from beach.types import BaseObject, Frame, Material, PointLight, State

# --- Where it hangs ---------------------------------------------------------------------------------
_PITCH = np.radians(veranda.PITCH_DEG)
XL = x_at(83.0, veranda.BEAM_FRONT - 0.05)          # the rafter's centre line
ZL = XL / x_at(89.3, 1.0)                            # so that the lantern is seen at 89.3 %
HOOK = np.array([XL, veranda.ROOF_PIVOT[1] + (veranda.ROOF_PIVOT[2] - ZL) * np.tan(_PITCH)
                 - veranda.RAFTER_HEIGHT / np.cos(_PITCH), ZL])   # on the rafter's underside
WIDTH_PC = 2.0 * ZL / FOCAL / 100.0                  # metres per 1 % of the image width at the lantern

# --- Measured rows (per cent of the height) and half-widths (per cent of the width) ------------------
RING_TOP, RING_BOTTOM, RING_HALF = 11.65, 16.6, 1.55
# Cap, top to bottom: knob, then a roof that widens to the plate over the glass.
CAP = [(14.9, 15.7, 0.40), (15.6, 16.4, 1.30), (16.4, 17.3, 1.90), (17.3, 18.2, 2.50), (18.2, 19.3, 2.95)]
BODY_TOP, BODY_BOTTOM, BODY_HALF = 19.3, 29.3, 2.70
BASE = [(29.3, 30.5, 2.80), (30.5, 32.0, 3.10)]
CANDLE_TOP, CANDLE_HALF = 24.3, 1.20
FLAME_TOP, FLAME_BOTTOM = 22.3, 24.4
BARS = 6
CHAIN_RADIUS, BAR_RADIUS = 0.006, 0.006

PARTS = (["chain", "ring"] + [f"cap_{i}" for i in range(len(CAP))] + [f"base_{i}" for i in range(len(BASE))]
         + [f"bar_{i}" for i in range(BARS)] + ["candle", "glass", "flame"])

# --- Motion -------------------------------------------------------------------------------------------
LEAN_DEG = 5.0      # degrees downwind per unit of wind strength above the mean (0.6)
OWN_DEG = 0.8       # the pendulum's own swing, 34 cycles per loop: 1.76 s, the period of 0.75 m
OWN_CYCLES = 34

# --- Colours and light ----------------------------------------------------------------------------------
METAL = (0.200, 0.088, 0.027)       # dark bronze
CHAIN = (0.20, 0.080, 0.022)
WAX = (0.95, 0.86, 0.70)
GLASS = (0.86, 0.93, 0.97)
FLAME = (1.0, 0.72, 0.30)
# The light: colour and reach fitted to night.png (see NOTES, phase 5).
LIGHT_COLOR = np.array([0.94, 0.42, 0.095])
LIGHT_RADIUS = 1.8
LIGHT_SHADOWS = True
# The fill: the lantern's light thrown back by the deck, the roof and whatever is behind the camera.
# The core has no bounce light, and night.png is warm on every face, also those turned away from
# the lantern (the left post, the table's front, the roof beyond the rafters). One more light without
# shadows, inside the veranda on the camera's side, the same colour, FILL of the lantern's strength.
# While the sun is up the picture is exposed for the sun: the lantern throws DUSK of its light at
# 5 degrees of sun and all of it from 8 degrees below the horizon (sunset.png: the candle burns, the
# veranda is not yet orange). The flame itself follows s.events["lantern"] alone.
DUSK = 0.3
FILL_POS = (0.4, 1.7, 2.0)
FILL = 0.55
FILL_RADIUS = 3.5
GLOW = np.array([1.0, 0.62, 0.26])   # halo and candle


def _y(row: float) -> float:
    return y_at(row, ZL)


def _swing(s: State) -> np.ndarray:
    """Rotation of the whole lantern about its hook: it leans downwind with the gusts and swings a
    little by itself. Both close over the loop: s.wind does, and the swing has whole cycles."""
    strength, direction = s.wind(*HOOK)
    lean = LEAN_DEG * (float(strength) - 0.6) + OWN_DEG * np.sin(s.phase(OWN_CYCLES))
    return rot_axis(np.cross(direction, (0.0, 1.0, 0.0)), lean)


def _flicker(s: State, depth: float) -> float:
    """1 +- depth: three sines with whole cycles per loop, so the flame is never quite still."""
    wave = 0.5 * np.sin(s.phase(131)) + 0.3 * np.sin(s.phase(229, 0.3)) + 0.2 * np.sin(s.phase(367, 0.7))
    return 1.0 + depth * wave


def light_level(s: State) -> float:
    """Strength of the light the lantern throws, 0..1: its brightness times the exposure for dusk."""
    lit = float(s.events.get("lantern") or 0.0)
    return lit * (DUSK + (1.0 - DUSK) * float(smoothstep(5.0, -8.0, s.sun_elevation)))


FLAME_REST = np.array([XL, y_at((FLAME_TOP + FLAME_BOTTOM) / 2, ZL), ZL])


def flame_position(s: State) -> np.ndarray:
    """World position of the flame this frame."""
    return HOOK + _swing(s) @ (FLAME_REST - HOOK)


def _links(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """Chain links: light and dark along the chain."""
    link = np.floor(uv[:, 1] * 60.0) % 2
    return np.asarray(CHAIN) * (0.75 + 0.5 * link)[:, None]


def _ring(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    r = np.hypot(u - 0.5, v - 0.5) * 2.0
    return (r < 1.0) & (r > 0.66)


def _flame(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """A teardrop, pointed at the top (v = 0)."""
    return np.abs(u - 0.5) < 0.5 * np.clip(1.9 * v ** 0.7 * (1.0 - v) ** 0.4, 0.0, 1.0)


class Lantern(BaseObject):
    name = "lantern"

    def moving_shapes(self, s: State):
        R = _swing(s)
        lit = float(s.events.get("lantern") or 0.0)
        metal = Material(METAL, casts_shadow=False)

        def place(p) -> np.ndarray:
            return HOOK + R @ (np.asarray(p, dtype=float) - HOOK)

        def tube(top, bottom, half, material, dx=0.0, dz=0.0, radius=None):
            return Cylinder(place((XL + dx, _y(bottom), ZL + dz)), place((XL + dx, _y(top), ZL + dz)),
                            half * WIDTH_PC if radius is None else radius, material)

        ring_r = RING_HALF * WIDTH_PC
        shapes = [
            Cylinder(place((XL, _y(RING_TOP) - 0.01, ZL)), HOOK, CHAIN_RADIUS, Material(_links, casts_shadow=False)),
            Card(place((XL - ring_r, _y(RING_TOP), ZL)), R @ (2 * ring_r, 0.0, 0.0),
                 R @ (0.0, _y(RING_BOTTOM) - _y(RING_TOP), 0.0), _ring, metal),
        ]
        shapes += [tube(top, bottom, half, metal) for top, bottom, half in CAP]
        shapes += [tube(top, bottom, half, metal) for top, bottom, half in BASE]
        for i in range(BARS):   # at 30, 90, 150 ... degrees: two at the sides, two toward the camera
            angle = np.radians(30.0 + 60.0 * i)
            r = BODY_HALF * WIDTH_PC
            shapes.append(tube(BODY_TOP, BODY_BOTTOM, 0.0, metal, r * np.sin(angle), -r * np.cos(angle), BAR_RADIUS))
        shapes.append(tube(CANDLE_TOP, BODY_BOTTOM, CANDLE_HALF, Material(WAX, casts_shadow=False)))
        shapes.append(tube(BODY_TOP, BODY_BOTTOM, BODY_HALF, Material(GLASS, "glass", alpha=0.07)))
        if lit > 0.0:   # the flame grows as the lantern comes on, and stretches as it flickers
            tall = (_y(FLAME_TOP) - _y(FLAME_BOTTOM)) * (0.45 + 0.55 * lit) * _flicker(s, 0.10)
            wide = 0.75 * WIDTH_PC
            base = np.array([XL, _y(FLAME_BOTTOM), ZL])
            shapes.append(Card(place(base + (-wide / 2, tall, 0.0)), R @ (wide, 0.0, 0.0), R @ (0.0, -tall, 0.0),
                               _flame, Material(FLAME, "emissive", emission=1.0 + 2.5 * lit)))
        return shapes

    def lights(self, s: State):
        level = light_level(s)
        if level <= 0.0:
            return []
        # The light breathes by 1.5 % at most: the flame flickers, the veranda does not strobe.
        color = LIGHT_COLOR * level * _flicker(s, 0.015)
        return [PointLight(tuple(flame_position(s)), tuple(color), radius=LIGHT_RADIUS, shadows=LIGHT_SHADOWS),
                PointLight(FILL_POS, tuple(color * FILL), radius=FILL_RADIUS, shadows=False)]

    def paint(self, s: State, frame: Frame) -> None:
        lit = float(s.events.get("lantern") or 0.0)
        if lit <= 0.0:
            return
        level = lit * _flicker(s, 0.04)
        candle = np.flatnonzero(frame.mask(self.name, part=PARTS.index("candle")))
        if candle.size:   # the wax glows, most under the flame
            depth = (frame.P[candle, 1] - _y(BODY_BOTTOM)) / (_y(CANDLE_TOP) - _y(BODY_BOTTOM))
            frame.color[candle] += GLOW * (level * (0.55 + 0.75 * np.clip(depth, 0.0, 1.0)))[:, None]
        px, py, _ = frame.camera.project(flame_position(s))
        sigma = 3.2   # pixels
        x0, x1 = max(int(px[0] - 4 * sigma), 0), min(int(px[0] + 4 * sigma) + 1, frame.width)
        y0, y1 = max(int(py[0] - 4 * sigma), 0), min(int(py[0] + 4 * sigma) + 1, frame.height)
        if x0 >= x1 or y0 >= y1:
            return
        gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5)
        halo = 0.22 * level * np.exp(-((gx - px[0]) ** 2 + (gy - py[0]) ** 2) / (2 * sigma ** 2))
        idx = (np.arange(y0, y1)[:, None] * frame.width + np.arange(x0, x1)[None, :]).ravel()
        frame.color[idx] += GLOW * halo.ravel()[:, None]
