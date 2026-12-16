"""The rug in the foreground with the sketchbook and pencils, and the slippers."""

from __future__ import annotations

import numpy as np

from room.shapes import Box, Disc, Sdf, capsule, ellipsoid, length, turned, union

PAGE = (0.26, 0.18)                  # half sizes of the open sketchbook
PENCILS = ((2.00, 1.88, 75, "red"), (2.07, 1.97, 98, "yellow"), (2.06, 2.10, 60, "blue"), (1.42, 2.13, 20, "green"))


def groups() -> list:
    rug = Disc("rug", (1.65, 0.010, 1.82), (0.655, 0.010, 0.655))
    cx, cz = 1.635, 1.84
    x, z = PAGE
    book = [Box("cover", (cx - x - 0.008, 0.020, cz - z - 0.006), (cx + x + 0.006, 0.026, cz + z + 0.006), 28),
            Box("page", (cx - x, 0.026, cz - z), (cx + x, 0.038, cz + z), 28)]
    own = turned(28)
    for i in range(15):                                              # the spiral along the left edge
        p = np.array([cx, 0.032, cz]) + np.array([-x - 0.002, 0, (i / 14 * 2 - 1) * (z - 0.015)]) @ own
        book.append(Disc("spiral", p, (0.0065, 0.010, 0.0065)))
    pencils = [Sdf(f"pencil {color}", _pencil, (px, 0.027, pz), (0.09, 0.008, 0.008), turned(turn))
               for px, pz, turn, color in PENCILS]
    return [[rug], book, pencils, [_slipper(2.135, 2.60, 62)], [_slipper(2.320, 2.475, 58)]]


def _pencil(q) -> np.ndarray:
    return np.minimum(capsule(q, (0.080, 0, 0), (-0.066, 0, 0), 0.0062), capsule(q, (-0.066, 0, 0), (-0.086, 0, 0), 0.0058, 0.001))


def _slipper(x, z, turn) -> Sdf:
    """Own x runs from the toe (negative, toward the camera) to the heel."""

    def f(q):
        sole = np.maximum(ellipsoid(q, (0, -0.016, 0), (0.135, 0.034, 0.054)), -0.036 - q[:, 1])
        toe = ellipsoid(q, (-0.068, -0.006, 0), (0.066, 0.044, 0.054))
        arch = np.abs(np.hypot(q[:, 2] / 0.050, (q[:, 1] + 0.02) / 0.078) - 1) * 0.055 - 0.009     # the band over the foot
        band = np.maximum(np.maximum(arch, np.abs(q[:, 0] - 0.012 - 0.25 * q[:, 1]) - 0.026), -0.03 - q[:, 1])
        opening = ellipsoid(q, (0.035, 0.020, 0), (0.085, 0.030, 0.038))
        fluff = 0.0012 * np.sin(q[:, 0] * 160) * np.sin(q[:, 2] * 170 + 1) * np.sin(q[:, 1] * 150)
        return np.minimum(np.maximum(union(sole, toe, k=0.02), -opening), band) - fluff

    return Sdf("slipper", f, (x, 0.037, z), (0.142, 0.075, 0.062), turned(turn), slow=0.7)
