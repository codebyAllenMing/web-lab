"""Shapes: Plane, Box, Cylinder, Sphere, Card. Each has one method that matters,

    intersect(origins, dirs) -> Hit(t, normal, uv)

vectorised over a batch of rays: origins (n, 3) or (3,), dirs (n, 3) unit vectors. t is the distance
along the ray (inf where it misses), normal faces the ray, uv are the shape's own coordinates.
Primary rays and shadow rays both use it, so a shadow always has the shape of what casts it.

bounds() gives an axis-aligned box (lo, hi) used for culling, or None for an infinite shape.
"""

from __future__ import annotations

from typing import Callable, NamedTuple, Optional

import numpy as np

from beach.types import Material

EPS = 1e-4


class Hit(NamedTuple):
    t: np.ndarray       # (n,) distance, inf = miss
    normal: np.ndarray  # (n, 3)
    uv: np.ndarray      # (n, 2)


def _vec(v) -> np.ndarray:
    return np.asarray(v, dtype=float)


def _unit(v) -> np.ndarray:
    v = _vec(v)
    return v / np.linalg.norm(v)


def _safe(d: np.ndarray) -> np.ndarray:
    """d with zeros nudged away from zero, so it can divide."""
    return np.where(np.abs(d) < 1e-12, 1e-12, d)


def _face_ray(normal: np.ndarray, dirs: np.ndarray) -> np.ndarray:
    """Flip normals so they face against the ray."""
    flip = np.einsum("ij,ij->i", normal, dirs) > 0
    return np.where(flip[:, None], -normal, normal)


