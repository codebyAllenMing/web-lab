"""What is see-through or shines by itself: the city in the rain, water on the glass, flames, steam, the glow of lamps."""

from __future__ import annotations

import numpy as np

from room import day
from room.camera import Camera
from room.noise import cell, smoothstep, value
from room.scene import GLASS_Z, MUG, WIN_X, WIN_Y
from room.shapes import rgb

TAU = 2 * np.pi
WARM = np.array([1.0, 0.60, 0.26])


def drops(x: np.ndarray, y: np.ndarray, t: float, width: float, share: float = 0.22) -> np.ndarray:
    """0..1: water running down the glass in tracks of this width (metres). Every track moves a whole number of its
    own periods per loop, so the end meets the start."""
    x = x + 0.006 * np.sin(y * 17)
    track = np.floor(x / width)
    across = 1 - (2 * (x / width - track) - 1) ** 2
    period, tall = 16, 0.26
    run = y / tall + (2 + np.floor(3 * cell(track, track * 0 + 2))) * period * t + 17 * cell(track, track * 0 + 1)
    row = np.floor(run)
    return (cell(track + 31, np.mod(row, period)) > 1 - share) * (1 - (run - row)) ** 1.5 * across


STOPS = (0.20, 0.25, 0.29, 0.325, 0.355, 0.39)               # shares of the picture's height
SKY = {"dusk": ("#78829b", "#9d8c9c", "#c99686", "#e8a468", "#ecb37c", "#c58d74"), "blue": ("#2b3f70", "#3a5084", "#566493", "#7c7699", "#9c8094", "#7c6d86"),
       "night": ("#0e1530", "#121a36", "#18203e", "#222a4a", "#2e3455", "#2c304c"), "dawn": ("#8194bf", "#a9abcb", "#dcb9c0", "#f5c19f", "#fbd09a", "#e2b09a"),
       "day": ("#5b9bd6", "#79b0e0", "#98c5e8", "#bad9ee", "#d5e6ee", "#cbdde6")}
HOUSES = {"dusk": ("#9a7276", "#6b5461", "#3b3342", "#7b6069"), "blue": ("#585b80", "#43456a", "#2a2d4a", "#4c4e74"), "night": ("#20263f", "#191d33", "#101424", "#1d2239"),
          "dawn": ("#bb9aa2", "#927b8a", "#625769", "#a58994"), "day": ("#a3b6c5", "#8095a6", "#5f7280", "#93a8b8")}
DETAIL = {"dusk": 0.45, "blue": 0.30, "night": 0.12, "dawn": 1.10, "day": 1.45}         # how clearly walls, edges and panes show
LIT = {"dusk": 0.42, "blue": 0.60, "night": 0.66, "dawn": 0.22, "day": 0.0}                  # share of the windows with a light on


