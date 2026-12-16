"""The bed along the far wall: sheet, folded quilt, cushions and the toy rabbit."""

from __future__ import annotations

import numpy as np

from room.objects.shell import D, W
from room.shapes import Box, Sdf, capsule, ellipsoid, facing, length, union

Z0 = 2.78                                   # the bed's long side toward the room
RABBIT = (1.775, 0.580, 3.42)               # where it sits
RABBIT_SCALE = 1.16
RABBIT_AXES = np.array([[0.89, 0, 0.456], [0, 1, 0], [0.456, 0, -0.89]])   # own z looks at the camera
QUILT_X = 1.90                              # the quilt is folded back to here


def groups() -> list:
    wood = [Box("bed wood", (1.08, 0, 2.76), (1.14, 0.92, D - 0.01)),
            Box("bed wood", (1.14, 0.07, Z0), (W - 0.02, 0.32, D - 0.02))]
    mattress = Sdf("sheet", lambda q: _rounded(q, (1.02, 0.11, 0.485), 0.035), (2.16, 0.41, 3.29), (1.03, 0.12, 0.49))
    return [wood, [mattress], [_cover("sheet fold", 1.62, 1.97, 0.016, 0.30, 0.0, 0.532)],
            [_cover("quilt", QUILT_X, 3.18, 0.026, 0.235, 0.010, 0.552), _fold()], *_cushions(), [rabbit()]]


def _rounded(q, half, r):
    k = np.abs(q) - (np.asarray(half, np.float32) - r)
    return length(np.maximum(k, 0.0)) + np.minimum(k.max(axis=1), 0.0) - r


def quilt_grid(x, s):
    """0 on the stitching of the quilt, 1 in the middle of a square; s runs up the side and over the top."""
    a, b = np.abs(np.sin(np.pi * x / 0.135)), np.abs(np.sin(np.pi * s / 0.135))
    return np.minimum(a, b) ** 0.6


def along(q):
    """Path length over the bed, from the mattress's front edge: up is negative, over the top positive."""
    return np.where(q[:, 2] > 2.80, q[:, 2] - 2.76, q[:, 1] - 0.56)


def _cover(material, x0, x1, thick, hem, puff, top) -> Sdf:
    """A cloth over the top of the bed and down its side. Own coordinates are the room's, moved by the origin."""
    origin = np.array([(x0 + x1) / 2, 0.42, 3.24], np.float32)

    def f(q):
        p = q + origin
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        slant = 0.12 * np.clip((y - 0.50) / 0.2, -1.0, 0.0) + 0.04 * np.sin(z * 7)
        wave = 0.010 * np.sin(x * 19 + 1.0) * np.clip((0.55 - y) / 0.3, 0.0, 1.0) + 0.004 * np.sin(x * 23 + z * 9)
        py, pz = y - wave * (z > 2.82), z + wave * 1.6
        # In the (z, y) plane: flat over the top, a quarter circle over the edge, straight down the side.
        over = np.hypot(np.maximum(np.abs(pz - 3.29) - 0.47, 0.0), py - top)
        side = np.hypot(pz - 2.785 + 0.10 * np.maximum(0.50 - py, 0.0), np.maximum(np.abs(py - (hem + top - 0.035) / 2) - (top - 0.035 - hem) / 2, 0.0))
        bend = np.where((pz < 2.82) & (py > top - 0.035), np.abs(np.hypot(pz - 2.82, py - top + 0.035) - 0.035), 1.0)
        d = np.minimum(np.minimum(over, side), bend) - thick
        if puff:
            d = d - puff * quilt_grid(x, along(p))
        left = x0 + slant - x
        return np.maximum(np.maximum(d, left), x - x1)

    return Sdf(material, f, origin, ((x1 - x0) / 2 + 0.12, 0.22, 0.56), slow=0.55, name=material)


def _fold() -> Sdf:
    """The quilt's edge turned back on itself: a soft roll across the bed."""
    origin = np.array([1.97, 0.56, 3.22], np.float32)

    def f(q):
        bump = 0.006 * np.abs(np.sin(q[:, 2] * 23))
        top = capsule(q, (-0.02, 0.055, -0.40), (0.06, 0.065, 0.50), 0.042, 0.048)
        down = capsule(q, (-0.02, 0.055, -0.40), (-0.06, -0.05, -0.475), 0.042, 0.034)
        low = capsule(q, (-0.06, -0.05, -0.475), (-0.10, -0.28, -0.49), 0.034, 0.022)
        return union(top, down, low, k=0.05) - bump

    return Sdf("quilt", f, origin, (0.26, 0.33, 0.56), slow=0.7, name="quilt fold")


