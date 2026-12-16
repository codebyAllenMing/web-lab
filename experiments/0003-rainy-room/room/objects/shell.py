"""The room itself: walls, window, skirting, curtain rod."""

from __future__ import annotations

import numpy as np

from room.shapes import Box, Sdf, capsule

W, H, D = 3.2, 2.5, 3.8            # the room inside: x 0..W, y 0..H, z 0..D
T = 0.16                           # wall thickness
WIN_Z, WIN_Y = (1.90, 3.10), (0.98, 2.12)   # the window opening in the left wall, over the desk
GLASS_X = -0.09


def groups() -> list:
    (z0, z1), (y0, y1) = WIN_Z, WIN_Y
    walls = [
        Box("floor", (-T, -T, -T), (W + T, 0, D + T)),
        Box("ceiling", (-T, H, -T), (W + T, H + T, D + T)),
        Box("wall", (W, 0, -T), (W + T, H, D + T)),
        Box("wall", (0, 0, -T), (W, H, 0)),
        Box("wall", (-T, 0, D), (W, H, D + T)),
        Box("wall", (-T, 0, -T), (0, H, z0)),
        Box("wall", (-T, 0, z1), (0, H, D)),
        Box("wall", (-T, 0, z0), (0, y0, z1)),
        Box("wall", (-T, y1, z0), (0, H, z1)),
        Box("trim", (0, 0, 0), (0.012, 0.07, D)),
        Box("trim", (0, 0, D - 0.012), (W, 0.07, D)),
    ]
    rod = Sdf("rod", lambda q: np.minimum(capsule(q, (0, 0, -1.0), (0, 0, 1.0), 0.009),
                                          capsule(q, (0, 0, 0.985), (0, 0, 1.0), 0.018)),
              (0.07, 2.465, 2.33), (0.02, 0.02, 1.02))
    return [[w] for w in walls] + [_window(), [rod]]


def _window() -> list:
    """Two casements of three panes each, set back in the wall, with a casing and a sill on the room's side."""
    (z0, z1), (y0, y1) = WIN_Z, WIN_Y
    zm = (z0 + z1) / 2
    frame, bar, trim = 0.045, 0.022, 0.07     # widths: outer frame, glazing bar, casing
    x0, x1 = -0.11, -0.07                     # the frame sits inside the thickness of the wall
    parts = [
        ((x0, y0, z0), (x1, y1, z0 + frame)), ((x0, y0, z1 - frame), (x1, y1, z1)),
        ((x0, y0, z0), (x1, y0 + frame, z1)), ((x0, y1 - frame, z0), (x1, y1, z1)),
        ((x0, y0, zm - 0.035), (x1, y1, zm + 0.035)),
        ((0, y0, z0 - trim), (0.02, y1 + trim, z0)), ((0, y0, z1), (0.02, y1 + trim, z1 + trim)),
        ((0, y1, z0), (0.02, y1 + trim, z1)),
        ((0, y0 - 0.035, z0 - trim - 0.03), (0.10, y0, z1 + trim + 0.03)),
    ]
    for i in (1, 2):
        y = y0 + frame + (y1 - y0 - 2 * frame) * i / 3
        parts.append(((x0 + 0.01, y - bar / 2, z0), (x1 - 0.01, y + bar / 2, z1)))
    return [Box("trim", lo, hi) for lo, hi in parts]
