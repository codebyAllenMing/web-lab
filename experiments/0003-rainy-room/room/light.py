"""Light. What does not move is traced once (about a minute) and cached in out/cache/ under a hash of room/*.py.

Layer      the rays of a set of pixels: where they end, the colour there, how open it is to the sky and the room, and apart
           from it how much each lamp and each flame adds; those go on and off.
Renderer   the whole picture as one Layer, small Layers for the cat's poses, and per frame the colour of the hour, the
           sun through the window, flames, glows, rain and steam.
"""

from __future__ import annotations

import hashlib
import inspect
from pathlib import Path

import numpy as np

from room import day, outside
from room.camera import Camera
from room.noise import smoothstep
from room.pictures import COLORS, GLOW, display, paint, pressed
from room.shapes import rgb
from room.scene import BEDSIDE, BULBS, CANDLE, CANDLE_2, D, GLASS_Z, LAMP, LANTERN, NEON, SHELF_LAMP, T, WIN_X, WIN_Y, build

ROOT = Path(__file__).resolve().parent
CACHE = ROOT.parent / "out" / "cache"
BIAS = np.float32(2e-3)
FLAMES = (CANDLE, CANDLE_2, LANTERN)
FIELDS = ("rays", "depth", "P", "N", "albedo", "open", "share", "lamps", "area", "screen", "thing")
MOVING = ("depth", "P", "N", "albedo", "open", "share", "lamps", "area", "screen", "thing")     # what a pose of the cat replaces
SOURCES = ("candle", "candle 2", "lantern", "desk", "bedside", "string", "neon")           # order of Layer.lamps
# Light of the hour on (stray light, the window's sky, light bounced about the room, the near desk, sheer cloth), and the eye.
HOURS = {"dusk": ((0.040, 0.023, 0.018), (1.25, 0.76, 0.60), (0.105, 0.062, 0.041), (0.052, 0.028, 0.015), (0.16, 0.10, 0.09), 1.0),
         "blue": ((0.022, 0.019, 0.027), (0.30, 0.42, 0.88), (0.056, 0.041, 0.040), (0.042, 0.024, 0.015), (0.035, 0.045, 0.085), 1.0),
         "night": ((0.013, 0.013, 0.022), (0.09, 0.15, 0.36), (0.026, 0.020, 0.024), (0.026, 0.016, 0.012), (0.014, 0.019, 0.042), 1.0),
         "dawn": ((0.070, 0.056, 0.066), (1.90, 1.45, 1.60), (0.150, 0.118, 0.122), (0.085, 0.066, 0.064), (0.34, 0.25, 0.28), 1.0),
         "day": ((0.300, 0.285, 0.280), (5.40, 5.60, 6.00), (0.620, 0.580, 0.545), (0.300, 0.280, 0.260), (0.80, 0.80, 0.82), 0.82)}


