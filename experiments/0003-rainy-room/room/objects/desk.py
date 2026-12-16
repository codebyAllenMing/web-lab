"""The desk under the window and what is on it; the chair with the cardigan."""

from __future__ import annotations

import numpy as np

from room.shapes import Box, Disc, Ellipsoid, Sdf, capsule, ellipsoid, facing, length, slab, union

TOP = 0.74
BULB = np.array([0.335, 1.075, 1.862])       # where the desk lamp's light starts
LAMP_AXIS = np.array([0.56, -0.80, -0.12]) / np.linalg.norm([0.56, -0.80, -0.12])
FLAME = np.array([0.395, 0.925, 2.12])
MUG = (0.395, 1.855)
CAKE = (0.395, 2.12)
FRAME = np.array([0.105, 0.130, 0.008])      # half sizes of the picture frame
CARD = np.array([0.088, 0.120, 0.003])       # and of the card beside it


def groups() -> list:
    return [_desk(), _chair(), _lamp(), _mug(), _cake(), _frame(), _card()]


def _desk() -> list:
    return [
        Box("desktop", (0, 0.70, 1.55), (0.66, TOP, 2.95)),
        Box("desk side", (0.02, 0, 1.56), (0.64, 0.70, 1.60)),
        Box("desk side", (0.02, 0.0, 2.56), (0.62, 0.70, 2.92)),
    ]


def _chair() -> list:
    wood = [Box("chair", (0.62, 0.42, 1.86), (1.04, 0.45, 2.28)),
            Box("chair", (1.00, 0.45, 1.86), (1.035, 0.90, 1.895)), Box("chair", (1.00, 0.45, 2.245), (1.035, 0.90, 2.28)),
            Box("chair", (1.00, 0.82, 1.86), (1.03, 0.90, 2.28)), Box("chair", (1.00, 0.60, 1.86), (1.025, 0.65, 2.28))]
    wood += [Box("chair", (x, 0, z), (x + 0.035, 0.42, z + 0.035)) for x in (0.625, 1.00) for z in (1.86, 2.245)]
    return [*wood, Sdf("cardigan", _cardigan, (1.03, 0.60, 2.04), (0.10, 0.37, 0.29), slow=0.6)]


def _cardigan(q) -> np.ndarray:
    """Hung over the chair's back: a thick cloth folded over the rail, wider and wavier toward the hem."""
    x, y, z = q[:, 0], q[:, 1], q[:, 2]
    down = np.clip((0.31 - y) / 0.6, 0.0, 1.0)
    z = z + 0.035 * down - 0.02                                      # it hangs a little askew
    wave = 0.018 * np.sin(z * (52 - 14 * down) + 1.5 * down) * (0.25 + down) + 0.004 * np.sin(z * 95 + 3 * y)
    p = np.stack([x - 0.035 - wave - 0.012 * down, y + 0.05 * np.abs(z) * (1 - down), z * (1.0 - 0.20 * down)], axis=1)
    hem = 0.03 * np.sin(z * 11 + 0.6)
    front = slab(p, (0.0, 0.0 + 0.0, 0.0), (0.022, 0.315, 0.215), 0.02)
    front = np.maximum(front, -(p[:, 1] + 0.30 + hem - 0.02))
    over = slab(p, (-0.035, 0.295, 0.0), (0.055, 0.026, 0.205), 0.025)
    back = slab(p, (-0.075, 0.12, 0.0), (0.018, 0.19, 0.20), 0.015)
    sleeve = capsule(q, (0.045, 0.24, -0.20), (0.055, -0.06, -0.235), 0.036, 0.030)
    return union(front, over, back, sleeve, k=0.02)


