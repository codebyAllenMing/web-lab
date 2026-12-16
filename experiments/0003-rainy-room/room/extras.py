"""Two optional pictures from private/ (git-ignored): one on the window glass, one on the left wall.

glass.png is a grey mask; wall.png is a picture with transparency. Without them the room is complete.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

PRIVATE = Path(__file__).resolve().parent.parent / "private"
# Where they go: (z from, z to), (y from, y to), metres.
GLASS = (2.545, 3.045), (1.375, 1.725)
WALL = (3.235, 3.695), (1.42, 1.94)


def _load(name: str, mode: str) -> np.ndarray | None:
    file = PRIVATE / name
    return np.asarray(Image.open(file).convert(mode), np.float32) / 255 if file.exists() else None


_glass, _wall = _load("glass.png", "L"), _load("wall.png", "RGBA")


def _sample(picture, place, y, z) -> tuple[np.ndarray, np.ndarray]:
    (z0, z1), (y0, y1) = place
    a, b = (z - z0) / (z1 - z0), (y1 - y) / (y1 - y0)
    sel = np.flatnonzero((a >= 0) & (a < 1) & (b >= 0) & (b < 1))
    h, w = picture.shape[:2]
    return sel, picture[(b[sel] * h).astype(int), (a[sel] * w).astype(int)]


def on_glass(y, z) -> np.ndarray:
    """0..1: how much of the picture on the glass is at these places."""
    out = np.zeros(len(y))
    if _glass is not None:
        sel, got = _sample(_glass, GLASS, y, z)
        out[sel] = got
    return out


def on_wall(P, albedo) -> None:
    """Lay the picture over the colours of the left wall, in place."""
    if _wall is None:
        return
    at = np.flatnonzero(np.abs(P[:, 0]) < 0.004)
    sel, got = _sample(_wall, WALL, P[at, 1], P[at, 2])
    at, a = at[sel], got[:, 3:]
    albedo[at] = albedo[at] * (1 - a) + got[:, :3] ** 2.2 * a