class Layer:
    """Rays that leave through the window keep their place, with colour 0 and depth inf."""

    def __init__(self, camera: Camera, pose, rays: np.ndarray, samples: int):
        self.camera, self.scene, whole = camera, build(pose), rays
        depth, index = self.scene.cast(camera.eye, camera.dirs[rays])
        seen = index >= 0
        self.rays, self.depth, which = rays[seen], depth[seen], index[seen]
        dirs = camera.dirs[self.rays].astype(np.float32)
        self.P = (camera.eye + camera.dirs[self.rays] * self.depth[:, None]).astype(np.float32)
        n = len(self.P)
        self.N, self.albedo, glow = np.zeros((n, 3), np.float32), np.zeros((n, 3), np.float32), np.zeros((n, 3))
        self.screen, self.thing = np.zeros((n, 3), np.float32), np.zeros(n, np.int8)       # thing: 1 cat, 2 the laptop's display, 3 outside
        cloth = np.zeros(n)
        for i in np.unique(which):
            sel, shape = np.flatnonzero(which == i), self.scene.shapes[i]
            self.N[sel] = shape.normal(self.P[sel])
            q = shape.local(self.P[sel]).astype(float)
            if shape.material in GLOW:
                lower = 0.75 + 0.35 * (q[:, 1] < 0) if "lit" in shape.material else np.ones(len(sel))
                glow[sel] = np.outer(lower, GLOW[shape.material])
                self.albedo[sel] = rgb(COLORS[shape.material])        # what it looks like when it is off
            elif shape.material == "display":
                self.screen[sel], self.thing[sel] = q, 2
            else:
                self.albedo[sel] = paint(shape.material, q, self.P[sel].astype(float), shape)
                cloth[sel] = shape.material == "curtain"
                if shape.material == "cat":
                    self.thing[sel] = 1
        self.N[np.einsum("ij,ij->i", self.N, dirs) > 0] *= -1
        facing = np.maximum(-np.einsum("ij,ij->i", dirs, self.N), 0.05)
        self.area = (self.depth ** 2 * camera.solid_angle[self.rays] / facing).astype(np.float32)
        self._trace(samples, glow, cloth)
        for name in FIELDS[1:]:                                 # back to one value for every ray asked for
            got = getattr(self, name)
            full = np.zeros((7, len(whole), 3) if name == "lamps" else (len(whole), *got.shape[1:]), got.dtype)
            full[(slice(None), seen) if name == "lamps" else seen] = got
            setattr(self, name, full)
        self.rays = whole
        self.depth[~seen], self.thing[~seen] = np.inf, 3

    def _random(self, rng, normal=False) -> np.ndarray:
        """Numbers that belong to a ray of the camera, whatever the layer: a pose then differs only where it must."""
        store = self.camera.__dict__.setdefault("numbers", [])
        if self.drawn == len(store):
            n = self.camera.n
            store.append((rng.standard_normal((n, 3), np.float32) if normal else rng.random((n, 3), np.float32)).astype(np.float16))
        self.drawn += 1
        return store[self.drawn - 1][self.rays].astype(np.float32)

    def _trace(self, samples, glow, cloth) -> None:
        rng, n, self.drawn = np.random.default_rng(2 + len(self.camera.__dict__.get("numbers", []))), len(self.P), 0
        free = np.zeros(n)
        for _ in range(8):
            v = self._random(rng, True)
            d = self.N * 1.0001 + v / np.linalg.norm(v, axis=1, keepdims=True)
            free += ~self.scene.blocked(self.P + self.N * BIAS, d / np.linalg.norm(d, axis=1, keepdims=True), 0.5)
        self.open = self.smooth(free / 8)
        wide, high = WIN_X[1] - WIN_X[0], WIN_Y[1] - WIN_Y[0]
        sky = np.zeros(n)
        for i in range(3):
            for j in range(3):
                r = self._random(rng)
                to = np.stack([WIN_X[0] + (i + r[:, 0]) / 3 * wide, WIN_Y[0] + (j + r[:, 1]) / 3 * high, np.full(n, D + T)], axis=1)
                share, d, dist = self.reach(to)
                sky += share * np.maximum(d[:, 2], 0) / (np.pi * dist ** 2 + 0.2) * wide * high / 9
        self.share = np.stack([self.open ** 1.3 * (1.3 + 0.5 * self.N[:, 1]), self.smooth(sky), self.near(np.array([1.7, 1.7, 2.3]), 0.9),
                               self.near(np.array([1.5, 1.35, 0.55]), 0.18), cloth], axis=1).astype(np.float32)
        aim = np.array([0.20, -0.95, 0.10]) / np.linalg.norm([0.20, -0.95, 0.10])
        lit = []
        for at, size, near, color, cone in ((CANDLE + [0, 0.01, 0], 0.008, 0.012, (0.052, 0.026, 0.009), None), (CANDLE_2 + [0, 0.02, 0], 0.01, 0.02, (0.050, 0.024, 0.008), None),
                                            (LANTERN + [-0.10, 0.05, -0.05], 0.03, 0.04, (0.040, 0.019, 0.007), None), (LAMP, 0.02, 0.05, (0.40, 0.245, 0.115), aim),
                                            (BEDSIDE + [0, 0.10, -0.15], 0.03, 0.06, (0.20, 0.105, 0.042), None), (SHELF_LAMP + [0, -0.06, -0.06], 0.02, 0.03, (0.055, 0.030, 0.012), None)):
            share, d, dist = self.reach(at + self._random(rng, True) * size)
            k = 1.0 if cone is None else 0.10 + smoothstep(0.05, 0.75, -(d @ cone))
            lit.append(np.outer(self.smooth(share * k / (dist ** 2 + near), 2), color))
        lit[5] = lit[5] + np.outer(sum(self.near(b, 0.05) for b in BULBS[::2]), (0.0105, 0.0060, 0.0027))
        lit.append(np.outer(self.near(NEON + [-0.08, 0, 0], 0.08), (0.10, 0.042, 0.016)))
        far = np.stack([np.linalg.norm(self.P - at, axis=1) for at in (CANDLE, CANDLE_2, LANTERN, LAMP, BEDSIDE, SHELF_LAMP, NEON)])
        owner = np.argmin(far, axis=0)                          # shades, wax and glass shine with the lamp they belong to
        self.lamps = np.stack([self.albedo * a + glow * (owner == i)[:, None] for i, a in enumerate(lit)]).astype(np.float32)

    def near(self, at, size) -> np.ndarray:
        """Light of a small lamp without shadows but the corners'."""
        to = at - self.P
        r2 = np.einsum("ij,ij->i", to, to)
        return np.maximum(0.15 + 0.85 * np.einsum("ij,ij->i", self.N, to) / np.sqrt(r2), 0) / (r2 + size) * self.open

    def reach(self, to):
        start = self.P + self.N * BIAS
        d = (to - start).astype(np.float32)
        dist = np.linalg.norm(d, axis=1)
        d /= dist[:, None]
        share = np.maximum(np.einsum("ij,ij->i", self.N, d), 0.0)
        sel = np.flatnonzero(share > 0)
        share[sel[self.scene.blocked(start[sel], d[sel], dist[sel])]] = 0
        return share, d, dist

    def smooth(self, values, radius=3) -> np.ndarray:
        """Average over neighbouring rays on the same flat surface: removes the grain, keeps the edges."""
        cam = self.camera
        slot = np.full(cam.n, -1)
        slot[self.rays] = np.arange(len(self.rays))
        px, py = self.rays % cam.width, self.rays // cam.width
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


