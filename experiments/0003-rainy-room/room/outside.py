"""What is see-through: the rainy street behind the glass, the sheer curtain, the steam over the mug.

The camera never moves, so the far street is painted straight in image coordinates (u, v: 0..1 across and down).
"""

from __future__ import annotations

import numpy as np

from room import extras, traffic
from room.camera import Camera
from room.noise import cell, smoothstep, value
from room.objects import desk, shell
from room.shapes import rgb


def _uv(camera: Camera, idx) -> tuple[np.ndarray, np.ndarray]:
    return (idx % camera.width + 0.5) / camera.width, (idx // camera.width + 0.5) / camera.height


WARM = np.array([1.0, 0.72, 0.42])


def beam(car: traffic.Seen, d: np.ndarray) -> np.ndarray:
    """Strength of a car's light in directions d (away from the lamp): full ahead, nothing behind."""
    return car.strength * smoothstep(0.0, 0.68, car.side * d[:, 2])


def through_glass(P: np.ndarray, lamp: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Where the line from each point to the lamp crosses the glass: (y, z, whether inside the opening)."""
    k = (shell.GLASS_X - P[:, 0]) / (lamp[0] - P[:, 0])
    y, z = P[:, 1] + (lamp[1] - P[:, 1]) * k, P[:, 2] + (lamp[2] - P[:, 2]) * k
    (z0, z1), (y0, y1) = shell.WIN_Z, shell.WIN_Y
    edge = 0.06                                              # the lamp has some width
    return y, z, (k > 0) & (y > y0 - edge) & (y < y1 + edge) & (z > z0 - edge) & (z < z1 + edge)


def drops(y: np.ndarray, z: np.ndarray, t: float, width: float) -> np.ndarray:
    """0..1: water running down the glass in tracks of this width (metres). Every track moves a whole number of its
    own periods per loop, so the end meets the start."""
    z = z + 0.004 * np.sin(y * 23)
    track = np.floor(z / width)
    across = 1 - (2 * (z / width - track) - 1) ** 2
    period, tall = 16, 0.20
    turns = 1 + np.floor(3 * cell(track, track * 0 + 2))
    run = y / tall + turns * period * t + 17 * cell(track, track * 0 + 1)
    row = np.floor(run)
    return (cell(track + 31, np.mod(row, period)) > 0.70) * (1 - (run - row)) ** 1.5 * across


def view(camera: Camera, idx: np.ndarray, t: float, cars: list[traffic.Seen]) -> np.ndarray:
    u, v = _uv(camera, idx)
    h = np.clip((v - 0.21) / 0.26, 0, 1)[:, None]               # 0 at the top of the window, 1 at the sill
    cloud = value(u * 14, v * 18)[:, None]
    c = rgb("#376ba8") * (1 - h) + rgb("#34537c") * h
    c = c * (0.75 + 0.5 * cloud)
    c += rgb("#3d74b4") * 0.5 * np.exp(-((u - 0.31) / 0.05) ** 2 - ((v - 0.26) / 0.06) ** 2)[:, None]
    trees = smoothstep(0.0, 0.03, v - 0.345 - 0.035 * value(u * 22, v * 0 + 3)) * smoothstep(0.02, 0.0, v - 0.405)
    c = c * (1 - 0.45 * trees[:, None])
    sway = 0.0012 * np.sin(2 * np.pi * 7 * t + v * 20) + 0.0008 * np.sin(2 * np.pi * 16 * t + u * 50)
    branch = value((u + sway) * 60, v * 60) * 0.6 + value((u + sway) * 130 + 5, v * 130) * 0.4
    inside = smoothstep(0.02, -0.04, np.hypot((u - 0.115) / 1.0, (v - 0.225) * 0.9) - 0.075)
    c = c * (1 - 0.72 * (smoothstep(0.46, 0.56, branch) * inside)[:, None])

    def lamp(x, y, size, power, tint):
        dx, dy = (u - x) / size, (v - y) * camera.height / camera.width / size
        glow = np.exp(-(dx ** 2 + dy ** 2)) + 0.10 * np.exp(-(dx ** 2 + dy ** 2) / 16)
        ripple = 0.5 + value(u * 5, v * 260 + 40 * np.sin(2 * np.pi * 3 * t))
        wet = 0.5 * np.exp(-(dx / 0.9) ** 2) * smoothstep(0.012, 0.022, v - y) * smoothstep(0.05, 0.02, v - y) * ripple
        return (power * (glow + wet))[:, None] * np.array(tint)

    c = c + lamp(0.143, 0.405, 0.0035, 0.30, WARM)               # a window across the street: somebody else is up
    for car in cars:
        # The body: a dark shape that slides by; then the lamps on the end that faces us, and the lit wet road.
        back = car.z - car.side * 4.2
        u0, u1 = sorted(camera.project((traffic.STREET_X, 0.8, z))[0] if z > 2 else -1.0 for z in (car.z, back))
        v0, v1 = (camera.project((traffic.STREET_X, y, max(car.z, 3.0)))[1] for y in (1.25 * car.height + 0.45, 0.15))
        body = smoothstep(u0 - 0.006, u0 + 0.010, u) * smoothstep(u1 + 0.006, u1 - 0.010, u)
        c = c * (1 - 0.65 * (body * smoothstep(v0 - 0.004, v0 + 0.012, v) * smoothstep(v1 + 0.01, v1, v)))[:, None]
        faces, power, tint = (back, 0.8, (1.0, 0.13, 0.07)) if car.side > 0 else (car.z, 2.6, WARM)
        for x in (-0.65, 0.65):
            if faces > 2.5:
                c = c + lamp(*camera.project((traffic.STREET_X + x, car.height, faces)), 0.0065, power * car.strength, tint)
        ahead = car.z + car.side * 4.0
        if ahead > 2.5:
            pu, pv = camera.project((traffic.STREET_X, 0.0, ahead))
            c = c + (0.35 * car.strength * np.exp(-((u - pu) / 0.07) ** 2 - ((v - pv) / 0.035) ** 2))[:, None] * WARM

    # Rain in the air: thin fast streaks.
    period = 32
    col = np.floor((u + 0.05 * v) * 270)
    fall = v * 14 - (7 + np.floor(4 * cell(col, col * 0 + 12))) * period * t + 19 * cell(col, col * 0 + 11)
    streak = (cell(col + 77, np.mod(np.floor(fall), period)) > 0.80) * np.sin(np.pi * (fall - np.floor(fall)))
    c = c + (0.035 * streak)[:, None] * np.array([0.55, 0.85, 1.25])

    # On the glass: standing drops, running ones, mist toward the edges of the panes.
    k = (shell.GLASS_X - camera.eye[0]) / camera.dirs[idx, 0]
    y, z = camera.eye[1] + camera.dirs[idx, 1] * k, camera.eye[2] + camera.dirs[idx, 2] * k
    still = (cell(np.floor(u * 260), np.floor(v * 325)) > 0.955) * (0.4 + 0.6 * cell(np.floor(u * 260) + 9, np.floor(v * 325)))
    water = 0.12 * drops(y, z, t, 0.016) + 0.09 * still
    (z0, _), (y0, y1) = shell.WIN_Z, shell.WIN_Y
    pane = (y1 - y0 - 0.09) / 3
    low = 1 - np.mod(y - y0 - 0.045, pane) / pane                 # 1 at the bottom of each pane
    mist = 0.35 + 0.45 * low ** 2 + 0.25 * value(z * 9, y * 9)
    written = extras.on_glass(y, z)
    c = c + (water + 0.010 * mist + 0.008 * written)[:, None] * np.array([0.55, 0.85, 1.25])
    # Wet, misted glass scatters light mostly onward: it glows for a car that comes toward us, hardly for one that leaves.
    G = np.stack([np.full(len(y), shell.GLASS_X), y, z], axis=1)
    onward = camera.dirs[idx]
    for car in cars:
        d = G - np.array([traffic.STREET_X, car.height, car.z])
        dist = np.linalg.norm(d, axis=1)
        d /= dist[:, None]
        toward = -np.einsum("ij,ij->i", d, onward)
        light = beam(car, d) * d[:, 0] * 34 / dist ** 2 * (0.06 + 0.94 * smoothstep(0.55, 1.0, toward))
        c = c + (light * (0.30 * mist + 1.2 * water))[:, None] * WARM
        c = c + (light * smoothstep(0.55, 0.9, toward) * 0.36 * written)[:, None] * np.array([1.0, 0.82, 0.62])
    return c


def flame(t: float) -> float:
    """The candle's strength, about 1. Whole numbers of cycles per loop."""
    return 1 + sum(a * np.sin(2 * np.pi * n * t + p) for n, a, p in
                   ((11, 0.05, 0.3), (37, 0.06, 1.9), (83, 0.05, 4.0), (149, 0.05, 0.8), (211, 0.04, 2.6)))


def curtain(camera: Camera, depth: np.ndarray, color: np.ndarray, t: float, cars: list[traffic.Seen]) -> None:
    """A sheer cloth in soft folds on the near side of the window, laid over the finished picture."""
    x = 0.075
    k = (x - camera.eye[0]) / np.where(camera.dirs[:, 0] < -1e-3, camera.dirs[:, 0], -1e-3)
    y, z = camera.eye[1] + camera.dirs[:, 1] * k, camera.eye[2] + camera.dirs[:, 2] * k
    breath = 0.5 * np.sin(2 * np.pi * 4 * t) + 0.5 * np.sin(2 * np.pi * 7 * t + 1.3)     # a draught, stronger lower down
    drift = 0.010 * breath * smoothstep(2.4, 0.8, y)
    edge = 1.895 - 0.05 * smoothstep(2.3, 0.9, y) + 0.008 * np.sin(y * 9) + drift
    sill = (np.abs(y - 0.96) < 0.05) & (z > 1.797)           # the cloth hangs over the sill, which sticks out
    sel = np.flatnonzero((camera.dirs[:, 0] < -1e-3) & (k < depth + 0.10 * sill) & (z < edge) & (y > 0.755) & (y < 2.47))
    y, z, drift = y[sel], z[sel], drift[sel]
    s = z - drift + 0.010 * np.sin(y * 3.0 + z * 20)
    fold = 0.5 + 0.5 * np.sin(s * 2 * np.pi / 0.068 + 1.0 * np.sin(s * 27))
    (z0, _), (y0, y1) = shell.WIN_Z, shell.WIN_Y
    behind = smoothstep(z0 - 0.10, z0 + 0.02, z) * smoothstep(y0 - 0.05, y0 + 0.05, y) * smoothstep(y1 + 0.05, y1 - 0.1, y)
    d2 = (z - desk.BULB[2]) ** 2 + (y - desk.BULB[1]) ** 2
    light = np.array([0.20, 0.19, 0.27]) + np.array([0.0, 0.06, 0.22]) * behind[:, None]
    light = light + np.array([0.34, 0.17, 0.06]) * (smoothstep(1.30, 0.85, y) * np.exp(-d2 / 0.10))[:, None]
    P = np.stack([np.full(len(y), x), y, z], axis=1)
    for car in cars:
        lamp = np.array([traffic.STREET_X, car.height, car.z])
        gy, gz, _ = through_glass(P, lamp)
        (z0, z1), (y0, y1) = shell.WIN_Z, shell.WIN_Y
        lit = (smoothstep(z0 - 0.04, z0 + 0.10, gz) * smoothstep(z1 + 0.04, z1 - 0.10, gz)
               * smoothstep(y0 - 0.04, y0 + 0.10, gy) * smoothstep(y1 + 0.04, y1 - 0.10, gy))
        d = P - lamp
        dist = np.linalg.norm(d, axis=1)
        light = light + (lit * beam(car, d / dist[:, None]) * d[:, 0] / dist ** 3 * 45)[:, None] * WARM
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
    for side, phase, n in ((-0.014, 0.0, 9), (0.016, 2.1, 11)):
        mid = side + (0.006 + 0.08 * y) * np.sin(y * 42 - 2 * np.pi * n * t + phase)
        mid = mid + 0.05 * y * np.sin(y * 19 - 2 * np.pi * 4 * t + 2 * phase)
        a += (0.75 + 0.25 * np.sin(y * 30 - 2 * np.pi * (n + 4) * t + phase)) * np.exp(-((x - mid) / (0.005 + 0.05 * y)) ** 2) * smoothstep(0.0, 0.03, y) * smoothstep(0.19, 0.05, y)
    color[sel] += (0.16 * np.clip(a, 0, 1))[:, None] * np.array([1.0, 0.82, 0.66])


def halo(camera: Camera, color: np.ndarray, at: np.ndarray, size: float, strength: float) -> None:
    """The soft glow the eye sees around a small bright light."""
    d = at - camera.eye
    far2 = np.maximum(1 - (camera.dirs @ (d / np.linalg.norm(d))) ** 2, 0.0) * (d @ d)
    sel = np.flatnonzero(far2 < (3 * size) ** 2)
    color[sel] += (strength * np.exp(-far2[sel] / size ** 2))[:, None] * np.array([1.0, 0.55, 0.20])
