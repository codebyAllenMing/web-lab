"""Shapes and the two questions asked of them: what does a ray hit first, and is anything in the way.

Every shape is a box in a frame of its own (origin, axes, half sizes); what is inside the box differs: the box
itself, an upright disc, an ellipsoid, or a distance function (Sdf) walked along the ray, for soft things.
Appearance is only a name here (`material`); room/palette.py turns it into colour, so that colours can be changed
without tracing the light again.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Callable

import numpy as np

EPS = 1e-4
CHUNK = 1 << 15
_POOL = ThreadPoolExecutor(6)


def rgb(value: str) -> np.ndarray:
    """sRGB '#rrggbb' -> linear RGB."""
    c = np.array([int(value.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def turned(degrees: float) -> np.ndarray:
    """Own axes (rows) after a turn about the vertical: at 90 the shape's x points along +z."""
    c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
    return np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])


def facing(z, up=(0.0, 1.0, 0.0)) -> np.ndarray:
    """Own axes (rows) with z along the given direction and y as near to `up` as that allows."""
    z = np.asarray(z, float) / np.linalg.norm(z)
    y = np.asarray(up, float) - z * (np.asarray(up, float) @ z)
    y /= np.linalg.norm(y)
    return np.array([np.cross(y, z), y, z])


class Shape:
    def __init__(self, material: str, origin, half, axes=None, name: str = ""):
        self.material, self.name = material, name or material
        self.origin = np.asarray(origin, np.float32)
        self.half = np.asarray(half, np.float32)
        self.axes = np.eye(3, dtype=np.float32) if axes is None else np.asarray(axes, np.float32)
        self.straight = axes is None

    def local(self, P: np.ndarray) -> np.ndarray:
        return P - self.origin if self.straight else (P - self.origin) @ self.axes.T

    def corners(self) -> np.ndarray:
        signs = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], np.float32)
        return (signs * self.half) @ self.axes + self.origin

    def enter(self, o: np.ndarray, d: np.ndarray) -> np.ndarray:
        """Distance along each ray to the shape; inf = miss."""
        o = self.local(o)
        d = d if self.straight else d @ self.axes.T
        near, far = slabs(-self.half, self.half, o, d)
        t = np.full(len(d), np.inf, np.float32)
        sel = np.flatnonzero((near <= far) & (far > EPS))
        if len(sel):
            t[sel] = self.inside(o[sel] if len(o) > 1 else np.broadcast_to(o, (len(sel), 3)), d[sel],
                                 np.maximum(near[sel], 0.0), far[sel])
        return t

    def inside(self, o, d, near, far) -> np.ndarray:
        return near

    def normal(self, P: np.ndarray) -> np.ndarray:
        return self.own_normal(self.local(P)) @ self.axes

    def own_normal(self, q: np.ndarray) -> np.ndarray:
        axis = (np.abs(q) - self.half).argmax(axis=1)
        n = np.zeros(q.shape, np.float32)
        rows = np.arange(len(q))
        n[rows, axis] = np.sign(q[rows, axis])
        return n


class Box(Shape):
    """Box(material, lo, hi, turn in degrees about the vertical)."""

    def __init__(self, material, lo, hi, turn: float = 0.0, name: str = ""):
        lo, hi = np.asarray(lo, float), np.asarray(hi, float)
        super().__init__(material, (lo + hi) / 2, (hi - lo) / 2, turned(turn) if turn else None, name)


class Ellipsoid(Shape):
    def inside(self, o, d, near, far):
        o, d = o / self.half, d / self.half
        a, b = np.einsum("ij,ij->i", d, d), np.einsum("ij,ij->i", o, d)
        disc = b * b - a * (np.einsum("ij,ij->i", o, o) - 1.0)
        root = np.sqrt(np.maximum(disc, 0.0))
        t = (-b - root) / a
        return np.where((disc > 0) & (t > EPS), t, np.inf)

    def own_normal(self, q):
        n = q / self.half ** 2
        return n / np.linalg.norm(n, axis=1, keepdims=True)


class Disc(Shape):
    """An upright cylinder: half = (radius, half height, radius)."""

    def inside(self, o, d, near, far):
        ox, oz, dx, dz = o[:, 0], o[:, 2], d[:, 0], d[:, 2]
        a = np.maximum(dx * dx + dz * dz, 1e-12)
        b = ox * dx + oz * dz
        disc = b * b - a * (ox * ox + oz * oz - self.half[0] ** 2)
        root = np.sqrt(np.maximum(disc, 0.0))
        with np.errstate(divide="ignore"):
            y1, y2 = (-self.half[1] - o[:, 1]) / d[:, 1], (self.half[1] - o[:, 1]) / d[:, 1]
        t_in = np.maximum((-b - root) / a, np.minimum(y1, y2))
        t_out = np.minimum((-b + root) / a, np.maximum(y1, y2))
        return np.where((disc > 0) & (t_in <= t_out) & (t_out > EPS), np.maximum(t_in, 0.0), np.inf)

    def own_normal(self, q):
        side = np.hypot(q[:, 0], q[:, 2]) / self.half[0] > np.abs(q[:, 1]) / self.half[1]
        n = np.stack([q[:, 0] * side, np.sign(q[:, 1]) * ~side, q[:, 2] * side], axis=1)
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


