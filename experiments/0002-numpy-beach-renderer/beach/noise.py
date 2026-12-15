"""Smooth value noise from a fixed random table: deterministic, cheap, vectorised.

Not periodic within any distance that matters (the table repeats every 256 cells). To make something
loop, move through the noise by an amount that returns to its start.
"""

from __future__ import annotations

import numpy as np

_SIZE = 256
_TABLE = np.random.default_rng(20261213).random((8, _SIZE, _SIZE))


def value_noise(x, y, seed: int = 0) -> np.ndarray:
    """Smooth noise in 0..1 with features about one unit across."""
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    table = _TABLE[seed % len(_TABLE)]
    x0, y0 = np.floor(x), np.floor(y)
    fx, fy = x - x0, y - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    ix, iy = x0.astype(np.int64) % _SIZE, y0.astype(np.int64) % _SIZE
    ix1, iy1 = (ix + 1) % _SIZE, (iy + 1) % _SIZE
    top = table[iy, ix] * (1 - fx) + table[iy, ix1] * fx
    bottom = table[iy1, ix] * (1 - fx) + table[iy1, ix1] * fx
    return top * (1 - fy) + bottom * fy


def fbm(x, y, octaves: int = 4, seed: int = 0, gain: float = 0.5) -> np.ndarray:
    """Sum of octaves of value_noise, each twice as fine; result in 0..1, mostly near 0.5."""
    x, y = np.asarray(x, dtype=float), np.asarray(y, dtype=float)
    total, amp, norm = 0.0, 1.0, 0.0
    for i in range(octaves):
        scale = 2.0 ** i
        total = total + amp * value_noise(x * scale + 17.3 * i, y * scale + 9.1 * i, seed + i)
        norm += amp
        amp *= gain
    return total / norm


def smoothstep(a: float, b: float, x) -> np.ndarray:
    """0 at a, 1 at b, smooth in between. Works with a > b (a falling ramp)."""
    u = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return u * u * (3 - 2 * u)
