"""The script of the loop: one day in a minute. Where the sun stands, which lamps burn, the rain. The cat's way through it is in room/cat.py.

Second 0 is late in the afternoon. Picture and sound both read this file.
"""

from __future__ import annotations

import numpy as np

from room import cat
from room.noise import smoothstep

FPS, SECONDS = 30, 60.0
FRAMES = int(FPS * SECONDS)

# The five looks of the sky and the second at which each one rules; between them they blend.
LOOKS = ("dusk", "blue", "night", "dawn", "day")
TIMES = ((0.0, "dusk"), (6.5, "dusk"), (13.5, "blue"), (20.0, "night"), (33.5, "night"), (38.5, "dawn"), (44.0, "day"), (53.0, "day"), (59.5, "dusk"), (60.0, "dusk"))


def looks(second: float) -> dict[str, float]:
    """Share of each look, summing to 1."""
    second = second % SECONDS
    for (a, one), (b, other) in zip(TIMES, TIMES[1:]):
        if a <= second <= b:
            k = float(smoothstep(a, b, second))
            out = dict.fromkeys(LOOKS, 0.0)
            out[one] += 1 - k
            out[other] += k
            return out
    raise ValueError(second)


def _track(second, keys) -> float:
    """Straight lines between (second, value) pairs; the table covers the whole loop, ends alike."""
    return float(np.interp(second % SECONDS, [k for k, _ in keys], [v for _, v in keys]))


# The sun, in degrees: across (0 straight ahead through the window, negative to the left) and up. It rises on the left,
# sets on the right, and stands low all day, as in winter: only so its light reaches the middle of the room.
ACROSS = ((0, 60), (4, 65), (4.01, -64), (36, -64), (39, -46), (41, -26), (43, -5), (45, 8), (48, 20), (52, 36), (55, 47), (60, 60))
UP = ((0, 6), (4, 1), (4.01, 0), (36, 0), (39, 11), (41, 22), (43, 30), (45, 33), (48, 32), (52, 24), (55, 16), (60, 6))
SUN = ((0, 1.1), (2.5, 0.6), (3.9, 0), (36.5, 0), (38.5, 1.4), (41, 3.2), (45, 4.6), (51, 4.2), (56, 2.2), (60, 1.1))


def sun(second: float) -> tuple[np.ndarray, np.ndarray] | None:
    """(direction toward the sun, its colour and strength), or None when it is down."""
    strength = _track(second, SUN)
    if strength <= 0:
        return None
    a, e = np.radians(_track(second, ACROSS)), np.radians(_track(second, UP))
    high = float(smoothstep(2, 24, np.degrees(e)))
    color = np.array([1.0, 0.46, 0.17]) * (1 - high) + np.array([1.0, 0.88, 0.70]) * high
    return np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)]), strength * color


# Lamps: seconds at which each goes on and off.
LAMPS = {"bedside": (1.6, 37.6), "desk": (3.0, 16.6), "string": (4.6, 37.0), "neon": (6.0, 36.4), "candles": (0.6, 38.2)}


def lamp(name: str, second: float) -> float:
    on, off = LAMPS[name]
    second = second % SECONDS
    return float(smoothstep(on, on + 0.35, second) * smoothstep(off + 0.35, off, second))


def rain(second: float) -> float:
    return _track(second, ((0, 0), (16, 0), (20, 1), (31, 1), (35, 0), (60, 0)))


def wet(second: float) -> float:
    """Drops that stay on the glass after the rain."""
    return _track(second, ((0, 0), (16.5, 0), (21, 1), (35, 1), (43, 0), (60, 0)))


def marks(second: float) -> float:
    """How strongly the marks in the sketchbook show: while the cat wakes and everybody looks at it."""
    return _track(second, ((0, 0.05), (36, 0.04), (42.5, 0.06), (45.5, 0.24), (47.5, 0.24), (51.5, 0.05), (60, 0.05)))


BLINKS = (44.3,)
TAIL = ((17.9, 0.9),)                                           # (second, how high)
EARS = (42.1, 42.6, 44.1)


def pose(second: float) -> cat.State:
    return cat.state(second, BLINKS, EARS, TAIL)
