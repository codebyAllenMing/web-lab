"""Second version of the room, as a blockout: window opposite the camera, upstairs, a rainy dusk over a city, 9:16.

    uv run python -m tools.blockout                     # quiet, and with a car to the right, ahead and to the left
    uv run python -m tools.blockout --car=none,9 --samples 1

Only to judge the camera, the places of things and where the light of a car below in the street falls. Plain
colours. Only the tools of the first version's room/ are used (shapes, camera, tone map), none of its objects.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
from PIL import Image

from room.camera import Camera
from room.noise import cell, smoothstep, value
from room.post import enlarge, shrink, tone_map
from room.shapes import Box, Disc, Ellipsoid, Scene, Sdf, capsule, facing, rgb, slab, turned

OUT = Path(__file__).resolve().parent.parent / "out" / "shots"
WIDTH, HEIGHT = 270, 480                                    # 9:16, 1080x1920 at 4x
EYE, YAW, HFOV, HORIZON = (1.80, 1.52, 0.10), -4.0, 62.0, 0.42
W, H, D, T = 3.4, 2.6, 4.5, 0.16                            # the room: x 0..W, y 0..H, z 0..D
WIN_X, WIN_Y = (0.98, 3.00), (0.96, 2.38)
STREET = np.array([0.0, -3.0, D + 8.5])                     # headlamps down in the street; the car moves in x
LAMP = np.array([0.40, 1.12, 2.45])                         # desk lamp
FRONT = 0.75                                                # top of the desk in the foreground

COLORS = {
    "wall": "#cdb9a6", "ceiling": "#cfc0b2", "floor": "#a87f5c", "trim": "#e0d2c0", "wood": "#b98a62", "dark wood": "#7d583e",
    "curtain": "#cdb8c8", "bed": "#e6dacd", "throw": "#8d6aa0", "pillow": "#f0e2d0", "pillow 2": "#a98abb", "sofa": "#b3a594",
    "cushion": "#8d6aa0", "rug": "#8f8a78", "chair": "#7a5a8e", "photo": "#e9dcc8", "lampshade": "#3b332f", "pot": "#d9c9b6",
    "leaf": "#57804a", "page": "#f1e7d6", "cover": "#5a3d35", "pen": "#2c2830", "mug": "#efe4d6",
    "cocoa": "#4a2c1e", "glass": "#d9c3a4", "flower": "#d49ab4", "rabbit": "#efe0c8", "laptop": "#4a4650",
    **{f"book {i}": c for i, c in enumerate(("#8f4b50", "#d8c8ac", "#57707a", "#c98f86", "#7d8f78", "#3f4f63"))},
}
GLOW = {"bulb": (2.2, 1.3, 0.55), "flame": (1.9, 1.0, 0.30), "neon": (2.0, 0.75, 1.1), "sign": (0.95, 0.80, 0.62)}


def soft(material, lo, hi, r=0.06, axes=None) -> Sdf:
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    half = (hi - lo) / 2
    return Sdf(material, lambda q: slab(q, (0, 0, 0), half, min(r, half.min() * 0.95)), (lo + hi) / 2, half + 0.002, axes)


def cushion(material, at, size, normal) -> Sdf:
    half = np.array([size, size * 0.8, 0.07])
    return Sdf(material, lambda q: slab(q, (0, 0, 0), half, 0.065), at, half + 0.002, facing(normal))


def build() -> Scene:
    (x0, x1), (y0, y1) = WIN_X, WIN_Y
    rng = np.random.default_rng(4)
    shell = [Box("floor", (-T, -T, -T), (W + T, 0, D + T)), Box("ceiling", (-T, H, -T), (W + T, H + T, D + T)),
             Box("wall", (-T, 0, -T), (0, H, D + T)), Box("wall", (W, 0, -T), (W + T, H, D + T)), Box("wall", (0, 0, -T), (W, H, 0)),
             Box("wall", (0, 0, D), (x0, H, D + T)), Box("wall", (x1, 0, D), (W, H, D + T)),
             Box("wall", (x0, 0, D), (x1, y0, D + T)), Box("wall", (x0, y1, D), (x1, H, D + T))]
    a, b = D + 0.06, D + 0.11
    window = [Box("trim", (x0, y0, a), (x0 + 0.05, y1, b)), Box("trim", (x1 - 0.05, y0, a), (x1, y1, b)),
              Box("trim", (x0, y0, a), (x1, y0 + 0.05, b)), Box("trim", (x0, y1 - 0.05, a), (x1, y1, b)),
              Box("trim", (x0, 1.97, a), (x1, 1.995, b)), Box("trim", (x0 - 0.1, y0 - 0.04, D - 0.16), (x1 + 0.1, y0, a))]
    window += [Box("trim", (x - 0.025, y0, a), (x + 0.025, y1, b)) for x in (x0 + (x1 - x0) / 3, x0 + (x1 - x0) * 2 / 3)]
    curtains = [Sdf("curtain", lambda q: np.maximum(np.abs(q[:, 2] - 0.018 * np.sin(q[:, 0] * 75)) - 0.008, np.abs(q[:, 0]) - 0.15) * 0.6,
                    (x, 1.60, D - 0.20), (0.152, 0.90, 0.03)) for x in (x0 - 0.06, x1 + 0.06)]
    the_bed = [soft("wood", (1.0, 0.08, 3.42), (3.1, 0.34, D - 0.02), 0.02), soft("bed", (1.02, 0.30, 3.44), (3.08, 0.52, D - 0.03), 0.07),
               soft("throw", (1.12, 0.20, 3.40), (1.95, 0.55, D - 0.2), 0.05)]
    pillows = [cushion("pillow", (2.15, 0.68, 4.26), 0.22, (0, 0.4, -1)), cushion("pillow 2", (2.52, 0.66, 4.18), 0.18, (-0.2, 0.4, -1)),
               cushion("pillow", (2.85, 0.68, 4.22), 0.20, (-0.5, 0.4, -1))]
    shelf = [Box("wood", (0.02, 0, 4.18), (0.05, 1.75, 4.48)), Box("wood", (0.74, 0, 4.18), (0.77, 1.75, 4.48))]
    shelf += [Box("wood", (0.02, y - 0.025, 4.18), (0.77, y, 4.48)) for y in (0.12, 0.50, 0.90, 1.30, 1.75)]
    for y in (0.50, 0.90, 1.30):
        x = 0.07
        while x < rng.uniform(0.45, 0.68):
            w = rng.uniform(0.02, 0.04)
            shelf.append(Box(f"book {rng.integers(6)}", (x, y, 4.22), (x + w - 0.003, y + rng.uniform(0.2, 0.29), 4.45)))
            x += w
    work = [Box("wood", (0, 0.70, 2.10), (0.62, 0.74, 3.55)), Box("wood", (0.02, 0, 2.12), (0.60, 0.70, 2.16)),
            Box("wood", (0.02, 0, 3.10), (0.60, 0.70, 3.53)),
            Disc("lampshade", (0.12, 0.75, 2.45), (0.07, 0.012, 0.07)),
            Sdf("lampshade", lambda q: np.minimum(capsule(q, (-0.16, -0.22, 0), (-0.16, 0.17, 0), 0.008), capsule(q, (-0.16, 0.17, 0), (0.10, 0.22, 0), 0.008)),
                (0.28, 0.97, 2.45), (0.18, 0.24, 0.02)),
            Sdf("lampshade", lambda q: np.maximum(np.abs(np.hypot(q[:, 0], q[:, 2]) - 0.075 + 0.5 * q[:, 1]) - 0.004, np.abs(q[:, 1]) - 0.05) * 0.8,
                LAMP + [0, 0.02, 0], (0.11, 0.052, 0.11)),
            Ellipsoid("bulb", LAMP, (0.04, 0.03, 0.04))]
    chair = [soft("chair", (0.72, 0.42, 2.60), (1.12, 0.47, 3.02), 0.03), soft("chair", (1.08, 0.47, 2.62), (1.13, 0.88, 3.00), 0.03)]
    chair += [Box("wood", (x, 0, z), (x + 0.03, 0.42, z + 0.03)) for x in (0.76, 1.06) for z in (2.64, 2.96)]
    photos = [Box("photo", (0, y, z), (0.008, y + 0.15, z + 0.12)) for y in (1.30, 1.52, 1.74) for z in np.arange(2.55, 4.0, 0.21)
              if rng.random() > 0.18]
    sofa = [soft("sofa", (2.52, 0.08, 1.95), (W - 0.02, 0.43, 3.25), 0.07), soft("sofa", (3.14, 0.3, 1.95), (W - 0.02, 0.84, 3.25), 0.08),
            soft("sofa", (2.55, 0.1, 1.88), (W - 0.02, 0.60, 2.08), 0.08), soft("sofa", (2.55, 0.1, 3.14), (W - 0.02, 0.60, 3.34), 0.08),
            cushion("cushion", (3.02, 0.62, 2.86), 0.20, (-1, 0.5, -0.5)), cushion("pillow", (3.00, 0.60, 2.45), 0.18, (-1, 0.5, -0.2))]
    table = [Disc("wood", (1.98, 0.43, 2.55), (0.30, 0.015, 0.30))]
    table += [Box("wood", (1.98 + 0.2 * c - 0.015, 0, 2.55 + 0.2 * s - 0.015), (1.98 + 0.2 * c + 0.015, 0.42, 2.55 + 0.2 * s + 0.015))
              for c, s in ((0.9, -0.5), (-0.9, -0.5), (0, 1))]
    plant = [Disc("pot", (3.18, 0.14, 3.72), (0.12, 0.14, 0.12))]
    for _ in range(34):                                                  # long leaves that rise and bend outward
        angle, lean, long = rng.uniform(0, 6.28), rng.uniform(0.15, 0.95), rng.uniform(0.45, 0.95)
        way = np.array([np.cos(angle) * lean, 1.0, np.sin(angle) * lean])
        way /= np.linalg.norm(way)
        at = np.array([3.14, 0.28, 3.68]) + way * long
        if at[0] < W - 0.08:
            plant.append(Ellipsoid("leaf", at, (0.045, 0.16, 0.006), facing((-way[0] + 0.01, 0.5, -way[2] - 0.3), way)))
    front = [soft("dark wood", (0.3, FRONT - 0.05, 0.28), (3.2, FRONT, 1.30), 0.012)]
    page = turned(-7)
    book = [Box("cover", (1.42, FRONT, 0.76), (2.00, FRONT + 0.008, 1.17), -7),
            *[Sdf("page", lambda q, k=k: np.maximum(np.abs(q[:, 1] - 0.016 * np.sqrt(np.clip(1 - np.abs(q[:, 0] + k * 0.135) / 0.14, 0, 1)) * 1.0) - 0.008,
                                                     np.maximum(np.abs(q[:, 0]) - 0.137, np.abs(q[:, 2]) - 0.195)) * 0.6,
                  np.array([1.71, FRONT + 0.018, 0.965]) + np.array([k * 0.138, 0, 0]) @ page, (0.139, 0.026, 0.197), page) for k in (-1, 1)]]
    pen = [Sdf("pen", lambda q: capsule(q, (-0.07, 0, 0), (0.07, 0, 0), 0.006, 0.005), (1.83, FRONT + 0.052, 0.93), (0.08, 0.01, 0.01), turned(62))]
    mug = [Sdf("mug", lambda q: np.minimum(np.maximum(np.abs(np.hypot(q[:, 0], q[:, 2]) - 0.047) - 0.004, np.abs(q[:, 1]) - 0.052),
                                           np.maximum(np.hypot(np.hypot(q[:, 0] - 0.056, q[:, 1]) - 0.028, q[:, 2]) - 0.007, 0.047 - q[:, 0])),
               (2.17, FRONT + 0.053, 1.10), (0.095, 0.054, 0.054), turned(-25)), Disc("cocoa", (2.17, FRONT + 0.05, 1.10), (0.044, 0.030, 0.044))]
    candle = [Disc("glass", (1.22, FRONT + 0.035, 1.10), (0.046, 0.035, 0.046)), Ellipsoid("flame", FLAME, (0.008, 0.020, 0.008))]
    stack = [Box("book 0", (1.14, FRONT, 0.74), (1.34, FRONT + 0.035, 1.00), 14), Box("book 2", (1.15, FRONT + 0.035, 0.75), (1.33, FRONT + 0.06, 0.98), 4)]
    print_ = [Box("photo", (2.08, FRONT, 0.80), (2.20, FRONT + 0.004, 0.95), -20)]
    on_table = [Box("book 4", (1.83, 0.445, 2.48), (2.05, 0.475, 2.64), 12), Box("book 1", (1.84, 0.475, 2.49), (2.03, 0.50, 2.62), -6),
                Disc("glass", (1.95, 0.57, 2.55), (0.045, 0.07, 0.045))]
    for _ in range(26):
        angle, r, up = rng.uniform(0, 6.28), rng.uniform(0.0, 0.14), rng.uniform(0.74, 0.93)
        on_table.append(Ellipsoid("flower" if up > 0.80 else "leaf", (1.95 + np.cos(angle) * r, up, 2.55 + np.sin(angle) * r), (0.020, 0.028, 0.020)))
    toy = [Ellipsoid("rabbit", (1.48, WIN_Y[0] + y, D - 0.07), half) for y, half in ((0.10, (0.085, 0.10, 0.08)), (0.25, (0.080, 0.072, 0.07)))]
    toy += [Ellipsoid("rabbit", (1.48 + k * 0.048, WIN_Y[0] + 0.375, D - 0.07), (0.024, 0.085, 0.02)) for k in (-1, 1)]
    on_desk = [Box("laptop", (0.16, 0.74, 2.78), (0.40, 0.755, 3.12)), Box("laptop", (0.14, 0.755, 2.78), (0.15, 0.96, 3.12)),
               Box("photo", (0.10, 0.74, 3.24), (0.12, 0.98, 3.42), 18), Disc("pot", (0.45, 0.79, 2.28), (0.04, 0.05, 0.04))]
    on_desk += [Ellipsoid(f"book {i}", (0.45 + dx, 0.89, 2.28 + dz), (0.006, 0.07, 0.006)) for i, (dx, dz) in enumerate(((0.01, 0.02), (-0.02, 0.0), (0.02, -0.015)))]
    sign = [Box("sign", (1.30, 0.56, 3.50), (1.72, 0.80, 3.54), 4)]
    neon = [Sdf("neon", lambda q: np.abs(np.hypot(q[:, 1], np.abs(q[:, 2]) - 0.055) - 0.055) - 0.008, (W - 0.03, 1.62, 2.75), (0.012, 0.075, 0.13))]
    return Scene([*[[s] for s in shell], window, *[[c] for c in curtains], the_bed, pillows, shelf, work, chair, photos, sofa, table, plant,
                  front, book, pen, mug, candle, stack, print_, on_table, toy, on_desk, sign, neon, [Disc("rug", (1.75, 0.008, 2.55), (0.85, 0.008, 0.85))]])


FLAME = np.array([1.22, FRONT + 0.095, 1.10])
BULBS = [np.array([x, 2.46 - 0.07 * np.sin(np.pi * (x * 1.55 % 1)), D - 0.10]) for x in np.arange(0.9, 3.15, 0.13)]
BULBS += [np.array([0.05, 2.36 - 0.08 * np.sin(np.pi * (z * 1.25 % 1)), z]) for z in np.arange(1.7, 4.4, 0.15)]


class Renderer:
    def __init__(self, samples: int):
        self.camera = cam = Camera(WIDTH * samples, HEIGHT * samples, EYE, YAW, HFOV, HORIZON)
        self.scene = build()
        self.depth, index = self.scene.cast(cam.eye, cam.dirs)
        self.seen = np.flatnonzero(index >= 0)
        self.out = np.flatnonzero(index < 0)
        self.dirs = cam.dirs[self.seen].astype(np.float32)
        self.P = (cam.eye + cam.dirs[self.seen] * self.depth[self.seen, None]).astype(np.float32)
        self.N, n = np.zeros(self.P.shape, np.float32), len(self.P)
        self.albedo, self.still = np.zeros(self.P.shape), np.zeros(self.P.shape)
        which = index[self.seen]
        for i in np.unique(which):
            sel, shape = np.flatnonzero(which == i), self.scene.shapes[i]
            self.N[sel] = shape.normal(self.P[sel])
            if shape.material in GLOW:
                self.still[sel] = GLOW[shape.material]
            else:
                self.albedo[sel] = rgb(COLORS[shape.material])
        self.N[np.einsum("ij,ij->i", self.N, self.dirs) > 0] *= -1
        rng = np.random.default_rng(2)
        sx, sy = self.seen % cam.width % samples, self.seen // cam.width % samples      # each ray of a pixel its own spot
        spot = (sx * samples + (sy + sx) % samples + 0.5) / samples ** 2 * 2 - 1
        self.spread = np.stack([spot, (sy + 0.5) / samples * 2 - 1, spot * 0], axis=1).astype(np.float32)
        free = np.zeros(n)
        for _ in range(8):
            v = rng.normal(size=(n, 3)).astype(np.float32)
            d = self.N * 1.0001 + v / np.linalg.norm(v, axis=1, keepdims=True)
            free += ~self.scene.blocked(self.P + self.N * 2e-3, d / np.linalg.norm(d, axis=1, keepdims=True), 0.5)
        self.open = self.smooth(free / 8)
        sky = np.zeros(n)
        for i in range(3):
            for j in range(3):
                r = rng.random((n, 2))
                to = np.stack([WIN_X[0] + (i + r[:, 0]) / 3 * 2.02, WIN_Y[0] + (j + r[:, 1]) / 3 * 1.42, np.full(n, D + T)], axis=1)
                share, d, dist = self.reach(to)
                sky += share * np.maximum(d[:, 2], 0) / (np.pi * dist ** 2 + 0.2) * 2.02 * 1.42 / 9
        share, d, dist = self.reach(np.broadcast_to(LAMP, (n, 3)) + rng.normal(0, 0.015, (n, 3)))
        lamp = share * (0.12 + smoothstep(0.1, 0.9, d[:, 1])) / (dist ** 2 + 0.06)
        share, _, dist = self.reach(np.broadcast_to(FLAME, (n, 3)) + rng.normal(0, 0.006, (n, 3)))
        candle = share / (dist ** 2 + 0.04)
        string = sum(self.near(b, 0.10) for b in BULBS[::3])
        neon = self.near(np.array([W - 0.08, 1.62, 2.75]), 0.12)
        light = (np.outer(self.open ** 1.2 * (1.5 + 0.5 * self.N[:, 1]), (0.090, 0.058, 0.052)) + np.outer(self.smooth(sky), (1.5, 0.85, 0.85))
                 + np.outer(lamp, (0.50, 0.26, 0.11)) + np.outer(candle, (0.085, 0.045, 0.017)) + np.outer(string, (0.060, 0.032, 0.013))
                 + np.outer(neon, (0.080, 0.018, 0.036)) + np.outer(self.near(np.array([1.8, 1.5, 2.2]), 0.9), (0.20, 0.115, 0.075)))
        self.still += self.albedo * light

    def near(self, at, size) -> np.ndarray:
        """Light of a small lamp without shadows but the corners'."""
        to = at - self.P
        r2 = np.einsum("ij,ij->i", to, to)
        return np.maximum(0.15 + 0.85 * np.einsum("ij,ij->i", self.N, to) / np.sqrt(r2), 0) / (r2 + size) * self.open

    def reach(self, to):
        start = self.P + self.N * np.float32(2e-3)
        d = (to - start).astype(np.float32)
        dist = np.linalg.norm(d, axis=1)
        d /= dist[:, None]
        share = np.maximum(np.einsum("ij,ij->i", self.N, d), 0.0)
        sel = np.flatnonzero(share > 0)
        share[sel[self.scene.blocked(start[sel], d[sel], dist[sel])]] = 0
        return share, d, dist

    def smooth(self, values, radius=3) -> np.ndarray:
        cam = self.camera
        slot = np.full(cam.n, -1)
        slot[self.seen] = np.arange(len(self.seen))
        px, py = self.seen % cam.width, self.seen // cam.width
        total, weight = np.zeros(len(values)), np.zeros(len(values))
        for dx in range(-radius, radius + 1):
            for dy in range(-radius, radius + 1):
                x, y = px + dx, py + dy
                ok = (x >= 0) & (x < cam.width) & (y >= 0) & (y < cam.height)
                other = np.where(ok, slot[np.where(ok, y * cam.width + x, 0)], -1)
                off = np.abs(np.einsum("ij,ij->i", self.P[other] - self.P, self.N))
                same = (other >= 0) & (off < 0.005) & (np.einsum("ij,ij->i", self.N[other], self.N) > 0.9)
                total += np.where(same, values[other], 0)
                weight += same
        return total / weight

    def car(self, x: float) -> np.ndarray:
        to = STREET + np.array([x, 0, 0]) + self.spread * (0.10, 0.03, 0.0)
        share, _, dist = self.reach(to)
        direct = np.outer(share / dist ** 2, (1.0, 0.64, 0.32)) * 330
        area = self.depth[self.seen] ** 2 * self.camera.solid_angle[self.seen] / np.maximum(-np.einsum("ij,ij->i", self.dirs, self.N), 0.05)
        flux = direct * self.albedo * area[:, None]
        w = flux.sum(axis=1)
        if w.sum() < 1e-6:
            return np.zeros(self.P.shape)
        normal = w @ self.N / w.sum()
        at = w @ self.P / w.sum() + normal / max(np.linalg.norm(normal), 1e-6) * 0.3
        to = at - self.P
        r2 = np.einsum("ij,ij->i", to, to)
        cos = np.maximum(np.einsum("ij,ij->i", self.N, to) / np.sqrt(r2), 0)
        return self.albedo * (direct + np.outer(cos / (np.pi * (r2 + 0.9)) * self.open, flux.sum(axis=0) * 2.0))

    def view(self) -> np.ndarray:
        """Rainy dusk: a warm strip under heavy cloud, and the city as flat shapes with lit windows."""
        d = self.camera.dirs[self.out]
        across, up = d[:, 0] / d[:, 2], d[:, 1] / d[:, 2]
        k = np.clip((up + 0.05) / 0.28, 0, 1)
        c = rgb("#e79a62") + (rgb("#8a7396") - rgb("#e79a62")) * smoothstep(0, 0.45, k)[:, None]
        c = c + (rgb("#46527c") - c) * smoothstep(0.4, 1.0, k)[:, None]
        c = c * (0.8 + 0.4 * value(across * 9, up * 22))[:, None]
        for layer, (wide, low, high, color) in enumerate(((0.030, -0.02, 0.085, "#8b6a78"), (0.045, -0.06, 0.055, "#54496a"), (0.075, -0.12, 0.005, "#2c2d48"))):
            block = np.floor(across / wide + 0.37 * layer)
            top = low + (high - low) * cell(block + 40, block * 0 + layer + 3)
            house = up < top
            lit = (cell(np.floor(across / 0.0085), np.floor(up / 0.011) + 50 * layer) > 0.74) & (layer > 0)
            c = np.where(house[:, None], rgb(color) + np.outer(lit, (0.75, 0.42, 0.16)) * (0.4 + 0.3 * layer), c)
        tower = (np.abs(across - 0.10) < 0.016 * np.clip((0.21 - up) / 0.12, 0.08, 1)) & (up < 0.21)
        c = np.where(tower[:, None], rgb("#4b4460"), c)
        streak = cell(np.floor(across * 260 + up * 20), np.floor(up * 34)) > 0.90
        return c + np.outer(streak, (0.035, 0.04, 0.05))

    def render(self, x: float | None) -> np.ndarray:
        color = np.zeros((self.camera.n, 3))
        color[self.seen] = self.still + (0 if x is None else self.car(x))
        color[self.out] = self.view()
        for at, size, strength in [(b, 0.030, 0.9) for b in BULBS] + [(LAMP, 0.10, 0.3), (FLAME, 0.03, 0.6), (np.array([W - 0.04, 1.62, 2.75]), 0.16, 0.22)]:
            d = at - self.camera.eye
            along = self.camera.dirs @ (d / np.linalg.norm(d))
            far2 = np.maximum(1 - along ** 2, 0) * (d @ d)
            sel = np.flatnonzero((far2 < (3 * size) ** 2) & (along > 0) & (self.depth > np.linalg.norm(d) - 0.15))
            tint = (1.0, 0.35, 0.55) if size == 0.16 else (1.0, 0.58, 0.24)
            color[sel] += np.outer(strength * np.exp(-far2[sel] / size ** 2 * (4 if size == 0.030 else 1)), tint)
        return color


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--car", default="none,9,1.5,-7", help="places of the car along the street (x in metres); none = no car")
    ap.add_argument("--samples", type=int, default=3)
    args = ap.parse_args()
    start = time.perf_counter()
    renderer = Renderer(args.samples)
    print(f"unmoving light: {time.perf_counter() - start:.0f} s")
    OUT.mkdir(parents=True, exist_ok=True)
    for text in args.car.split(","):
        image = tone_map(shrink(renderer.render(None if text == "none" else float(text)), WIDTH, HEIGHT, args.samples))
        file = OUT / f"v2_{'quiet' if text == 'none' else 'car_' + text}.png"
        Image.fromarray(enlarge(image, 4)).save(file)
        print(file)


if __name__ == "__main__":
    main()
