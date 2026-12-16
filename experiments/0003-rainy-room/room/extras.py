"""Optional pictures from private/ (git-ignored): on the window glass, on the left wall, in the frame and on the card on the desk.

glass.png is a grey mask; wall.png is a picture with transparency; frame.png and card.png are plain pictures. Without them the room is complete.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

PRIVATE = Path(__file__).resolve().parent.parent / "private"
# Where they go: (z from, z to), (y from, y to), metres.
GLASS = (2.635, 3.045), (1.380, 1.667)
WALL = (3.20, 3.775), (1.36, 2.12)


def _load(name: str, mode: str) -> np.ndarray | None:
    file = PRIVATE / name
    return np.asarray(Image.open(file).convert(mode), np.float32) / 255 if file.exists() else None


_glass, _wall = _load("glass.png", "L"), _load("wall.png", "RGBA")
_pictures = {name: _load(f"{name}.png", "RGB") for name in ("frame", "card")}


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


def picture(name: str, x, y) -> np.ndarray | None:
    """Linear colours of a picture ("frame" or "card"); x to the right and y up, -1..1. None if there is none."""
    image = _pictures[name]
    if image is None:
        return None
    h, w = image.shape[:2]
    return image[np.clip((1 - y) / 2 * h, 0, h - 1).astype(int), np.clip((x + 1) / 2 * w, 0, w - 1).astype(int)] ** 2.2


def on_wall(P, albedo) -> None:
    """Lay the picture over the colours of the left wall, in place."""
    if _wall is None:
        return
    at = np.flatnonzero(np.abs(P[:, 0]) < 0.004)
    sel, got = _sample(_wall, WALL, P[at, 1], P[at, 2])
    at, a = at[sel], got[:, 3:]
    albedo[at] = albedo[at] * (1 - a) + got[:, :3] ** 2.2 * a