def _cushions() -> list:
    def pillow(material, center, half, normal, up, p=2.6):
        a, b, c = half

        def f(q):
            e = np.clip(1 - np.abs(q[:, 0] / a) ** p, 0, 1) * np.clip(1 - np.abs(q[:, 1] / b) ** p, 0, 1)
            return (np.abs(q[:, 2]) - c * np.sqrt(e) - 0.004 + 0.004 * np.sin(q[:, 0] * 31) * np.sin(q[:, 1] * 27)) * 0.8

        return [Sdf(material, f, center, (a, b, c + 0.012), facing(normal, up), slow=0.6)]

    return [pillow("pillow", (1.30, 0.665, 3.22), (0.245, 0.185, 0.080), (0.80, 0.50, -0.45), (-0.55, 1.0, 0.25)),
            pillow("gingham", (1.50, 0.675, 3.40), (0.165, 0.155, 0.065), (0.62, 0.42, -0.70), (-0.45, 1.0, 0.0)),
            pillow("pink pillow", (1.72, 0.72, 3.68), (0.32, 0.175, 0.07), (0.05, 0.25, -1.0), (0.04, 1.0, 0.2))]


def _rabbit_distance(p, flat=False, paw=None):
    """Distance to the rabbit in its own units. flat: as a cut-out, all parts in one plane. paw: where the right
    arm ends, (x, y), if it does not hang."""
    def at(x, y, z):
        return x, y, 0.0 if flat else z

    m = np.stack([np.abs(p[:, 0]), p[:, 1], p[:, 2]], axis=1)    # two sides alike
    body = ellipsoid(p, at(0, 0.080, 0.008), (0.066, 0.084, 0.066))
    head = ellipsoid(p, at(0, 0.205, 0.012), (0.073, 0.064, 0.062))
    arm = capsule(m, at(0.055, 0.130, 0.010), at(0.072, 0.072, 0.050), 0.018, 0.021)
    if paw is not None:
        arm = np.where(p[:, 0] > 0, capsule(p, at(0.050, 0.125, 0.010), at(*paw, 0.010), 0.018, 0.024), arm)
    foot = capsule(m, at(0.055, 0.028, 0.030), at(0.078, 0.030, 0.085), 0.026, 0.029)
    soft = union(union(body, head, k=0.015), arm, foot, k=0.012)
    ear = capsule(m, at(0.052, 0.252, 0.0), at(0.100, 0.225, 0.004), 0.016, 0.022)
    lobe = capsule(m, at(0.100, 0.225, 0.004), at(0.112, 0.135, 0.012), 0.022, 0.029)
    if flat:                    # hanging ears make the shadow's head look like a pair of shoulders: hold them out
        ear, lobe = capsule(m, (0.045, 0.250, 0), (0.100, 0.318, 0), 0.015, 0.022), capsule(m, (0.100, 0.318, 0), (0.150, 0.315, 0), 0.022, 0.024)
    hat = capsule(p, (0, 0.258, 0.0 if flat else 0.004), (0.004, 0.350, 0.0), 0.039, 0.006)
    hat = np.maximum(hat, 0.254 - p[:, 1])
    pompom = length(p - np.array([0.004, 0.362, 0.0], np.float32)) - 0.016
    return np.minimum.reduce([soft, union(ear, lobe, k=0.01), hat, pompom])


def rabbit() -> Sdf:
    def f(q):
        return _rabbit_distance(q / RABBIT_SCALE + np.array([0, 0.19, 0], np.float32)) * RABBIT_SCALE

    x, y, z = RABBIT
    return Sdf("rabbit", f, (x, y + 0.19 * RABBIT_SCALE, z), np.array([0.15, 0.195, 0.125]) * RABBIT_SCALE, RABBIT_AXES, slow=0.85)


PUPPET = (1.88, 0.71, 3.62)     # nearer the wall than the toy: its shadow falls beside the toy, inside the picture
PUPPET_SCALE = 1.40             # the shadow looms a little larger than the toy, or it would be a dozen pixels


def puppet(x, y, raised: float, swing: float) -> np.ndarray:
    """True inside a flat cut-out of the rabbit, upright in the plane z = PUPPET[2]. Only the van's light meets it:
    its shadow can move while the toy sits still."""
    p = np.stack([x - PUPPET[0], y - PUPPET[1], np.zeros(len(x))], axis=1).astype(np.float32) / PUPPET_SCALE
    turn = np.radians(-72 + (102 + 24 * swing) * raised)
    reach = 0.062 + 0.078 * raised
    return _rabbit_distance(p, True, (0.050 + reach * np.cos(turn), 0.125 + reach * np.sin(turn))) < 0
