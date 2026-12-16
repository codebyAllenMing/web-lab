"""Light. Three parts:

Traced     where each ray ends and how much of every unmoving lamp reaches that point. Slow, so it is cached in
           out/cache/ under a hash of the geometry's source files; the amounts carry no colour.
Look       the colours and strengths of those lamps. Free to change.
Renderer   puts them together with the headlights, which move.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

from room import extras, outside, palette, traffic
from room.camera import Camera
from room.noise import smoothstep
from room.objects import bed, desk, shell
from room.scene import build
from room.shapes import _POOL

ROOT = Path(__file__).resolve().parent
CACHE = ROOT.parent / "out" / "cache"
BIAS = 2e-3
AO_RAYS, AO_REACH = 8, 0.5                        # per ray of the camera; there are 9 of those in a pixel
DESK_GLOW = np.array([0.42, 0.80, 1.98])          # the lit desktop, as a lamp that lights the room around it


def _v(*c) -> np.ndarray:
    return np.array(c, float)


@dataclass
class Look:
    ambient: np.ndarray = field(default_factory=lambda: _v(0.084, 0.067, 0.077))
    sky: np.ndarray = field(default_factory=lambda: _v(0.55, 0.95, 1.9))
    lamp: np.ndarray = field(default_factory=lambda: _v(1.0, 0.50, 0.21) * 1.10)
    glow: np.ndarray = field(default_factory=lambda: _v(1.0, 0.56, 0.28) * 0.74)
    fill: np.ndarray = field(default_factory=lambda: _v(1.0, 0.63, 0.40) * 0.44)
    candle: np.ndarray = field(default_factory=lambda: _v(1.0, 0.55, 0.20) * 0.012)
    headlight: np.ndarray = field(default_factory=lambda: _v(1.0, 0.62, 0.28) * 125.0)
    bounce: float = 2.2


class Traced:
    FIELDS = ("depth", "index", "N", "open", "sky", "lamp", "glow", "candle", "gloss_sky", "gloss_lamp")

    def __init__(self, camera: Camera, scene):
        self.camera, self.scene = camera, scene
        key = hashlib.sha1(repr((camera.width, camera.height)).encode())
        for path in sorted([*ROOT.glob("objects/*.py"), ROOT / "shapes.py", ROOT / "camera.py", ROOT / "scene.py"]):
            key.update(path.read_bytes())
        file = CACHE / f"traced-{key.hexdigest()[:12]}.npz"
        if file.exists():
            with np.load(file) as saved:
                for name in self.FIELDS:
                    setattr(self, name, saved[name])
            self._points()
            return
        self._trace()
        CACHE.mkdir(parents=True, exist_ok=True)
        for old in CACHE.glob("traced-*.npz"):
            old.unlink()
        np.savez(file, **{name: getattr(self, name) for name in self.FIELDS})

    def _points(self) -> None:
        self.seen = np.flatnonzero(self.index >= 0)           # the rest looks out of the window
        dirs = self.camera.dirs[self.seen].astype(np.float32)
        self.dirs = dirs
        self.P = (self.camera.eye + self.camera.dirs[self.seen] * self.depth[self.seen, None]).astype(np.float32)

    def _trace(self) -> None:
        self.depth, self.index = self.scene.cast(self.camera.eye, self.camera.dirs)
        self._points()
        self.N = np.zeros(self.P.shape, np.float32)
        which = self.index[self.seen]
        for i in np.unique(which):
            sel = np.flatnonzero(which == i)
            self.N[sel] = self.scene.shapes[i].normal(self.P[sel])
        away = np.einsum("ij,ij->i", self.N, self.dirs) > 0
        self.N[away] *= -1
        self.start = self.P + self.N * BIAS
        rng = np.random.default_rng(3)
        n = len(self.P)

        free = np.zeros(n, np.float32)
        for _ in range(AO_RAYS):
            d = self._scatter(rng)
            free += ~self.scene.blocked(self.start, d, AO_REACH)
        self.open = self._smooth(free / AO_RAYS)

        (z0, z1), (y0, y1) = shell.WIN_Z, shell.WIN_Y
        got = np.zeros(n, np.float32)
        for i in range(3):
            for j in range(3):
                r = rng.random((n, 2), np.float32)
                to = np.stack([np.full(n, -shell.T, np.float32), y0 + (j + r[:, 1]) / 3 * (y1 - y0),
                               z0 + (i + r[:, 0]) / 3 * (z1 - z0)], axis=1)
                share, d, dist = self._reach(to)
                got += share * np.maximum(-d[:, 0], 0) / (np.pi * dist ** 2 + 0.2)
        self.sky = self._smooth(got * (z1 - z0) * (y1 - y0) / 9)

        lamp = np.zeros(n, np.float32)
        for _ in range(3):
            to = desk.BULB + rng.normal(0, 0.018, (n, 3))
            share, d, dist = self._reach(to.astype(np.float32))
            cone = smoothstep(-0.05, 0.95, -(d @ desk.LAMP_AXIS.astype(np.float32)))
            lamp += share * cone / (dist ** 2 + 0.09)
        self.lamp = lamp / 3

        glow = np.zeros(n, np.float32)
        for _ in range(4):
            to = DESK_GLOW + rng.uniform(-1, 1, (n, 3)) * (0.24, 0.03, 0.42)
            share, d, dist = self._reach(to.astype(np.float32))
            glow += share / (dist ** 2 + 0.25)
        self.glow = self._smooth(glow / 4)

        share, d, dist = self._reach((desk.FLAME + rng.normal(0, 0.006, (n, 3))).astype(np.float32))
        self.candle = share / (dist ** 2 + 0.004)

        self.gloss_sky, self.gloss_lamp = np.zeros(n, np.float32), np.zeros(n, np.float32)
        glossy = np.isin(which, [i for i, s in enumerate(self.scene.shapes) if s.material in palette.GLOSS])
        sel = np.flatnonzero(glossy & (self.N[:, 1] > 0.9))
        for _ in range(4):
            m = self.N[sel] + rng.normal(0, 1, (len(sel), 3)).astype(np.float32) * np.float32(0.07)
            m /= np.linalg.norm(m, axis=1, keepdims=True)
            d = self.dirs[sel] - 2 * np.einsum("ij,ij->i", self.dirs[sel], m)[:, None] * m
            t = -self.start[sel, 0] / np.where(d[:, 0] < -1e-4, d[:, 0], -1e-4)
            hit = self.start[sel] + d * t[:, None]
            ok = (d[:, 0] < -1e-4) & (hit[:, 1] > y0) & (hit[:, 1] < y1) & (hit[:, 2] > z0) & (hit[:, 2] < z1)
            ok[ok] = ~self.scene.blocked(self.start[sel][ok], d[ok], t[ok] - 0.01)
            fresnel = 0.06 + 0.94 * (1 - np.abs(np.einsum("ij,ij->i", self.dirs[sel], m))) ** 5
            self.gloss_sky[sel] += ok * fresnel / 4
            to = desk.BULB + rng.normal(0, 0.03, (len(sel), 3)) - self.start[sel]
            dist = np.linalg.norm(to, axis=1)
            near = np.einsum("ij,ij->i", d, to) / dist
            lit = near > 0.90
            lit[lit] = ~self.scene.blocked(self.start[sel][lit], (to / dist[:, None])[lit], dist[lit])
            self.gloss_lamp[sel] += lit * smoothstep(0.90, 1.0, near) ** 3 * fresnel / 4
        self.gloss_lamp = self._smooth(self.gloss_lamp)
        self.gloss_sky = self._smooth(self.gloss_sky)

    def _scatter(self, rng) -> np.ndarray:
        v = rng.normal(size=self.P.shape).astype(np.float32)
        d = self.N * 1.0001 + v / np.linalg.norm(v, axis=1, keepdims=True)
        return d / np.linalg.norm(d, axis=1, keepdims=True)

    def _reach(self, to: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """(cosine on the surface, 0 where shadowed; direction; distance) toward one point per ray."""
        start = self.P + self.N * np.float32(BIAS)
        d = to - start
        dist = np.linalg.norm(d, axis=1)
        d = (d / dist[:, None]).astype(np.float32)
        share = np.maximum(np.einsum("ij,ij->i", self.N, d), 0.0)
        sel = np.flatnonzero(share > 0)
        share[sel[self.scene.blocked(start[sel], d[sel], dist[sel])]] = 0.0
        return share, d, dist

    def _smooth(self, values: np.ndarray, radius: int = 3) -> np.ndarray:
        """Average over neighbouring rays on the same flat surface: removes the grain, keeps the edges."""
        cam = self.camera
        slot = np.full(cam.n, -1)
        slot[self.seen] = np.arange(len(self.seen))
        px, py = self.seen % cam.width, self.seen // cam.width

        def part(step):
            dx, dy = step
            x, y = px + dx, py + dy
            ok = (x >= 0) & (x < cam.width) & (y >= 0) & (y < cam.height)
            other = np.where(ok, slot[np.where(ok, y * cam.width + x, 0)], -1)
            off = np.abs(np.einsum("ij,ij->i", self.P[other] - self.P, self.N))
            same = (other >= 0) & (off < 0.005) & (np.einsum("ij,ij->i", self.N[other], self.N) > 0.9)
            return np.where(same, values[other], 0.0), same

        total, weight = np.zeros(len(values)), np.zeros(len(values))
        steps = [(dx, dy) for dy in range(-radius, radius + 1) for dx in range(-radius, radius + 1)]
        for got, same in _POOL.map(part, steps):
            total += got
            weight += same
        return (total / weight).astype(np.float32)


class Renderer:
    def __init__(self, camera: Camera, samples: int = 1, look: Look | None = None):
        self.camera, self.look = camera, look or Look()
        self.traced = t = Traced(camera, build())
        self.albedo, self.emission = np.zeros(t.P.shape), np.zeros(t.P.shape)
        gloss = np.zeros(len(t.P))
        which = t.index[t.seen]
        for i in np.unique(which):
            sel, shape = np.flatnonzero(which == i), t.scene.shapes[i]
            if shape.material in palette.GLOWING:
                self.emission[sel] = palette.GLOWING[shape.material]
            else:
                self.albedo[sel] = palette.albedo(shape, t.P[sel].astype(float))
            gloss[sel] = palette.GLOSS.get(shape.material, 0.0)
        extras.on_wall(t.P, self.albedo)
        k = self.look
        # More of the room's stray light falls on what faces up than on the ceiling.
        up = 1.75 + 0.75 * t.N[:, 1]
        light = (k.ambient * (up * t.open ** 1.2)[:, None] + k.sky * t.sky[:, None] + k.lamp * t.lamp[:, None]
                 + k.glow * t.glow[:, None] + k.fill * self._fill()[:, None])
        self.still = (self.albedo * light + self.emission
                      + gloss[:, None] * (t.gloss_sky[:, None] * _v(0.10, 0.22, 0.50) + t.gloss_lamp[:, None] * _v(3.2, 1.7, 0.7)))
        flame = [i for i, shape in enumerate(t.scene.shapes) if shape.material == "flame"]
        self.flicker = self.albedo * k.candle * t.candle[:, None] + self.emission * np.isin(which, flame)[:, None]
        self.still -= self.emission * np.isin(which, flame)[:, None]
        self.without_rabbit = build(rabbit=False)
        # Each ray of a pixel looks at its own spot of the car's lamp, the same ones in every pixel: no grain.
        n = samples
        sx, sy = t.seen % camera.width % n, t.seen // camera.width % n
        spot = (sx * n + (sy + sx) % n + 0.5) / n ** 2 - 0.5
        self.jitter = np.stack([np.zeros(len(t.P)), (sy + 0.5) / n * 0.06 - 0.03, spot * 0.18], axis=1).astype(np.float32)

    def _fill(self) -> np.ndarray:
        """A wide soft lamp in the middle of the room that nobody sees: light that has bounced about, kinder to the
        faces turned to the camera than plain ambient light. No shadows but the corners'."""
        t = self.traced
        to = np.array([1.55, 1.35, 1.85]) - t.P
        r2 = np.einsum("ij,ij->i", to, to)
        cos = np.einsum("ij,ij->i", t.N, to) / np.sqrt(r2)
        return np.maximum(0.2 + 0.8 * cos, 0.0) / (r2 + 0.9) * t.open * (t.N[:, 1] > -0.9)

    def headlights(self, car: traffic.Seen, t: float) -> np.ndarray:
        """Light of a car through the window. One ray each, to a spot on a lamp of some width: averaged over a pixel
        this gives the shadows a soft edge."""
        T = self.traced
        out = np.zeros(len(T.P))
        middle = np.array([traffic.STREET_X, car.height, car.z], np.float32)
        y, z, opening = outside.through_glass(T.P, middle)
        sel = np.flatnonzero(opening | (T.P[:, 0] < 0))       # the rest has a wall in between
        start = T.P[sel] + T.N[sel] * np.float32(BIAS)
        d = middle + self.jitter[sel] - start
        dist = np.linalg.norm(d, axis=1)
        d /= dist[:, None]
        share = np.maximum(np.einsum("ij,ij->i", T.N[sel], d), 0.0) * outside.beam(car, -d)
        wall = (T.P[sel, 2] > shell.D - 0.005) & (car.height > 1.0)        # only the van's light reaches the rabbit
        for scene, part in ((T.scene, ~wall), (self.without_rabbit, wall)):
            go = np.flatnonzero((share > 1e-4) & part)
            share[go[scene.blocked(start[go], d[go], dist[go])]] = 0.0
        go = np.flatnonzero((share > 0) & wall)
        k = ((bed.PUPPET[2] - start[go, 2]) / d[go, 2])[:, None]
        at = start[go] + d[go] * k
        share[go[bed.puppet(at[:, 0], at[:, 1], car.raised, car.swing)]] = 0.0
        share *= 1 - 0.5 * outside.drops(y[sel], z[sel], t, 0.024)
        out[sel] = np.where(T.P[sel, 0] < 0, 0.2 * share, share) / dist ** 2  # the wet glass dims the frame's own edges
        return self.look.headlight * out[:, None]

    def bounce(self, direct: np.ndarray) -> np.ndarray:
        """One invisible lamp at the middle of the lit patch, with the patch's mean facing and colour."""
        t, cam = self.traced, self.camera
        facing = np.maximum(-np.einsum("ij,ij->i", t.dirs, t.N), 0.05)
        area = t.depth[t.seen] ** 2 * cam.solid_angle[t.seen] / facing
        flux = direct * self.albedo * area[:, None]
        w = flux.sum(axis=1)
        if w.sum() < 1e-6:
            return np.zeros(t.P.shape)
        normal = w @ t.N / w.sum()
        normal /= np.linalg.norm(normal)
        to = w @ t.P / w.sum() + normal * 0.3 - t.P
        r2 = np.einsum("ij,ij->i", to, to)
        d = to / np.sqrt(r2)[:, None]
        cos = np.maximum(np.einsum("ij,ij->i", t.N, d), 0.0)
        leaving = 0.25 + 0.75 * np.maximum(-d @ normal, 0.0)   # the patch is wide: some light goes sideways
        return flux.sum(axis=0) * (self.look.bounce * cos * leaving / (np.pi * (r2 + 0.9)) * t.open)[:, None]

    def behind(self, car: traffic.Seen) -> np.ndarray:
        """A car that comes toward us lights the wall behind the camera. No pixel shows that patch, so its bounce is
        worked out from the window: all the light that enters, sent back from where the beam ends."""
        T = self.traced
        if car.side > 0:
            return np.zeros(T.P.shape)
        lamp, pane = np.array([traffic.STREET_X, car.height, car.z]), np.array([shell.GLASS_X, 1.55, 2.5])
        d = pane - lamp
        dist = np.linalg.norm(d)
        d /= dist
        light = outside.beam(car, d[None])[0] * d[0] / dist ** 2 * 1.1
        to_near = -pane[2] / min(d[2], -1e-3)
        to_side = (shell.W - pane[0]) / d[0]
        end = pane + d * min(to_near, to_side)
        to = end * 0.9 + np.array([1.5, 1.4, 1.5]) * 0.1 - T.P
        r2 = np.einsum("ij,ij->i", to, to)
        cos = np.maximum(np.einsum("ij,ij->i", T.N, to) / np.sqrt(r2), 0.0)
        return self.look.headlight * np.array([0.67, 0.56, 0.49]) * (light * self.look.bounce * cos / (np.pi * (r2 + 0.9)) * T.open)[:, None]

    def render(self, t: float = 0.0, cars: list[traffic.Seen] | None = None) -> np.ndarray:
        """Linear colours (n, 3) at loop position t (0..1). cars: instead of those of the script."""
        cars = traffic.at(t * traffic.SECONDS) if cars is None else cars
        flame = outside.flame(t)
        shown = self.still + self.flicker * flame
        for car in cars:
            direct = self.headlights(car, t)
            shown = shown + self.albedo * (direct + self.bounce(direct) + self.behind(car))
        color = np.zeros((self.camera.n, 3))
        color[self.traced.seen] = shown
        out = np.flatnonzero(self.traced.index < 0)
        color[out] = outside.view(self.camera, out, t, cars)
        outside.curtain(self.camera, self.traced.depth, color, t, cars)
        outside.steam(self.camera, self.traced.depth, color, t)
        outside.halo(self.camera, color, desk.FLAME, 0.030, 0.55 * flame)
        outside.halo(self.camera, color, desk.BULB, 0.085, 0.16)
        return color