class Renderer:
    def __init__(self, camera: Camera, samples: int):
        self.camera, self.samples, self.scene = camera, samples, build()
        key = hashlib.sha1(repr((camera.width, camera.height)).encode())
        for name in ("camera", "noise", "pictures", "scene", "shapes"):
            key.update((ROOT / f"{name}.py").read_bytes())
        key.update(inspect.getsource(Layer).encode())
        self.key = key.hexdigest()[:12]
        base = self._layer(None, np.arange(camera.n))
        for name in FIELDS[1:]:
            setattr(self, name, base[name])
        self.pose, self.kept, self.empty = None, None, self.scene

        n, rays = samples, np.arange(camera.n)                  # each ray of a pixel looks at its own spot of the sun
        sx, sy = rays % camera.width % n, rays // camera.width % n
        spot = (sx * n + (sy + sx) % n + 0.5) / n ** 2 * 2 - 1
        self.spread = (np.stack([spot, (sy + 0.5) / n * 2 - 1, spot * 0], axis=1) * (0.010, 0.010, 0.0)).astype(np.float32)
        self.marks = self._marks()
        self.out = np.flatnonzero(self.thing == 3)
        self.city = outside.City(camera, self.out)
        deep = self.depth.copy()
        self.bulbs = [(outside.Glow(camera, deep, b, 0.013, 0.85), outside.Glow(camera, deep, b, 0.050, 0.07 * (i % 2 == 0)), 3 + i * 7 % 11, i * 2.4) for i, b in enumerate(BULBS)]
        self.steady = [(name, outside.Glow(camera, deep, *a)) for name, *a in (("desk", LAMP, 0.13, 0.22), ("bedside", BEDSIDE, 0.22, 0.28), ("string", SHELF_LAMP, 0.12, 0.25),
                                                                                ("neon", NEON, 0.22, 0.30, (1.0, 0.45, 0.18)))]
        self.halos = [outside.Glow(camera, deep, at, size, k) for at, size, k in ((CANDLE, 0.035, 0.35), (CANDLE_2, 0.07, 0.30), (LANTERN, 0.14, 0.25))]
        self.steam = outside.Steam(camera, deep)
        self.fires = [outside.Flame(camera, deep, CANDLE + [0, 0.002, 0], 0.024, 1), outside.Flame(camera, deep, CANDLE_2 + [0, -0.002, 0], 0.019, 2),
                      outside.Flame(camera, deep, LANTERN + [0, 0.0, -0.08], 0.030, 3)]

    def _marks(self) -> tuple[np.ndarray, np.ndarray] | None:
        """Rays on the marks pressed into the sketchbook: one wall of the groove lies in shade, the other catches light."""
        mask = pressed()
        if mask is None:
            return None
        book = next(s for s in self.scene.shapes if s.name == "pages" and s.half[0] > 0.1)
        near = np.flatnonzero((np.abs(self.P - book.origin) < 0.4).all(axis=1) & (self.thing == 0))
        q = book.local(self.P[near])
        on = (np.abs(q) < book.half + 0.001).all(axis=1) & (q[:, 1] > 0)
        near, q, (h, w) = near[on], q[on], mask.shape

        def at(dx, dy):
            x, y = (q[:, 0] / book.half[0] + 1) / 2 * w + dx, (1 - q[:, 2] / book.half[2]) / 2 * h + dy
            return mask[np.clip(y, 0, h - 1).astype(int), np.clip(x, 0, w - 1).astype(int)]
        relief = 0.75 * at(-4, -5) - at(0, 0)
        some = np.abs(relief) > 0.01
        return near[some], relief[some].astype(np.float32)

    def _layer(self, pose, rays) -> dict:
        """Of a pose, only the rays are kept that differ from the empty room."""
        file = CACHE / f"{self.key}-{pose.key if pose else 'empty'}.npz"
        if file.exists():
            with np.load(file) as saved:
                return {name: saved[name] for name in FIELDS}
        CACHE.mkdir(parents=True, exist_ok=True)
        for old in CACHE.glob("*.npz"):
            if not old.name.startswith(self.key):
                old.unlink()
        layer = Layer(self.camera, pose, rays, self.samples)
        got = {name: getattr(layer, name) for name in FIELDS}
        if pose:
            x, y = rays % self.camera.width, rays // self.camera.width
            inner = (x > x.min() + 4) & (x < x.max() - 4) & (y > y.min() + 4) & (y < y.max() - 4)
            differs = (got["thing"] == 1) | (np.abs(got["share"] - self.share[rays]).max(axis=1) > 0.004) | (np.abs(got["lamps"] - self.lamps[:, rays]).max(axis=(0, 2)) > 0.0015)
            keep = inner & differs
            got = {name: got[name][:, keep] if name == "lamps" else got[name][keep] for name in FIELDS}
            got |= {name: got[name].astype(np.float16) for name in ("albedo", "share", "lamps")}
        np.savez(file, **got)
        return got

    def _set_pose(self, pose) -> None:
        """Write the rays that this pose of the cat changes into the picture's arrays."""
        if self.pose == pose.key:
            return
        if self.kept:
            at, old = self.kept
            for name in MOVING:
                getattr(self, name)[(slice(None), at) if name == "lamps" else at] = old[name]
        self.kept = None                                        # _layer compares with the empty room
        middle, half = pose.box
        corners = [self.camera.project(pose.place + (middle + half * np.array([x, y, z])) @ pose.axes) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]
        u, v = np.array(corners).T
        w, h, rim = self.camera.width, self.camera.height, 16 * self.samples
        x, y = np.meshgrid(np.arange(max(int(u.min() * w) - rim, 0), min(int(u.max() * w) + rim, w)), np.arange(max(int(v.min() * h) - rim, 0), min(int(v.max() * h) + rim, h)))
        new = self._layer(pose, np.sort((y * w + x).ravel()))
        at, place = new["rays"], {name: (slice(None), new["rays"]) if name == "lamps" else new["rays"] for name in MOVING}
        self.kept = at, {name: getattr(self, name)[place[name]].copy() for name in MOVING}
        for name in MOVING:
            getattr(self, name)[place[name]] = new[name]
        self.pose, self.scene = pose.key, build(pose)

    def sun(self, way: np.ndarray, color: np.ndarray, second: float) -> np.ndarray:
        """Sunlight through the window on what it meets, and its bounce as one lamp at the middle of the lit places."""
        k = (GLASS_Z - self.P[:, 2]) / way[2]
        x, y = self.P[:, 0] + way[0] * k, self.P[:, 1] + way[1] * k
        edge = 0.06
        share = np.maximum(self.N @ way, 0.0)
        go = np.flatnonzero((share > 1e-3) & (self.thing != 3) & (k > 0) & (x > WIN_X[0] - edge) & (x < WIN_X[1] + edge) & (y > WIN_Y[0] - edge) & (y < WIN_Y[1] + edge))
        if not len(go):
            return np.zeros(self.P.shape)
        d = (way + self.spread[go]).astype(np.float32)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        lit = share[go] * ~self.scene.blocked(self.P[go] + self.N[go] * BIAS, d, k[go] + 0.5)
        lit *= 1 - 0.35 * day.wet(second) * outside.drops(x[go], y[go], second / day.SECONDS, 0.030)
        direct = np.outer(lit, color)
        flux = direct * self.albedo[go] * self.area[go, None]
        w = flux.sum(axis=1)
        out = np.zeros(self.P.shape)
        if w.sum() > 1e-6:
            normal = w @ self.N[go] / w.sum()
            to = w @ self.P[go] / w.sum() + normal / max(np.linalg.norm(normal), 1e-6) * 0.3 - self.P
            r2 = np.einsum("ij,ij->i", to, to)
            cos = np.maximum(np.einsum("ij,ij->i", self.N, to) / np.sqrt(r2), 0)
            out = np.outer(cos / (np.pi * (r2 + 0.9)) * self.open, flux.sum(axis=0) * 1.6)
        out[go] += direct
        return self.albedo * out

    def render(self, second: float) -> np.ndarray:
        """Linear colours (n, 3) at a second of the loop."""
        second = second % day.SECONDS
        t, looks = second / day.SECONDS, day.looks(second)
        self._set_pose(day.pose(second))
        hour = [sum(share * np.asarray(HOURS[look][i], float) for look, share in looks.items()) for i in range(6)]
        candles = day.lamp("candles", second)
        burn = [outside.flicker(t, i + 1) * candles for i in range(3)]
        on = {"desk": day.lamp("desk", second), "bedside": day.lamp("bedside", second), "string": day.lamp("string", second), "neon": day.lamp("neon", second)}
        shown = self.albedo * (self.share @ np.array(hour[:5]))
        for lamp, k in zip(self.lamps, [*burn, on["desk"], on["bedside"], on["string"], on["neon"]]):
            if k > 0:
                shown += lamp * k
        screen = np.flatnonzero(self.thing == 2)
        shown[screen] += display(self.screen[screen].astype(float), t) * (0.75 + 0.5 * looks["day"])
        sun = day.sun(second)
        if sun:
            shown += self.sun(*sun, second)
        if self.marks:                                          # hardly there, but for the moment when the sun comes round
            at, relief = self.marks
            shown[at] *= (1 + day.marks(second) * relief)[:, None]
        color = shown
        clear = self.thing[self.out] == 3                       # not where the cat sits before the window
        color[self.out[clear]] = (self.city.paint(second) * (1 + 0.25 * looks["day"]))[clear]
        if on["string"] > 0:
            for small, wide, n, phase in self.bulbs:
                k = on["string"] * (0.80 + 0.20 * np.sin(4 * np.pi * n * t + phase) + 0.08 * np.sin(4 * np.pi * (n + 13) * t + 2 * phase))
                small.paint(color, k)
                wide.paint(color, k)
        for name, glow in self.steady:
            glow.paint(color, on[name])
        for glow, fire, k in zip(self.halos, self.fires, burn):
            glow.paint(color, k)
            fire.paint(color, t, candles)
        self.steam.paint(color, t, 0.055 + 0.035 * looks["dawn"] + 0.11 * looks["day"])
        level = color @ (0.3, 0.5, 0.2)                         # deeper shadows, the lit places a little brighter
        return color * (hour[5] * (1.22 * level / (level + 0.022) + 0.06))[:, None]
