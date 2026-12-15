"""Light: sky through the window, corner occlusion, the headlights and their bounce.

Everything but the headlights is static and worked out once (StaticLight). Surfaces are matt; colours linear.
"""

from __future__ import annotations

import numpy as np

from room import scene
from room.camera import Camera
from room.shapes import Box, blocked, cast, rgb

BIAS = 2e-3
AO_RAYS, AO_REACH = 24, 0.5                       # short random rays per pixel, metres
AMBIENT = np.array([0.050, 0.068, 0.105])         # what is left of the light after many bounces
SKY = np.array([0.10, 0.17, 0.31])                # seen through the window, before dawn
SKY_GAIN = 10.0                                   # the room gets more of it than is physical, or it is black
HEADLIGHT = np.array([1.0, 0.80, 0.52]) * 62.0    # intensity of one lamp; divided by distance squared
LAMP_GAP = 0.14                                   # metres; a real car's 1.4 doubles every bar's shadow
CAR_X, CAR_Y = -5.2, 0.80                          # ground floor: the lamps are lower than the window sill
BOUNCE_GAIN = 2.6                                 # the one bounce worked out stands in for all the later ones


class StaticLight:
    """The G-buffer of the fixed camera, plus the light that never changes."""

    def __init__(self, camera: Camera, boxes: list[Box]):
        self.camera, self.boxes = camera, boxes
        self.depth, self.N, index = cast(boxes, camera.eye, camera.dirs)
        self.seen = np.flatnonzero(index >= 0)        # the rest is sky
        self.P = camera.eye + camera.dirs[self.seen] * self.depth[self.seen, None]
        self.N = self.N[self.seen]
        self.albedo = np.array([rgb(b.color) for b in boxes])[index[self.seen]]
        self.start = self.P + self.N * BIAS
        self.open = self._smooth(self._occlusion())
        self.sky = self._window_light()

    def _occlusion(self) -> np.ndarray:
        """Share of short cosine-weighted rays that hit nothing: 1 = open, low in corners."""
        rng = np.random.default_rng(3)
        free = np.zeros(len(self.P))
        for _ in range(AO_RAYS):
            v = rng.normal(size=self.P.shape)
            d = self.N * 1.0001 + v / np.linalg.norm(v, axis=1, keepdims=True)
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            free += ~blocked(self.boxes, self.start, d, AO_REACH)
        return free / AO_RAYS

    def _smooth(self, values: np.ndarray, radius: int = 3) -> np.ndarray:
        """Average over neighbouring pixels on the same flat surface: removes the grain, keeps the edges."""
        cam = self.camera
        slot = np.full(cam.n, -1)
        slot[self.seen] = np.arange(len(self.seen))
        px, py = self.seen % cam.width, self.seen // cam.width
        total, weight = np.zeros(len(values)), np.zeros(len(values))
        for dy in range(-radius, radius + 1):
            for dx in range(-radius, radius + 1):
                x, y = px + dx, py + dy
                ok = (x >= 0) & (x < cam.width) & (y >= 0) & (y < cam.height)
                other = np.where(ok, slot[np.where(ok, y * cam.width + x, 0)], -1)
                off = np.abs(np.einsum("ij,ij->i", self.P[other] - self.P, self.N))
                same = (other >= 0) & (off < 0.005) & (np.einsum("ij,ij->i", self.N[other], self.N) > 0.9)
                total += np.where(same, values[other], 0.0)
                weight += same
        return total / weight

    def _window_light(self, nz: int = 5, ny: int = 5) -> np.ndarray:
        """Share of the window's light that reaches each point: the opening as a grid of small lamps."""
        rng = np.random.default_rng(5)
        (z0, z1), (y0, y1) = scene.WIN_Z, scene.WIN_Y
        got = np.zeros(len(self.P))
        for i in range(nz):
            for j in range(ny):
                jit = rng.random((len(self.P), 2))     # a different spot per pixel: grain instead of bands
                to = np.stack([np.full(len(self.P), -scene.T), y0 + (j + jit[:, 1]) / ny * (y1 - y0),
                               z0 + (i + jit[:, 0]) / nz * (z1 - z0)], axis=1) - self.start
                r = np.linalg.norm(to, axis=1)
                d = to / r[:, None]
                cos = np.einsum("ij,ij->i", self.N, d)
                sel = np.flatnonzero((cos > 0) & (d[:, 0] < 0))
                sel = sel[~blocked(self.boxes, self.start[sel], d[sel], r[sel])]
                got[sel] += cos[sel] * -d[sel, 0] / (np.pi * r[sel] ** 2 + 0.2)
        return self._smooth(got * (z1 - z0) * (y1 - y0) / (nz * ny), 2)

    def headlights(self, car_z: float) -> np.ndarray:
        """Direct light of the two lamps of a car at car_z on the street beyond the left wall, through the window."""
        light = np.zeros(self.P.shape)
        for dz in (-LAMP_GAP / 2, LAMP_GAP / 2):
            to = np.array([CAR_X, CAR_Y, car_z + dz]) - self.start
            r = np.linalg.norm(to, axis=1)
            d = to / r[:, None]
            cos = np.einsum("ij,ij->i", self.N, d)
            sel = np.flatnonzero(cos > 0)
            sel = sel[~blocked(self.boxes, self.start[sel], d[sel], r[sel])]
            light[sel] += HEADLIGHT * (cos[sel] / r[sel] ** 2)[:, None]
        return light

    def bounce(self, direct: np.ndarray) -> np.ndarray:
        """One invisible lamp at the middle of the lit patch, with the patch's mean facing and colour."""
        cam = self.camera
        facing = np.maximum(-np.einsum("ij,ij->i", cam.dirs[self.seen], self.N), 0.05)
        area = self.depth[self.seen] ** 2 * cam.solid_angle[self.seen] / facing
        flux = direct * self.albedo * area[:, None]
        w = flux.sum(axis=1)
        if w.sum() < 1e-6:
            return np.zeros(self.P.shape)
        normal = w @ self.N / w.sum()
        normal /= np.linalg.norm(normal)
        to = w @ self.P / w.sum() + normal * 0.3 - self.P
        r2 = np.einsum("ij,ij->i", to, to)
        d = to / np.sqrt(r2)[:, None]
        cos = np.maximum(np.einsum("ij,ij->i", self.N, d), 0.0)
        leaving = 0.25 + 0.75 * np.maximum(-d @ normal, 0.0)   # the patch is wide: some light goes sideways
        return flux.sum(axis=0) * (BOUNCE_GAIN * cos * leaving / (np.pi * (r2 + 0.9)) * self.open)[:, None]

    def render(self, car_z: float | None) -> np.ndarray:
        """Linear colours (n, 3). car_z = None: no car."""
        light = AMBIENT * self.open[:, None] + SKY * SKY_GAIN * self.sky[:, None]
        if car_z is not None:
            direct = self.headlights(car_z)
            light = light + direct + self.bounce(direct)
        up = np.clip(self.camera.dirs[:, 1:2] / 0.25, 0.0, 1.0)   # a little paler low in the sky
        color = SKY * (1.25 - 0.45 * up)
        color[self.seen] = self.albedo * light
        return color