def _lamp() -> list:
    x, z = 0.083, 1.783
    head = BULB - LAMP_AXIS * 0.10                                   # the narrow end of the shade
    own = facing(-LAMP_AXIS, (1.0, 0.0, 0.0))                        # own z runs up the shade, away from the light

    def stand(q):
        points = [(0, 0.0, 0), (0, 0.33, 0), (0.02, 0.44, 0.01), (0.08, 0.50, 0.02), (0.14, 0.50, 0.03),
                  tuple(head - np.array([x, TOP, z]))]
        return np.minimum.reduce([capsule(q, a, b, 0.0075) for a, b in zip(points, points[1:])]
                                 + [slab(q, (0, 0.01, 0), (0.005, 0.005, 0.005))])

    def shade(q):
        h = np.clip((q[:, 2] + 0.05) / 0.10, 0.0, 1.0)               # 0 at the mouth, 1 at the narrow end
        r = 0.074 - 0.048 * h ** 1.3
        side = np.abs(np.hypot(q[:, 0], q[:, 1]) - r) - 0.003
        cap = np.maximum(np.hypot(q[:, 0], q[:, 1]) - 0.026, np.abs(q[:, 2] - 0.05) - 0.006)
        return np.minimum(np.maximum(side, np.abs(q[:, 2]) - 0.05), cap)

    return [
        Disc("lamp metal", (x, TOP + 0.011, z), (0.062, 0.011, 0.062)),
        Sdf("lamp metal", stand, (x, TOP, z), (0.32, 0.55, 0.16)),
        Sdf("lampshade", shade, BULB - LAMP_AXIS * 0.045, (0.08, 0.08, 0.062), own, slow=0.7),
        Ellipsoid("bulb", BULB - LAMP_AXIS * 0.012, (0.064, 0.064, 0.012), own),
    ]


def _frame() -> list:
    """A small picture frame at the back of the desk, leaning back a little and turned to the room."""
    own = facing((0.80, 0.16, -0.58), (0.0, 1.0, 0.0))
    return [Sdf("picture", lambda q: slab(q, (0, 0, 0), FRAME, 0.004), (0.175, TOP + 0.130, 2.56), FRAME + 0.001, own)]


def _card() -> list:
    """A stiff paper card standing beside the frame."""
    own = facing((0.80, 0.22, -0.50), (0.0, 1.0, 0.0))
    return [Sdf("card", lambda q: slab(q, (0, 0, 0), CARD, 0.002), (0.225, TOP + 0.120, 2.835), CARD + 0.001, own)]


def _mug() -> list:
    x, z = MUG

    def cup(q):
        r = np.hypot(q[:, 0], q[:, 2])
        body = np.maximum(r - 0.052 + 0.10 * np.maximum(-0.03 - q[:, 1], 0.0), np.abs(q[:, 1]) - 0.05)
        hollow = np.maximum(r - 0.045, 0.03 - q[:, 1])
        h = q - np.array([0.050, -0.002, 0.030], np.float32)          # the handle, toward the window wall's far end
        along = h[:, 0] * 0.85 + h[:, 2] * 0.53
        ring = np.hypot(np.hypot(along, h[:, 1]) - 0.026, h[:, 0] * -0.53 + h[:, 2] * 0.85) - 0.007
        return np.minimum(np.maximum(body, -hollow), np.maximum(ring, 0.048 - r))

    rng = np.random.default_rng(4)
    marshmallows = []
    for i in range(9):
        a, r = i * 2.4, 0.012 * np.sqrt(i)
        marshmallows.append(Ellipsoid("marshmallow", (x + r * np.cos(a), TOP + 0.103 - r * 0.25, z + r * np.sin(a)),
                                      0.013 + 0.003 * rng.random(3)))
    return [Sdf("mug", cup, (x, TOP + 0.05, z), (0.10, 0.052, 0.09)),
            Disc("chocolate", (x, TOP + 0.085, z), (0.046, 0.004, 0.046)), *marshmallows]


def _cake() -> list:
    x, z = CAKE
    top = TOP + 0.016 + 0.072
    return [
        Disc("plate", (x, TOP + 0.007, z), (0.108, 0.007, 0.108)),
        Box("cake", (x - 0.048, TOP + 0.014, z - 0.048), (x + 0.048, top, z + 0.048), 12),
        *[Ellipsoid("strawberry", (x + dx, top + 0.014, z + dz), (0.016, 0.019, 0.016))
          for dx, dz in ((-0.026, -0.028), (0.030, -0.024), (0.026, 0.028), (-0.028, 0.026))],
        Disc("candle", (x, top + 0.035, z), (0.0055, 0.035, 0.0055)),
        Ellipsoid("flame", FLAME, (0.008, 0.019, 0.008)),
    ]
