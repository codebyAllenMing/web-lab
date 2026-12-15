"""The fixed camera: one ray per pixel, and projection of world points back to the screen."""

from __future__ import annotations

from typing import Optional

import numpy as np

from beach import config


class Camera:
    """Pinhole camera. Pixels are flat, row-major: index = y * width + x, y = 0 at the top."""

    def __init__(self, width=config.WIDTH, height=config.HEIGHT, eye=(0.0, config.EYE_HEIGHT, 0.0),
                 yaw_deg=config.CAM_YAW_DEG, pitch_deg=config.CAM_PITCH_DEG, hfov_deg=config.HFOV_DEG,
                 shift_y=config.CAM_SHIFT_Y):
        self.width, self.height = width, height
        self.eye = np.asarray(eye, dtype=float)
        yaw, pitch = np.radians(yaw_deg), np.radians(pitch_deg)
        # yaw 0, pitch 0 looks along +z (west); positive yaw turns right (+x), positive pitch up.
        self.forward = np.array([np.sin(yaw) * np.cos(pitch), np.sin(pitch), np.cos(yaw) * np.cos(pitch)])
        self.right = np.array([np.cos(yaw), 0.0, -np.sin(yaw)])
        self.up = np.cross(self.forward, self.right)  # left-handed axes: forward x right = up
        self.focal = 1.0 / np.tan(np.radians(hfov_deg) / 2)  # in half-widths
        self.aspect = width / height
        # Lens shift: where the view axis meets the image, in half-heights above the centre. With a
        # level camera this is where the horizon is, and vertical edges stay vertical on screen.
        self.shift_y = shift_y

        xs = (np.arange(width) + 0.5) / width * 2 - 1            # -1 .. 1, left to right
        ys = (1 - (np.arange(height) + 0.5) / height * 2 - shift_y) / self.aspect  # top to bottom
        gx, gy = np.meshgrid(xs, ys)
        d = (gx[..., None] * self.right + gy[..., None] * self.up + self.focal * self.forward).reshape(-1, 3)
        self.dirs = d / np.linalg.norm(d, axis=1, keepdims=True)
        self.n = width * height

    def project(self, points) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """World points (n, 3) -> pixel x, pixel y (fractional, y down) and depth along the view axis.

        Points with depth <= 0 are behind the camera; their x, y are meaningless.
        """
        rel = np.atleast_2d(np.asarray(points, dtype=float)) - self.eye
        z = rel @ self.forward
        zs = np.where(np.abs(z) < 1e-9, 1e-9, z)
        nx = self.focal * (rel @ self.right) / zs
        ny = self.focal * (rel @ self.up) / zs * self.aspect + self.shift_y
        return (nx + 1) / 2 * self.width, (1 - ny) / 2 * self.height, z

    def screen_rect(self, bounds) -> Optional[tuple[int, int, int, int]]:
        """Pixel rectangle (x0, x1, y0, y1), end-exclusive, covering a world box; None if off screen.

        bounds = (lo, hi) or None for an infinite shape (the whole screen).
        """
        full = (0, self.width, 0, self.height)
        if bounds is None:
            return full
        lo, hi = bounds
        corners = np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
        px, py, z = self.project(corners)
        if (z <= 0.05).all():
            return None
        if (z <= 0.05).any():  # straddles the camera plane: do not try to be clever
            return full
        x0, x1 = max(int(np.floor(px.min())) - 1, 0), min(int(np.ceil(px.max())) + 1, self.width)
        y0, y1 = max(int(np.floor(py.min())) - 1, 0), min(int(np.ceil(py.max())) + 1, self.height)
        if x0 >= x1 or y0 >= y1:
            return None
        return x0, x1, y0, y1

    def rect_pixels(self, rect) -> np.ndarray:
        """Flat pixel indices inside a rectangle from screen_rect()."""
        x0, x1, y0, y1 = rect
        if (x0, x1, y0, y1) == (0, self.width, 0, self.height):
            return np.arange(self.n)
        return (np.arange(y0, y1)[:, None] * self.width + np.arange(x0, x1)[None, :]).ravel()


# --- From the reference image to the world ----------------------------------------------------------
# For objects: measure a feature on reference/afternoon.png in per cent of the image width (x) or
# height (y, from the top), choose its depth z, and get metres. Valid for the default camera only:
# level, at (0, EYE_HEIGHT, 0), looking along +z, with the lens shift that puts the horizon at 44 %.
FOCAL = 1.0 / np.tan(np.radians(config.HFOV_DEG) / 2)
ASPECT = config.WIDTH / config.HEIGHT


def x_at(percent: float, z: float) -> float:
    """World x of a point seen at `percent` of the image width, at depth z."""
    return (percent / 100.0 * 2.0 - 1.0) * z / FOCAL


def y_at(percent: float, z: float) -> float:
    """World y of a point seen at `percent` of the image height (from the top), at depth z."""
    return config.EYE_HEIGHT + (1.0 - percent / 100.0 * 2.0 - config.CAM_SHIFT_Y) * z / (FOCAL * ASPECT)


def z_on_floor(percent: float, y: float = 0.0) -> float:
    """Depth of the point at height y (default: the veranda floor) seen at `percent` of the image height."""
    return (config.EYE_HEIGHT - y) * FOCAL * ASPECT / (percent / 100.0 * 2.0 - 1.0 + config.CAM_SHIFT_Y)
