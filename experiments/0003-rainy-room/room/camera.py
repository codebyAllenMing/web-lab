"""The fixed camera: one ray per pixel. Trimmed copy of experiment 0002's camera.

Axes: +x right along the window wall, +y up, +z from the camera's end of the room to the window wall. Metres.
"""

from __future__ import annotations

import numpy as np

WIDTH, HEIGHT = 270, 480      # portrait 9:16; 1080x1920 at 4x
EYE = (1.64, 1.40, 0.10)
YAW_DEG = -6.0                # negative turns left
HALF = 0.56                   # tangent of half the horizontal field of view
HFOV_DEG = float(np.degrees(2 * np.arctan(HALF)))
HORIZON_FRAC = 0.39           # eye level on the image, from the top: a lens shift, so verticals stay vertical


class Camera:
    """Pinhole camera, level. Pixels are flat, row-major: index = y * width + x, y = 0 at the top."""

    def __init__(self, width=WIDTH, height=HEIGHT, eye=EYE, yaw_deg=YAW_DEG, hfov_deg=HFOV_DEG,
                 horizon=HORIZON_FRAC):
        self.width, self.height, self.n = width, height, width * height
        self.eye = np.asarray(eye, dtype=float)
        yaw = np.radians(yaw_deg)
        self.forward = np.array([np.sin(yaw), 0.0, np.cos(yaw)])
        self.right = np.array([np.cos(yaw), 0.0, -np.sin(yaw)])
        self.up = np.array([0.0, 1.0, 0.0])
        half = np.tan(np.radians(hfov_deg) / 2)
        self.half, self.horizon = half, horizon
        xs = ((np.arange(width) + 0.5) / width * 2 - 1) * half
        ys = (horizon - (np.arange(height) + 0.5) / height) * 2 * half * height / width
        gx, gy = np.meshgrid(xs, ys)
        d = (gx[..., None] * self.right + gy[..., None] * self.up + self.forward).reshape(-1, 3)
        length = np.linalg.norm(d, axis=1)
        self.dirs = d / length[:, None]
        # Solid angle of each pixel: turns a sum over pixels into a surface area (light.bounce).
        self.solid_angle = (2 * half / width) ** 2 / length ** 3

    def project(self, point) -> tuple[float, float]:
        """Where a point of the world appears, as shares of the picture's width and height."""
        d = np.asarray(point, float) - self.eye
        ahead = d @ self.forward
        return ((d @ self.right / ahead / self.half + 1) / 2,
                self.horizon - d[1] / ahead * self.width / (2 * self.half * self.height))