def rot_axis(axis, degrees: float) -> np.ndarray:
    """3x3 rotation about an axis (Rodrigues). Columns are the rotated x, y, z."""
    x, y, z = _unit(axis)
    a = np.radians(degrees)
    c, s, k = np.cos(a), np.sin(a), 1 - np.cos(a)
    return np.array([
        [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
        [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
        [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
    ])


def rot_x(degrees: float) -> np.ndarray:
    return rot_axis((1, 0, 0), degrees)


def rot_y(degrees: float) -> np.ndarray:
    return rot_axis((0, 1, 0), degrees)


def rot_z(degrees: float) -> np.ndarray:
    return rot_axis((0, 0, 1), degrees)


class Shape:
    material: Material

    def intersect(self, origins: np.ndarray, dirs: np.ndarray) -> Hit:
        raise NotImplementedError

    def bounds(self) -> Optional[tuple[np.ndarray, np.ndarray]]:
        return None


class Plane(Shape):
    """Plane(point, normal, material): infinite. uv = metres along two axes in the plane.

    For a floor (normal +y) uv = (x, z).
    """

    def __init__(self, point, normal, material: Material):
        self.point = _vec(point)
        self.normal = _unit(normal)
        self.material = material
        helper = np.array([0.0, 0.0, 1.0]) if abs(self.normal[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
        self.tu = _unit(np.cross(self.normal, helper))
        self.tv = np.cross(self.tu, self.normal)

    def intersect(self, origins, dirs):
        origins = np.broadcast_to(origins, dirs.shape)
        denom = dirs @ self.normal
        t = ((self.point - origins) @ self.normal) / _safe(denom)
        ok = (np.abs(denom) > 1e-9) & (t > EPS)
        t = np.where(ok, t, np.inf)
        normal = np.where((denom > 0)[:, None], -self.normal, self.normal)
        rel = origins + dirs * np.where(ok, t, 0.0)[:, None] - self.point
        uv = np.stack([rel @ self.tu, rel @ self.tv], axis=1)
        return Hit(t, normal, uv)


class Box(Shape):
    """Box(min, max, material, rot=None, pivot=None): axis-aligned, or rotated by the 3x3 `rot`
    (see rot_x / rot_y / rot_z / rot_axis) about `pivot` (default: the box centre).

    uv = metres along the two box axes of the face that was hit, from the box's min corner.
    """

    def __init__(self, min, max, material: Material, rot=None, pivot=None):
        self.lo = np.minimum(_vec(min), _vec(max))
        self.hi = np.maximum(_vec(min), _vec(max))
        self.material = material
        self.rot = None if rot is None else _vec(rot)
        self.pivot = (self.lo + self.hi) / 2 if pivot is None else _vec(pivot)

    def intersect(self, origins, dirs):
        origins = np.broadcast_to(origins, dirs.shape)
        if self.rot is not None:  # into the box's own frame: R^T (x - pivot) + pivot
            origins = (origins - self.pivot) @ self.rot + self.pivot
            dirs = dirs @ self.rot
        inv = 1.0 / _safe(dirs)
        t1 = (self.lo - origins) * inv
        t2 = (self.hi - origins) * inv
        near, far = np.minimum(t1, t2), np.maximum(t1, t2)
        t_in, t_out = near.max(axis=1), far.min(axis=1)
        ok = t_out >= np.maximum(t_in, EPS)
        inside = t_in <= EPS
        t = np.where(ok, np.where(inside, t_out, t_in), np.inf)
        axis = np.where(inside, far.argmin(axis=1), near.argmax(axis=1))
        rows = np.arange(len(dirs))
        normal = np.zeros(dirs.shape)
        normal[rows, axis] = -np.sign(dirs[rows, axis])
        local = origins + dirs * np.where(ok, t, 0.0)[:, None] - self.lo
        uv = np.stack([local[rows, (axis + 1) % 3], local[rows, (axis + 2) % 3]], axis=1)
        if self.rot is not None:
            normal = normal @ self.rot.T
        return Hit(t, normal, uv)

    def corners(self) -> np.ndarray:
        c = np.array([[x, y, z] for x in (self.lo[0], self.hi[0]) for y in (self.lo[1], self.hi[1])
                      for z in (self.lo[2], self.hi[2])])
        if self.rot is not None:
            c = (c - self.pivot) @ self.rot.T + self.pivot
        return c

    def bounds(self):
        c = self.corners()
        return c.min(axis=0), c.max(axis=0)


class Cylinder(Shape):
    """Cylinder(a, b, radius, material): from point a to point b, with flat caps.

    uv = (angle around the axis as 0..1, height along the axis as 0..1).
    """

    def __init__(self, a, b, radius: float, material: Material):
        self.a, self.b = _vec(a), _vec(b)
        self.radius = float(radius)
        self.material = material
        self.length = float(np.linalg.norm(self.b - self.a))
        self.axis = (self.b - self.a) / self.length
        helper = np.array([0.0, 1.0, 0.0]) if abs(self.axis[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
        self.e1 = _unit(np.cross(helper, self.axis))
        self.e2 = np.cross(self.axis, self.e1)

    def intersect(self, origins, dirs):
        origins = np.broadcast_to(origins, dirs.shape)
        oc = origins - self.a
        d_par, o_par = dirs @ self.axis, oc @ self.axis
        d_perp = dirs - d_par[:, None] * self.axis
        o_perp = oc - o_par[:, None] * self.axis
        A = np.einsum("ij,ij->i", d_perp, d_perp)
        B = 2 * np.einsum("ij,ij->i", d_perp, o_perp)
        C = np.einsum("ij,ij->i", o_perp, o_perp) - self.radius ** 2
        disc = B * B - 4 * A * C
        root = np.sqrt(np.maximum(disc, 0.0))
        A2 = 2 * np.where(A < 1e-12, 1e-12, A)
        best = np.full(len(dirs), np.inf)
        cap = np.zeros(len(dirs))  # 0 = side, -1 = cap at a, +1 = cap at b
        for ts in ((-B - root) / A2, (-B + root) / A2):  # the side
            h = o_par + ts * d_par
            ok = (disc >= 0) & (A >= 1e-12) & (ts > EPS) & (h >= 0) & (h <= self.length) & (ts < best)
            best = np.where(ok, ts, best)
        for sign, height in ((-1.0, 0.0), (1.0, self.length)):  # the caps
            ts = (height - o_par) / _safe(d_par)
            r = o_perp + ts[:, None] * d_perp
            ok = (ts > EPS) & (np.einsum("ij,ij->i", r, r) <= self.radius ** 2) & (ts < best)
            best = np.where(ok, ts, best)
            cap = np.where(ok, sign, cap)
        hit = np.isfinite(best)
        tt = np.where(hit, best, 0.0)
        radial = o_perp + tt[:, None] * d_perp
        normal = np.where((cap == 0)[:, None], radial / self.radius, cap[:, None] * self.axis)
        angle = np.arctan2(radial @ self.e2, radial @ self.e1) / (2 * np.pi) + 0.5
        uv = np.stack([angle, (o_par + tt * d_par) / self.length], axis=1)
        return Hit(best, _face_ray(normal, dirs), uv)

    def bounds(self):
        pad = self.radius * np.sqrt(np.maximum(1 - self.axis ** 2, 0.0))  # exact for a capped cylinder
        return np.minimum(self.a, self.b) - pad, np.maximum(self.a, self.b) + pad


class Sphere(Shape):
    """Sphere(center, radius, material). uv = (longitude 0..1, latitude 0 at the top .. 1)."""

    def __init__(self, center, radius: float, material: Material):
        self.center = _vec(center)
        self.radius = float(radius)
        self.material = material

    def intersect(self, origins, dirs):
        origins = np.broadcast_to(origins, dirs.shape)
        oc = origins - self.center
        b = np.einsum("ij,ij->i", oc, dirs)
        c = np.einsum("ij,ij->i", oc, oc) - self.radius ** 2
        disc = b * b - c
        root = np.sqrt(np.maximum(disc, 0.0))
        t0, t1 = -b - root, -b + root
        t = np.where(t0 > EPS, t0, t1)
        ok = (disc >= 0) & (t > EPS)
        t = np.where(ok, t, np.inf)
        normal = (oc + dirs * np.where(ok, t, 0.0)[:, None]) / self.radius
        uv = np.stack([np.arctan2(normal[:, 2], normal[:, 0]) / (2 * np.pi) + 0.5,
                       np.arccos(np.clip(normal[:, 1], -1, 1)) / np.pi], axis=1)
        return Hit(t, _face_ray(normal, dirs), uv)

    def bounds(self):
        return self.center - self.radius, self.center + self.radius


class Card(Shape):
    """Card(origin, a, b, mask, material): the flat patch origin + u*a + v*b, 0 <= u, v <= 1, cut out
    by mask(u, v) -> bool array (None = the whole patch). Two-sided. uv = (u, v).

    The same mask answers primary rays and shadow rays, so a leaf's shadow is leaf-shaped.
    """

    def __init__(self, origin, a, b, mask: Optional[Callable], material: Material):
        self.origin, self.a, self.b = _vec(origin), _vec(a), _vec(b)
        self.mask = mask
        self.material = material
        n = np.cross(self.a, self.b)
        self.normal = n / np.linalg.norm(n)
        bn, na = np.cross(self.b, self.normal), np.cross(self.normal, self.a)
        self.a_dual = bn / (self.a @ bn)   # u = (P - origin) . a_dual
        self.b_dual = na / (self.b @ na)   # v = (P - origin) . b_dual

    def intersect(self, origins, dirs):
        origins = np.broadcast_to(origins, dirs.shape)
        denom = dirs @ self.normal
        t = ((self.origin - origins) @ self.normal) / _safe(denom)
        rel = origins + dirs * t[:, None] - self.origin
        u, v = rel @ self.a_dual, rel @ self.b_dual
        ok = (np.abs(denom) > 1e-9) & (t > EPS) & (u >= 0) & (u <= 1) & (v >= 0) & (v <= 1)
        if self.mask is not None and ok.any():
            idx = np.flatnonzero(ok)
            ok[idx] = np.asarray(self.mask(u[idx], v[idx]), dtype=bool)
        t = np.where(ok, t, np.inf)
        normal = np.where((denom > 0)[:, None], -self.normal, self.normal)
        return Hit(t, normal, np.stack([u, v], axis=1))

    def bounds(self):
        c = np.array([self.origin, self.origin + self.a, self.origin + self.b, self.origin + self.a + self.b])
        return c.min(axis=0) - 1e-3, c.max(axis=0) + 1e-3
