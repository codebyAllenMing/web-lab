"""Small repeatable noise, for wood, wool and rain."""

from __future__ import annotations

import numpy as np

_TABLE = np.random.default_rng(11).random((256, 256)).astype(np.float32)


def value(x, y) -> np.ndarray:
    """Smooth noise 0..1 with features one unit across."""
    xi, yi = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - xi, y - yi
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = _TABLE[yi & 255, xi & 255], _TABLE[yi & 255, (xi + 1) & 255]
    c, d = _TABLE[(yi + 1) & 255, xi & 255], _TABLE[(yi + 1) & 255, (xi + 1) & 255]
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy


def cell(x, y) -> np.ndarray:
    """One random number 0..1 per unit square."""
    return _TABLE[np.floor(y).astype(int) & 255, np.floor(x).astype(int) & 255]


def smoothstep(a, b, x) -> np.ndarray:
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)
