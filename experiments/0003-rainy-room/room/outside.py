"""What is see-through: the rainy street behind the glass, the sheer curtain, the steam over the mug.

The camera never moves, so the far street is painted straight in image coordinates (u, v: 0..1 across and down).
"""

from __future__ import annotations

import numpy as np

from room.camera import Camera
from room.noise import cell, smoothstep, value
from room.objects import desk, shell
from room.shapes import rgb


def _uv(camera: Camera, idx) -> tuple[np.ndarray, np.ndarray]:
    return (idx % camera.width + 0.5) / camera.width, (idx // camera.width + 0.5) / camera.height


def view(camera: Camera, idx: np.ndarray, t: float) -> np.ndarray:
    u, v = _uv(camera, idx)
    h = np.clip((v - 0.21) / 0.26, 0, 1)[:, None]               # 0 at the top of the window, 1 at the sill
    cloud = value(u * 14, v * 18)[:, None]
    c = rgb("#376ba8") * (1 - h) + rgb("#34537c") * h
    c = c * (0.75 + 0.5 * cloud)
    c += rgb("#3d74b4") * 0.5 * np.exp(-((u - 0.31) / 0.05) ** 2 - ((v - 0.26) / 0.06) ** 2)[:, None]
    trees = smoothstep(0.0, 0.03, v - 0.345 - 0.035 * value(u * 22, v * 0 + 3)) * smoothstep(0.02, 0.0, v - 0.405)
    c = c * (1 - 0.45 * trees[:, None])
    branch = value(u * 60, v * 60) * 0.6 + value(u * 130 + 5, v * 130) * 0.4
    inside = smoothstep(0.02, -0.04, np.hypot((u - 0.115) / 1.0, (v - 0.225) * 0.9) - 0.075)
    c = c * (1 - 0.72 * (smoothstep(0.46, 0.56, branch) * inside)[:, None])
    for x, y, size, power, tint in ((0.281, 0.412, 0.0055, 1.5, (1.0, 0.72, 0.42)), (0.302, 0.412, 0.0055, 1.5, (1.0, 0.72, 0.42)),
                                    (0.143, 0.419, 0.004, 0.45, (1.0, 0.72, 0.45)), (0.169, 0.419, 0.004, 0.45, (1.0, 0.72, 0.45)),
                                    (0.232, 0.404, 0.003, 0.35, (1.0, 0.16, 0.10)), (0.255, 0.405, 0.003, 0.30, (1.0, 0.16, 0.10))):
        dx, dy = (u - x) / size, (v - y) * camera.height / camera.width / size
        glow = np.exp(-(dx ** 2 + dy ** 2)) + 0.10 * np.exp(-(dx ** 2 + dy ** 2) / 16)
        wet = 0.5 * np.exp(-(dx / 0.9) ** 2) * smoothstep(0.012, 0.022, v - y) * smoothstep(0.05, 0.02, v - y) * (0.5 + value(u * 5, v * 260))
        c = c + (power * (glow + wet))[:, None] * np.array(tint)
    # Rain on the glass: short bright trails that slide down, and drops that stay.
    col = np.floor(u * 150)
    speed = 1 + np.floor(3 * cell(col, col * 0 + 2))
    y = v * 9 - t * speed * 30 + 17 * cell(col, col * 0 + 1)
    trail = (cell(col, np.floor(y)) > 0.72) * smoothstep(0.35, 1.0, y - np.floor(y))
    drop = (cell(np.floor(u * 260), np.floor(v * 325)) > 0.955) * (0.4 + 0.6 * cell(np.floor(u * 260) + 9, np.floor(v * 325)))
    return c + (0.05 * trail + 0.09 * drop)[:, None] * np.array([0.55, 0.85, 1.25])


def curtain(camera: Camera, depth: np.ndarray, color: np.ndarray) -> None:
    """A sheer cloth in soft folds on the near side of the window, laid over the finished picture."""
    x = 0.075
    k = (x - camera.eye[0]) / np.where(camera.dirs[:, 0] < -1e-3, camera.dirs[:, 0], -1e-3)
    y, z = camera.eye[1] + camera.dirs[:, 1] * k, camera.eye[2] + camera.dirs[:, 2] * k
    edge = 1.895 - 0.05 * smoothstep(2.3, 0.9, y) + 0.008 * np.sin(y * 9)
    sill = (np.abs(y - 0.96) < 0.05) & (z > 1.797)           # the cloth hangs over the sill, which sticks out
    sel = np.flatnonzero((camera.dirs[:, 0] < -1e-3) & (k < depth + 0.10 * sill) & (z < edge) & (y > 0.755) & (y < 2.47))
    y, z = y[sel], z[sel]
    s = z + 0.010 * np.sin(y * 3.0 + z * 20)
    fold = 0.5 + 0.5 * np.sin(s * 2 * np.pi / 0.068 + 1.0 * np.sin(s * 27))
    (z0, _), (y0, y1) = shell.WIN_Z, shell.WIN_Y
    behind = smoothstep(z0 - 0.10, z0 + 0.02, z) * smoothstep(y0 - 0.05, y0 + 0.05, y) * smoothstep(y1 + 0.05, y1 - 0.1, y)
    d2 = (z - desk.BULB[2]) ** 2 + (y - desk.BULB[1]) ** 2
    light = np.array([0.20, 0.19, 0.27]) + np.array([0.0, 0.06, 0.22]) * behind[:, None]
    light = light + np.array([0.34, 0.17, 0.06]) * (smoothstep(1.30, 0.85, y) * np.exp(-d2 / 0.10))[:, None]
    alpha = (0.46 + 0.36 * fold)[:, None]
    cloth = light * (0.80 + 0.45 * fold)[:, None]
    color[sel] = color[sel] * (1 - alpha) + cloth * alpha


def steam(camera: Camera, depth: np.ndarray, color: np.ndarray, t: float) -> None:
    """Two thin wisps over the mug, on a plane that faces the camera."""
    foot = np.array([desk.MUG[0], desk.TOP + 0.11, desk.MUG[1]])
    reach = (foot - camera.eye) @ camera.forward
    along = camera.dirs @ camera.forward
    P = camera.eye + camera.dirs * (reach / along)[:, None] - foot
    x, y = P @ camera.right, P[:, 1]
    sel = np.flatnonzero((np.abs(x) < 0.07) & (y > 0) & (y < 0.19) & (depth > reach / along))
    x, y = x[sel], y[sel]
    a = np.zeros(len(x))
    for side, phase in ((-0.014, 0.0), (0.016, 2.1)):
        mid = side + (0.008 + 0.10 * y) * np.sin(y * 42 - 2 * np.pi * 8 * t + phase)
        a += np.exp(-((x - mid) / (0.005 + 0.05 * y)) ** 2) * smoothstep(0.0, 0.03, y) * smoothstep(0.19, 0.05, y)
    color[sel] += (0.16 * np.clip(a, 0, 1))[:, None] * np.array([1.0, 0.82, 0.66])


def halo(camera: Camera, color: np.ndarray, at: np.ndarray, size: float, strength: float) -> None:
    """The soft glow the eye sees around a small bright light."""
    d = at - camera.eye
    far2 = np.maximum(1 - (camera.dirs @ (d / np.linalg.norm(d))) ** 2, 0.0) * (d @ d)
    sel = np.flatnonzero(far2 < (3 * size) ** 2)
    color[sel] += (strength * np.exp(-far2[sel] / size ** 2))[:, None] * np.array([1.0, 0.55, 0.20])
