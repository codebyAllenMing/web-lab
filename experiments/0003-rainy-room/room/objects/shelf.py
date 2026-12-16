"""The bookcase in the corner: two rows of books, a basket, and the trailing plant on top."""

from __future__ import annotations

import numpy as np

from room.shapes import Box, Ellipsoid, Sdf, facing

X1, TOP, Z0, Z1 = 0.80, 0.93, 3.50, 3.79


def groups() -> list:
    t = 0.028
    case = [Box("shelf", (0.015, 0, Z0), (0.015 + t, TOP, Z1)), Box("shelf", (X1 - t, 0, Z0), (X1, TOP, Z1)),
            Box("shelf", (0.015, 0, Z1 - 0.01), (X1, TOP, Z1))]
    case += [Box("shelf", (0.015, y - t, Z0), (X1, y, Z1)) for y in (0.05, 0.26, 0.60, TOP)]
    rng = np.random.default_rng(8)
    books = []
    for row, y in enumerate((0.26, 0.60)):
        x = 0.05
        while x < X1 - 0.07:
            w, h = rng.uniform(0.017, 0.036), rng.uniform(0.20, 0.285)
            books.append(Box(f"book {rng.integers(8)}", (x, y, Z0 + rng.uniform(0.015, 0.05)), (x + w - 0.002, y + h, Z1 - 0.02)))
            x += w
    basket = [Box("basket", (0.17, 0.05, Z0 + 0.01), (0.52, 0.20, Z1 - 0.03)),
              Box("basket rim", (0.16, 0.19, Z0), (0.53, 0.212, Z1 - 0.02))]
    return [case, books, basket, _plant()]


def _plant() -> list:
    rng = np.random.default_rng(21)
    cx, cz = 0.37, 3.62
    pot = Sdf("pot", lambda q: np.maximum(np.hypot(q[:, 0], q[:, 2]) - 0.062 - 0.18 * q[:, 1], np.abs(q[:, 1]) - 0.07),
              (cx, TOP + 0.07, cz), (0.078, 0.072, 0.078))
    leaves = []

    def leaf(p, out, size):
        n = np.array([out[0], 0.75, out[1]]) + rng.normal(0, 0.35, 3)
        leaves.append(Ellipsoid(f"leaf {rng.integers(3)}", p, (size, size * 0.72, 0.005), facing(n, (out[0], -0.6, out[1] + 0.01))))

    for _ in range(120):                                             # the crown
        a, r, up = rng.uniform(0, 2 * np.pi), rng.uniform(0.0, 1.0) ** 0.6, rng.uniform(0, 1)
        out = np.array([np.cos(a), np.sin(a)])
        p = (cx + out[0] * r * 0.23, TOP + 0.14 + 0.20 * up * (1 - 0.6 * r) - 0.05 * r, cz + out[1] * r * 0.13)
        leaf(p, out, rng.uniform(0.024, 0.036))
    for x0, z0, x1, drop in ((0.45, 3.50, 0.50, 0.36), (0.43, 3.49, 0.43, 0.20), (0.22, 3.50, 0.17, 0.09), (0.60, 3.58, 0.68, 0.06)):
        for s in np.arange(0.0, 1.0, 0.026 / drop):                  # the trails over the edge
            p = (x0 + (x1 - x0) * s + rng.normal(0, 0.014), TOP + 0.09 - drop * s, z0 - 0.025 + rng.normal(0, 0.006))
            leaf(p, np.array([rng.normal(0, 0.5), -1.0]), rng.uniform(0.020, 0.028))
    return [pot, *leaves]
