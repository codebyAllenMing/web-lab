"""Boxes, upright or turned about the vertical, and a flat round Disc. Same slab test as experiment 0002's Box."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

EPS = 1e-4


def rgb(value: str) -> np.ndarray:
    """sRGB '#rrggbb' -> linear RGB."""
    c = np.array([int(value.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4)]) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


@dataclass(frozen=True)
class Box:
    name: str
    lo: tuple
    hi: tuple
    color: str
    turn: float = 0.0   # degrees about the vertical through the middle: at 90 the box's x points along +z

    def axes(self) -> np.ndarray:
        """The box's own x, y, z in the world, as rows."""
        c, s = np.cos(np.radians(self.turn)), np.sin(np.radians(self.turn))
        return np.array([[c, 0.0, s], [0.0, 1.0, 0.0], [-s, 0.0, c]])

    def slabs(self, origins: np.ndarray, dirs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """Distance at which each ray meets each pair of faces: (near, far), both (n, 3)."""
        if self.turn:
            middle, axes = (np.array(self.lo) + np.array(self.hi)) / 2, self.axes()
            origins, dirs = (origins - middle) @ axes.T + middle, dirs @ axes.T
        inv = 1.0 / np.where(np.abs(dirs) < 1e-12, 1e-12, dirs)
        t1, t2 = (np.array(self.lo) - origins) * inv, (np.array(self.hi) - origins) * inv
        return np.minimum(t1, t2), np.maximum(t1, t2)


class Disc(Box):
    """A flat upright cylinder that fills its box, for the rug. The normal of its low rim is only approximate."""

    def slabs(self, origins, dirs):
        near, far = super().slabs(origins, dirs)
        middle, radius = (np.array(self.lo) + np.array(self.hi)) / 2, (self.hi[0] - self.lo[0]) / 2
        o, d = np.broadcast_to(origins - middle, dirs.shape)[:, [0, 2]], dirs[:, [0, 2]]
        a = np.maximum(np.einsum("ij,ij->i", d, d), 1e-12)
        b = np.einsum("ij,ij->i", o, d)
        disc = b * b - a * (np.einsum("ij,ij->i", o, o) - radius ** 2)
        root = np.sqrt(np.maximum(disc, 0.0))
        near[:, 0] = np.where(disc > 0, (-b - root) / a, np.inf)
        far[:, 0] = np.where(disc > 0, (-b + root) / a, -np.inf)
        near[:, 2], far[:, 2] = -np.inf, np.inf
        return near, far


def cast(boxes: list[Box], origin: np.ndarray, dirs: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Nearest hit of rays from one point: distance (inf = miss), normal, box index (-1 = miss)."""
    depth, normal = np.full(len(dirs), np.inf), np.zeros(dirs.shape)
    index = np.full(len(dirs), -1)
    for i, box in enumerate(boxes):
        near, far = box.slabs(origin, dirs)
        t = near.max(axis=1)
        sel = np.flatnonzero((t <= far.min(axis=1)) & (t > EPS) & (t < depth))
        axis = near[sel].argmax(axis=1)
        depth[sel], index[sel] = t[sel], i
        axes = box.axes()
        normal[sel] = axes[axis] * -np.sign(np.einsum("ij,ij->i", dirs[sel], axes[axis]))[:, None]
    return depth, normal, index


def blocked(boxes: list[Box], origins: np.ndarray, dirs: np.ndarray, reach) -> np.ndarray:
    """True where something stands between each origin and `reach` metres along its ray."""
    hit = np.zeros(len(origins), bool)
    todo = np.arange(len(origins))
    reach = np.broadcast_to(reach, len(origins))
    for box in boxes:
        near, far = box.slabs(origins[todo], dirs[todo])
        t_in, t_out = near.max(axis=1), far.min(axis=1)
        now = (t_in <= t_out) & (t_out > EPS) & (t_in < reach[todo])
        hit[todo[now]] = True
        todo = todo[~now]
    return hit