class Sdf(Shape):
    """Sdf(material, distance function of own coordinates, origin, half). `slow` < 1 where the function is no
    true distance but bent or embossed, so the walk does not step through it."""

    def __init__(self, material, f: Callable, origin, half, axes=None, slow: float = 0.9, name: str = ""):
        super().__init__(material, origin, half, axes, name)
        self.f, self.slow = f, slow

    def inside(self, o, d, near, far):
        t, out = near.copy(), np.full(len(near), np.inf, np.float32)
        go = np.arange(len(t))
        for _ in range(64):
            dist = self.f(o[go] + d[go] * t[go, None])
            hit = dist < 0.0012
            out[go[hit]] = t[go[hit]]
            t[go] += np.maximum(dist * self.slow, 0.0012)
            go = go[~hit & (t[go] < far[go])]
            if not len(go):
                break
        return out

    def own_normal(self, q):
        e = 0.0025
        n = sum(np.array(k, np.float32) * self.f(q + e * np.array(k, np.float32))[:, None]
                for k in ((1, -1, -1), (-1, -1, 1), (-1, 1, -1), (1, 1, 1)))
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def slabs(lo, hi, o, d) -> tuple[np.ndarray, np.ndarray]:
    inv = 1.0 / np.where(np.abs(d) < 1e-9, np.float32(1e-9), d)
    t1, t2 = (lo - o) * inv, (hi - o) * inv
    a, b = np.minimum(t1, t2), np.maximum(t1, t2)
    return (np.maximum(np.maximum(a[:, 0], a[:, 1]), a[:, 2]), np.minimum(np.minimum(b[:, 0], b[:, 1]), b[:, 2]))


class Scene:
    """Groups of shapes. Rays that miss a group's box skip all that is in it."""

    def __init__(self, groups: list[list[Shape]]):
        self.shapes = [s for g in groups for s in g]
        self.groups, start = [], 0
        for g in groups:
            c = np.concatenate([s.corners() for s in g])
            self.groups.append((c.min(axis=0) - 1e-3, c.max(axis=0) + 1e-3, start, g))
            start += len(g)

    def cast(self, eye: np.ndarray, dirs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Nearest hit of rays from one point: distance (inf = miss) and index of the shape (-1 = miss)."""
        eye = eye.astype(np.float32)[None]

        def part(d):
            depth, index = np.full(len(d), np.inf, np.float32), np.full(len(d), -1, np.int32)
            for lo, hi, start, group in self.groups:
                near, far = slabs(lo, hi, eye, d)
                sel = np.flatnonzero((near <= far) & (far > 0) & (near < depth))
                if not len(sel):
                    continue
                for i, shape in enumerate(group, start):
                    t = shape.enter(eye, d[sel])
                    closer = t < depth[sel]
                    depth[sel[closer]], index[sel[closer]] = t[closer], i
            return depth, index

        out = list(_POOL.map(part, _chunks(dirs.astype(np.float32))))
        return np.concatenate([a for a, _ in out]), np.concatenate([b for _, b in out])

    def blocked(self, o: np.ndarray, d: np.ndarray, reach) -> np.ndarray:
        """True where something stands between each origin and `reach` metres along its ray."""
        reach = np.broadcast_to(np.asarray(reach, np.float32), len(o))

        def part(args):
            o, d, reach = args
            hit = np.zeros(len(o), bool)
            todo = np.arange(len(o))
            for lo, hi, _, group in self.groups:
                near, far = slabs(lo, hi, o[todo], d[todo])
                sel = todo[(near <= far) & (far > EPS) & (near < reach[todo])]
                for shape in group:
                    if not len(sel):
                        break
                    if shape.material in UNSHADOWING:
                        continue
                    now = shape.enter(o[sel], d[sel]) < reach[sel]
                    hit[sel[now]] = True
                    sel = sel[~now]
                todo = todo[~hit[todo]]
            return hit

        parts = zip(_chunks(o.astype(np.float32)), _chunks(d.astype(np.float32)), _chunks(reach))
        return np.concatenate(list(_POOL.map(part, parts)) or [np.zeros(0, bool)])


UNSHADOWING = {"bulb", "flame", "lampshade"}   # light starts inside these


def _chunks(a: np.ndarray) -> list[np.ndarray]:
    return [a[i:i + CHUNK] for i in range(0, len(a), CHUNK)]


# --- Distance functions, for Sdf. q is (n, 3) in metres. --------------------------------------------------------

def length(q) -> np.ndarray:
    return np.sqrt(np.einsum("ij,ij->i", q, q))


def ellipsoid(q, center, radii) -> np.ndarray:
    q = q - np.asarray(center, np.float32)
    r = np.asarray(radii, np.float32)
    k0, k1 = length(q / r), length(q / (r * r))
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)


def capsule(q, a, b, r0, r1=None) -> np.ndarray:
    """A rod from a to b with round ends; its radius goes from r0 to r1."""
    a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
    h = np.clip((q - a) @ (b - a) / ((b - a) @ (b - a)), 0.0, 1.0)
    return length(q - a - h[:, None] * (b - a)) - (r0 if r1 is None else r0 + (r1 - r0) * h)


def slab(q, center, half, r=0.0) -> np.ndarray:
    """A box with edges rounded by r (inside the given half sizes)."""
    k = np.abs(q - np.asarray(center, np.float32)) - (np.asarray(half, np.float32) - r)
    return length(np.maximum(k, 0.0)) + np.minimum(k.max(axis=1), 0.0) - r


def union(*d, k: float = 0.0) -> np.ndarray:
    """Union of distances; with k > 0 the joints are blended over about k metres."""
    out = d[0]
    for other in d[1:]:
        if k > 0:
            h = np.clip(0.5 + 0.5 * (other - out) / k, 0.0, 1.0)
            out = other + (out - other) * h - k * h * (1 - h)
        else:
            out = np.minimum(out, other)
    return out
