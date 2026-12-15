"""Phase 1 test scene: a floor, one post, a leaf-shaped card swinging in the wind, a small lamp.

Not part of the final scene. It exercises every core path: static shapes, a moving masked card and
its shadow, a point light, an emissive and a glass material. The post stands where the right-hand
veranda post is in reference/afternoon.png, so `tools.shot --compare afternoon` shows the camera
calibration.
"""

from __future__ import annotations

import numpy as np

from beach import config
from beach.noise import value_noise
from beach.shapes import Box, Card, Plane, Sphere
from beach.types import BaseObject, Material, PointLight, State, rgb

PIVOT = np.array([-0.6, 1.95, 5.0])  # where the leaf hangs from
LAMP = np.array([config.POST_X - 0.40, 2.05, config.POST_Z])


def _planks(P: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """Floor boards running left to right, 14 cm wide, each a slightly different brown."""
    board = np.floor(P[:, 2] / 0.14)
    tone = 0.85 + 0.3 * value_noise(board * 7.31, np.zeros_like(board), 2)
    seam = np.where(P[:, 2] / 0.14 - board < 0.08, 0.55, 1.0)
    return np.asarray(rgb("#b07a4c")) * (tone * seam)[:, None]


def _leaf(u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """A leaf hanging from v = 0: a stem, then a blade that widens and tapers, with notched edges."""
    off = np.abs(u - 0.5)
    half = 0.5 * np.sin(np.pi * np.clip((v - 0.12) / 0.88, 0.0, 1.0)) ** 0.7 * (1.0 - 0.3 * v)
    notch = (np.sin(v * 60.0) > 0.5) & (off > 0.55 * half)
    return ((off < half) & ~notch) | ((off < 0.035) & (v < 0.2))


class Testbed(BaseObject):
    name = "testbed"

    def static_shapes(self):
        w = config.POST_WIDTH / 2
        wood = Material(rgb("#8a5a36"))
        return [
            Plane((0, 0, 0), (0, 1, 0), Material(_planks)),
            Box((config.POST_X - w, 0.0, config.POST_Z - w), (config.POST_X + w, 3.2, config.POST_Z + w), wood),
        ]

    def moving_shapes(self, s: State):
        strength, direction = s.wind(*PIVOT)
        swing = np.radians(6.0 + 30.0 * float(strength))  # the free end is pushed downwind
        across = np.array([-direction[2], 0.0, direction[0]])
        a = 0.55 * across
        b = 1.1 * (np.sin(swing) * direction + np.array([0.0, -np.cos(swing), 0.0]))
        leaf = Material(rgb("#4f9a3a"), translucency=0.45)
        glow = s.events["lantern"]
        return [
            Card(PIVOT - 0.5 * a, a, b, _leaf, leaf),
            Sphere(LAMP, 0.05, Material((1.0, 0.62, 0.22), "emissive", emission=0.15 + 3.0 * glow)),
            Sphere(LAMP, 0.11, Material((0.85, 0.92, 1.0), "glass", alpha=0.15)),
        ]

    def lights(self, s: State):
        glow = s.events["lantern"]
        if glow <= 0.0:
            return []
        return [PointLight(tuple(LAMP), tuple(np.array([1.0, 0.55, 0.22]) * 2.5 * glow), radius=1.2)]