class City:
    """The sky, and before it the city, in shares of the picture; five looks, blended."""

    def __init__(self, camera: Camera, idx: np.ndarray):
        self.u, self.v = u, v = (idx % camera.width + 0.5) / camera.width, (idx // camera.width + 0.5) / camera.height
        d = camera.dirs[idx]
        k = (GLASS_Z - camera.eye[2]) / d[:, 2]
        self.x, self.y = camera.eye[0] + d[:, 0] * k, camera.eye[1] + d[:, 1] * k
        self.layer, self.shade = np.zeros(len(u), int), 0.78 + 0.42 * (value(u * 16, v * 70) * 0.6 + value(u * 40 + 5, v * 150) * 0.4)
        self.lamps, self.when, self.relief = np.zeros((len(u), 3)), np.ones(len(u)), np.zeros(len(u))
        for n, (wide, low, high) in enumerate(((0.016, 0.383, 0.350), (0.022, 0.400, 0.362), (0.030, 0.430, 0.385))):
            block = np.floor(u / wide + 0.37 * n)
            top = low + (high - low) * cell(block + 40, block * 0 + n + 3)
            house = v > top
            self._house(house, n + 1, 0.8 + 0.4 * cell(block, block * 0 + 9), 0.0026, 0.0019, 50 * n, 0.88 - 0.06 * n, np.array([0.50, 0.28, 0.11]) * (0.4 + 0.25 * n))
            self._walls(house, (u / wide + 0.37 * n - block) * wide, wide, v - top, block, (0.55, 0.80, 1.0)[n])
        step = np.interp(v, (0.300, 0.318, 0.322, 0.340, 0.344, 0.43), (0.0008, 0.0015, 0.008, 0.010, 0.019, 0.024))
        self._house((np.abs(u - 0.651) < step) & (v > 0.300), 4, 0.75 + 0.5 * (u < 0.651), 0.0026, 0.0022, 7, 0.80, np.array([0.40, 0.23, 0.09]))
        here = (np.abs(u - 0.651) < step) & (v > 0.300)
        self._walls(here, u - 0.651 + step, 2 * step, v - 0.300, u * 0 + 5, 0.9)
        self.beacon = np.exp(-((u - 0.651) / 0.0035) ** 2 - ((v - 0.301) / 0.0022) ** 2)
        self.standing = (cell(np.floor(u * 260), np.floor(v * 470)) > 0.965) * (0.4 + 0.6 * cell(np.floor(u * 260) + 9, np.floor(v * 470)))

    def _house(self, here, layer, shade, wide, tall, seed, dark, color) -> None:
        a, b = np.floor(self.u / wide), np.floor(self.v / tall) + seed
        self.layer[here], self.shade[here] = layer, shade[here]
        self.lamps[here] = ((cell(a, b) > dark)[:, None] * color)[here]
        self.when[here] = cell(a + 90, b + 17)[here]

    def _walls(self, here, across, wide, down, block, clear) -> None:
        """Daylight on a house: the side turned from the sun, its edges, the roof line, rows of panes. clear: less far off."""
        x, y = across * 270, down * 480                         # pixels of the picture from the left edge and from the roof
        width = wide * 270
        side = x > width * (0.62 + 0.14 * cell(block + 11, block * 0 + 21))
        relief = np.where(side, -0.24, 0.07)
        pitch = 3.0 if clear > 0.6 else 2.5
        pane = (np.mod(x - 0.8, pitch) < 1.5) & (np.mod(y - 2.4, 3.0) < 1.7) & (y > 2.4) & (x > 0.8) & (x < width - 0.7)
        glass = 0.75 + 0.5 * cell(np.floor(x / pitch) + block * 7, np.floor(y / 3.0) + 60)          # no two panes alike
        relief = relief - 0.30 * pane * glass + 0.42 * (pane & (glass > 1.17))                     # a few catch the sky
        relief = np.where(y < 1.0, 0.22, relief)
        relief = np.where((x < 0.55) | (width - x < 0.45), -0.36, relief)
        self.relief[here] = (relief * clear)[here]

    def paint(self, second: float) -> np.ndarray:
        u, v, t, looks = self.u, self.v, second / day.SECONDS, day.looks(second)
        c = np.zeros((len(u), 3))
        sky = self.layer == 0
        for look, share in looks.items():
            if share > 0:
                c[sky] += share * np.stack([np.interp(v[sky], STOPS, [rgb(h)[i] for h in SKY[look]]) for i in range(3)], axis=1)
                c[~sky] += share * np.array([rgb(h) for h in HOUSES[look]])[self.layer[~sky] - 1]
        c = c * (self.shade * (1 + self.relief * sum(DETAIL[k] * share for k, share in looks.items())))[:, None]
        for at, name, color in ((0.70, "dusk", (0.50, 0.25, 0.07)), (0.50, "dawn", (0.55, 0.30, 0.12))):      # where the sun is near the horizon
            c += np.outer(looks[name] * np.exp(-((u - at) / 0.09) ** 2 - ((v - 0.345) / 0.025) ** 2), color)
        lit = sum(LIT[k] * share for k, share in looks.items())
        c += self.lamps * (smoothstep(self.when - 0.05, self.when + 0.05, lit) * (0.6 + 0.8 * min(lit, 0.66)))[:, None]
        c += np.outer(self.beacon * max(0.0, np.sin(TAU * 30 * t)) ** 3 * min(lit * 1.5, 1.0), (1.6, 0.16, 0.10))
        rain, wet = day.rain(second), day.wet(second)
        light = 0.25 + 0.9 * float(np.mean(c[sky] @ (0.3, 0.5, 0.2)))                 # drops are as bright as the sky behind them
        if rain > 0:
            period = 32                                         # rain in the air: thin fast streaks
            col = np.floor((u + 0.04 * v) * 300)
            fall = -v * 26 + (18 + np.floor(8 * cell(col, col * 0 + 12))) * period * t + 19 * cell(col, col * 0 + 11)
            streak = (cell(col + 77, np.mod(np.floor(fall), period)) > 0.86) * np.sin(np.pi * (fall - np.floor(fall)))
            c = c * (1 - 0.15 * rain) + np.outer(0.11 * rain * light * streak, (0.75, 0.85, 1.1))
        if wet > 0:
            water = drops(self.x, self.y, t, 0.030) * rain
            c = c * (1 - 0.12 * water)[:, None] + np.outer(light * (0.20 * water + 0.16 * wet * self.standing), (0.85, 0.88, 1.0))
        return c


def flicker(t: float, seed: int) -> float:
    """A flame's strength, about 1. Whole numbers of cycles per loop."""
    rng = np.random.default_rng(seed)
    out = 1.0
    for low, high, deep in ((6, 18, 0.05), (28, 80, 0.06), (120, 220, 0.045), (260, 420, 0.04)):
        out += deep * np.sin(TAU * (rng.integers(low, high) * t + rng.random()))
    return out


class Billboard:
    """The rays that pass near a point, with their place on a plane there that faces the camera (metres)."""

    def __init__(self, camera: Camera, depth: np.ndarray, at, wide: float, low: float, high: float):
        along = camera.dirs @ camera.forward
        reach = (np.asarray(at) - camera.eye) @ camera.forward / along
        P = camera.eye + camera.dirs * reach[:, None] - at
        x, y = P @ camera.right, P[:, 1]
        self.sel = np.flatnonzero((np.abs(x) < wide) & (y > low) & (y < high) & (depth > reach - 0.03))
        self.x, self.y = x[self.sel], y[self.sel]


class Flame(Billboard):
    def __init__(self, camera, depth, at, size, seed):
        super().__init__(camera, depth, at, size * 0.9, -size * 0.9, size * 2.2)
        self.size, self.seed = size, seed

    def paint(self, color, t, on) -> None:
        """A drop of light on its wick (at the plane's origin), leaning and stretching."""
        rng = np.random.default_rng(self.seed + 50)
        lean = sum(a * np.sin(TAU * (rng.integers(*n) * t + rng.random())) for a, n in ((0.10, (10, 24)), (0.07, (50, 100)), (0.04, (160, 260))))
        tall = 1.55 * (0.80 + 0.22 * (flicker(t, self.seed) - 1) * 4 + 0.2)
        x, y = self.x / self.size, self.y / self.size + 0.55
        h = np.clip(y / tall, 0, 1)
        x = x - lean * h ** 1.5 * 1.6
        wide = 0.36 * np.sqrt(np.maximum(h, 0)) * (1 - h) ** 0.65 * 2.1
        body = smoothstep(0.10, -0.10, np.abs(x) - wide) * (y > 0) * (y < tall) * on
        heart = np.stack([2.4 - 0.3 * h, 1.65 - 0.75 * h, 0.85 - 0.75 * h], axis=1) * (0.55 + 0.45 * smoothstep(0.0, 0.25, h))[:, None]
        color[self.sel] = color[self.sel] * (1 - body)[:, None] + heart * body[:, None]


class Steam(Billboard):
    """Over the hot chocolate: three threads that leave the middle of the cup, rise straight, then curl and thin out."""

    def __init__(self, camera, depth):
        super().__init__(camera, depth, MUG + [0, 0.112, 0], 0.07, 0.0, 0.21)

    def paint(self, color, t, k) -> None:
        x, y = self.x, self.y
        a = np.zeros(len(x))
        loose = smoothstep(0.02, 0.16, y)                       # held together at the cup, loose higher up
        for side, phase, n in ((-0.018, 0.0, 22), (0.016, 2.1, 26), (0.0, 4.0, 18)):
            mid = side * (1 - 0.5 * loose) + 0.017 * loose * np.sin(y * 42 - TAU * n * t + phase) + 0.008 * loose * np.sin(y * 19 - TAU * 9 * t + 2 * phase)
            puff = 0.65 + 0.35 * np.sin(y * 33 - TAU * (n + 5) * t + phase)
            a += np.exp(-((x - mid) / (0.0055 + 0.012 * loose)) ** 2) * puff
        a *= smoothstep(0.0, 0.025, y) * smoothstep(0.21, 0.06, y)
        color[self.sel] += np.outer(k * np.clip(a, 0, 1.3), (1.0, 0.90, 0.80))


class Glow:
    """The soft light the eye sees around a lamp."""

    def __init__(self, camera, depth, at, size, strength, tint=WARM):
        d = np.asarray(at) - camera.eye
        dist = np.linalg.norm(d)
        along = camera.dirs @ (d / dist)
        far2 = np.maximum(1 - along ** 2, 0) * dist ** 2
        self.sel = np.flatnonzero((far2 < (3 * size) ** 2) & (along > 0) & (depth > dist - 0.25))
        self.light = np.outer(strength * np.exp(-far2[self.sel] / size ** 2), tint)

    def paint(self, color, k) -> None:
        color[self.sel] += self.light * k
