"""The sky: sun disc and glow, moon, stars, and the clouds of the reference images.

The plain gradient (zenith to horizon, from the clock) is already in the frame when paint() runs:
the core puts it on every pixel that hits nothing. This object paints over those pixels only, so
anything in front of the sky (posts, palm, boats) hides it without further work.

Clouds are placed by hand in angle space (azimuth, elevation in degrees), where the three reference
images put them: a big cumulus and a medium one on the left, a low flat band and small puffs along the
horizon, the right half nearly clear for the sun, the moon and the palm. A physical cloud layer was
considered and rejected: the reference clouds are far larger near the horizon than a
layer at any plausible height would make them.

Each cloud is a pile of blobs under an envelope read off the reference: tall at one end, stepping
down to a thin tail at the other. The outline is where the blobs' summed field crosses a threshold
(metaballs), cut by a flat base. Inside it every pixel belongs to the smallest blob covering it and is
shaded as a little sphere, bright on top and shaded below: the cauliflower look. Colours (lit, shade)
are the references' own, keyed on the sun's elevation.

Loop seam: every cloud lives through whole cycles per loop. It grows, drifts right a few degrees,
and dissolves. Clouds with cycles = 1 (the two large ones, a small one, two streaks) do it in the
dark, as the moon sets and they are nearly invisible: they dissolve from 01:00 to 04:00 and grow
again from 04:00 to 05:45, before dawn. The others live two or three times a loop. Shapes depend on the cycle number
modulo the cycles per loop, so the frame after the last one is the first one.
"""

from __future__ import annotations

import numpy as np

from beach import clock, config
from beach.noise import smoothstep, value_noise
from beach.types import BaseObject, Frame, State

SUN_RADIUS = 0.9    # degrees; larger than the real 0.27 so the disc is a few pixels across
MOON_RADIUS = 1.0
PIXEL_DEG = config.HFOV_DEG / config.WIDTH  # one internal pixel, in degrees, for one-pixel soft edges

# Clouds, measured on reference/afternoon.png (sunset.png and night.png share the layout).
# kind: "cumulus" | "streak" (thin, see-through); az: centre in degrees, negative = left;
# base: elevation of the flat base; w, h: size in degrees; peak: where along the width (0..1) the
# cloud is tallest; tail: height at the right end as a fraction of h; lumps: spacing of mounds
# along the width (0 = none);
# cycles: lives per loop; phase: where in its life the cloud is at t = 0; drift: degrees per life.
_BIG = dict(kind="cumulus", cycles=1, tail=0.08)
_SMALL = dict(kind="cumulus", drift=4.0)
_STREAK = dict(kind="streak")
CLOUDS = (
    dict(_BIG, az=-22.0, base=2.6, w=15.5, h=7.7, peak=0.30, lumps=0.3, seed=1, drift=5.0),
    dict(_BIG, az=-4.2, base=3.7, w=11.0, h=3.1, peak=0.30, lumps=0.4, seed=3, drift=6.0),
    dict(_SMALL, az=-25.5, base=1.8, w=3.6, h=1.1, peak=0.4, tail=0.3, seed=11, cycles=1),
    dict(_SMALL, az=-5.8, base=1.9, w=4.6, h=1.2, peak=0.4, tail=0.2, seed=5, cycles=2, phase=0.35),
    dict(_SMALL, az=6.4, base=1.7, w=3.4, h=1.2, peak=0.6, tail=0.3, seed=6, cycles=3, phase=0.0),
    dict(_SMALL, az=15.0, base=2.3, w=4.0, h=1.0, peak=0.5, tail=0.3, seed=7, cycles=2, phase=0.55),
    dict(_SMALL, az=25.0, base=1.8, w=4.6, h=1.3, peak=0.35, tail=0.2, seed=8, cycles=2, phase=0.25),
    dict(_STREAK, az=-18.0, base=7.9, w=4.5, h=0.5, seed=9, cycles=2, phase=0.40, drift=4.0),
    dict(_STREAK, az=-14.0, base=1.1, w=10.0, h=0.5, seed=4, cycles=1, drift=5.0),
    dict(_STREAK, az=10.0, base=1.2, w=12.0, h=0.45, seed=10, cycles=1, drift=5.0),
)
# Once-a-loop clouds dissolve, jump back to where their drift starts and grow again in the darkest
# part of the night, as the moon sets: scene hours (dissolve from, gone and born again, full grown).
NIGHT_GAP_HOURS = (1.0, 4.0, 5.75)
_GAP = tuple(clock.t_at_hour(h) for h in NIGHT_GAP_HOURS)

# Cloud colours (linear RGB) against the sun's elevation; the references' colours taken back through
# the tone map. Evening: sunset.png at 1 degree, night.png at -12 (moonlit). Day: afternoon.png.
_CLOUD_EL = np.array([-12.0, -5.0, 1.0, 8.0, 25.0])
_CLOUD = {
    "evening_lit": np.array([(0.050, 0.100, 0.260), (0.305, 0.107, 0.195), (1.35, 0.420, 0.250),
                             (1.40, 0.95, 0.68), (1.50, 1.50, 1.50)]),
    "evening_shade": np.array([(0.004, 0.016, 0.065), (0.042, 0.032, 0.117), (0.305, 0.141, 0.305),
                               (0.434, 0.413, 0.688), (0.491, 0.597, 0.930)]),
    "morning_lit": np.array([(0.050, 0.100, 0.260), (0.25, 0.16, 0.22), (1.20, 0.66, 0.52),
                             (1.45, 1.20, 1.00), (1.50, 1.50, 1.50)]),
    "morning_shade": np.array([(0.004, 0.016, 0.065), (0.04, 0.04, 0.12), (0.305, 0.314, 0.591),
                               (0.43, 0.50, 0.80), (0.491, 0.597, 0.930)]),
}


def _envelope(x, peak: float, tail: float, lumps: float = 0.0):
    """Height of a cloud (0..1) along its width x (0..1): a quick rise to the peak, a long fall to the
    tail, and, with lumps > 0, mounds that far apart (the reference's big cloud steps down in three)."""
    x = np.clip(x, 0.0, 1.0)
    rise = 0.45 + 0.55 * (x / peak) ** 0.7
    fall = 1.0 - (1.0 - tail) * (np.clip(x - peak, 0.0, 1.0) / (1.0 - peak)) ** 1.2  # round on top
    out = np.where(x < peak, rise, fall)
    if lumps > 0.0:
        out = out * (0.86 + 0.14 * np.cos(2.0 * np.pi * (x - peak) / lumps))
    return out


_puff_cache: dict = {}


def _puffs(c: dict, life: int) -> np.ndarray:
    """The blobs of one life of a cloud; they depend only on the cloud and the life, so build them once."""
    key = (c["seed"], life)
    if key not in _puff_cache:
        _puff_cache[key] = _build_puffs(c, life)
    return _puff_cache[key]


def _build_puffs(c: dict, life: int) -> np.ndarray:
    """Blobs (u, v, r, bump) in degrees, relative to the cloud's centre and base, for one life.

    Cumulus: medium blobs fill the body under the envelope (bump = 0); small ones line its upper edge
    and dot its face (bump = 1), and are shaded one by one. Streak: one row of body blobs.
    """
    rng = np.random.default_rng(c["seed"] * 1000 + life)
    w, h = c["w"], c["h"]
    min_r = 1.6 * PIXEL_DEG
    out = []
    if c["kind"] != "cumulus":
        n = max(4, int(round(w / (0.8 * h))))
        for u in np.linspace(-0.5 * w, 0.5 * w, n) + rng.normal(0.0, 0.03 * w, n):
            r = max(h * rng.uniform(0.5, 0.8) * np.sqrt(max(1.0 - (2.0 * u / w) ** 2, 0.2)), min_r)
            out.append((u, r * 0.3, r, 0.0))
        return np.array(out)

    def top(u: float) -> float:
        return h * float(_envelope((u + 0.5 * w) / w, c["peak"], c["tail"], c.get("lumps", 0.0)))

    rb = float(np.clip(0.22 * h, 2.0 * PIXEL_DEG, 1.6))
    u = -0.5 * w + 0.5 * rb
    while u < 0.5 * w:  # the body: columns of blobs from the base up to the envelope
        t = top(u)
        if t < 2.2 * rb:
            r = max(0.5 * t, min_r)
            out.append((u, max(t - r, 0.3 * r), r, 0.0))
        else:
            v = 0.8 * rb
            while v + 0.7 * rb <= t:
                out.append((u + rng.normal(0.0, 0.15 * rb), v, rb * rng.uniform(0.9, 1.15), 0.0))
                v += rb
        u += 0.9 * rb
    u = -0.5 * w
    while u < 0.5 * w:  # bumps along the upper edge
        t = top(u)
        r = float(np.clip(rng.uniform(0.16, 0.30) * t, min_r, 1.2))
        out.append((u + 0.5 * r, max(t - 0.5 * r, 0.4 * r), r, 1.0))
        u += r * rng.uniform(0.9, 1.3)
    for _ in range(int(0.12 * w * h)):  # bumps on the face
        u = rng.uniform(-0.47, 0.47) * w
        t = top(u)
        if t > 1.2:
            r = float(np.clip(rng.uniform(0.14, 0.26) * t, min_r, 1.1))
            out.append((u, rng.uniform(0.3, 0.8) * t, r, 1.0))
    return np.array(out)


def _life(c: dict, t: float) -> tuple[int, float, float]:
    """Life number (0..cycles-1) at loop position t, how far through it (0..1), and its size (0..1)."""
    if c["cycles"] == 1:  # see NIGHT_GAP_HOURS
        f = (t - _GAP[1]) % 1.0
        grown, fading = _GAP[2] - _GAP[1], 1.0 - (_GAP[1] - _GAP[0])
        return 0, f, float(smoothstep(0.0, grown, f) * (1.0 - smoothstep(fading, 0.999, f)))
    x = t * c["cycles"] + c.get("phase", 0.0)
    n = int(np.floor(x))
    f = x - n
    return n % c["cycles"], f, float(smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.82, 1.0, f)))


def _angle(dirs: np.ndarray, toward: np.ndarray) -> np.ndarray:
    return np.degrees(np.arccos(np.clip(dirs @ toward, -1.0, 1.0)))


def _az_el(d: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Azimuth (0 = straight ahead = west, positive to the right) and elevation, in degrees."""
    d = np.atleast_2d(d)
    return np.degrees(np.arctan2(d[:, 0], d[:, 2])), np.degrees(np.arcsin(np.clip(d[:, 1], -1.0, 1.0)))


class Sky(BaseObject):
    name = "sky"

    def __init__(self):
        self._stars = None

    # --- stars -----------------------------------------------------------------------------------

    def _star_field(self, n: int):
        """Per pixel: brightness (0 for most), colour, twinkle cycles per loop and phase."""
        rng = np.random.default_rng(7)
        bright = np.where(rng.random(n) < 0.012, 0.15 + 0.85 * rng.random(n) ** 3, 0.0)
        warmth = rng.random(n)[:, None]
        color = np.array([0.75, 0.85, 1.0]) * (1 - warmth) + np.array([1.0, 0.9, 0.75]) * warmth
        cycles = rng.integers(20, 90, n)  # whole cycles per loop: the twinkle closes with the loop
        return bright, color, cycles, rng.random(n)

    # --- clouds ----------------------------------------------------------------------------------

    def _cloud(self, c: dict, s: State, az, el, light, lit, shade, rim, dim, col):
        """Composite one cloud over the pixels it covers (col is updated in place).

        light: where the light comes from, world axes; lit, shade: the cloud's two colours;
        rim: how strongly upward edges catch the light (moonlit and backlit clouds);
        dim: scales the lit faces (at night only the tops and edges stand out from the body).
        """
        life, f, grow = _life(c, s.t)
        if grow <= 0.0:
            return
        puffs = _puffs(c, life)
        boil = 1.0 + 0.07 * np.sin(2.0 * np.pi * (3 * s.t + np.arange(len(puffs)) * 0.37))  # 3 cycles/loop
        r = puffs[:, 2] * boil * (0.3 + 0.7 * grow)
        cu = c["az"] + c["drift"] * (f - 0.5)
        # Look only at the pixels the blobs can reach.
        pad = 2.0 * PIXEL_DEG
        u_lo, u_hi = (puffs[:, 0] - r).min() - pad, (puffs[:, 0] + r).max() + pad
        v_hi = (puffs[:, 1] + r).max() + pad
        sel = np.flatnonzero((az > cu + u_lo) & (az < cu + u_hi) & (el > c["base"] - 0.5) & (el < c["base"] + v_hi))
        if sel.size == 0:
            return
        u = az[sel] - cu
        v = el[sel] - c["base"]
        du = u[:, None] - puffs[None, :, 0]
        dv = v[:, None] - puffs[None, :, 1]
        r2 = (r * r)[None, :]
        q = np.clip(1.0 - (du * du + dv * dv) / r2, 0.0, 1.0)  # 1 at a blob's centre, 0 at its rim
        # Outline: metaballs, so blobs merge into one body, cut by the flat base.
        field = (q * q).sum(axis=1)
        grad_u = (-4.0 * q * du / r2).sum(axis=1)
        grad_v = (-4.0 * q * dv / r2).sum(axis=1)
        field = field + 0.10 * (value_noise(az[sel] * 2.5, el[sel] * 2.5, c["seed"]) - 0.5)
        slope = np.maximum(np.hypot(grad_u, grad_v), 1e-3)
        inside = (field - 0.3) / slope  # roughly the distance to the outline, in degrees
        base = v + 0.2 * (value_noise(az[sel] * 1.3, 3.0, c["seed"] + 1) - 0.5)
        alpha = smoothstep(0.0, PIXEL_DEG, np.minimum(inside, base)) * grow
        if c["kind"] == "streak":
            alpha = alpha * 0.5
        hit = alpha > 0.0
        if not hit.any():
            return
        sel, alpha, u, v, q = sel[hit], alpha[hit], u[hit], v[hit], q[hit]
        du, dv, inside = du[hit], dv[hit], inside[hit]
        up_edge = np.clip(-grad_v[hit] / slope[hit], 0.0, 1.0)  # 1 on outline facing up

        # A pixel under a bump (the smallest one covering it: small ones sit in front) is shaded as
        # that bump's sphere; elsewhere the body is smooth, its normal from the field's gradient.
        bump = puffs[:, 3] > 0.5
        order = np.argsort(np.argsort(-r))  # smallest blob -> highest rank
        score = np.where((q > 0.12) & bump[None, :], order[None, :] + 1.0, 0.0)
        owner = np.argmax(score, axis=1)
        k = np.arange(sel.size)
        on_bump = score[k, owner] > 0.0
        nx = np.where(on_bump, du[k, owner] / r[owner], -0.5 * grad_u[hit])
        ny = np.where(on_bump, dv[k, owner] / r[owner], -0.5 * grad_v[hit])
        scale = np.maximum(np.hypot(nx, ny), 1.0)
        nx, ny = nx / scale, ny / scale
        nz = np.sqrt(np.clip(1.0 - nx * nx - ny * ny, 0.0, 1.0))

        # The light in the cloud's own frame (right, up, toward the viewer). Clouds are always lit
        # somewhat from above, as painted in the references, whatever the true geometry.
        a = np.radians(cu)
        right = np.array([np.cos(a), 0.0, -np.sin(a)])
        lx, ly, lz = float(light @ right), max(float(light[1]), 0.5), 0.3
        norm = np.sqrt(lx * lx + ly * ly + lz * lz)
        facing = (nx * lx + ny * ly + nz * lz) / norm
        if c["kind"] == "cumulus":
            top = c["h"] * _envelope((u + 0.5 * c["w"]) / c["w"], c["peak"], c["tail"], c.get("lumps", 0.0))
            height = np.clip(v / np.maximum(top, 1e-3), 0.0, 1.0)  # 0 at the base, 1 at the local top
        else:
            height = np.full(sel.size, 0.8)
        by_height = 0.08 + 0.92 * smoothstep(0.08, 0.8, height)  # the lower part of a cloud is in shade
        turned = smoothstep(-0.5, 0.6, facing)
        bright = (by_height * (0.5 + 0.5 * turned) + 0.3 * (turned - 0.5)) * dim
        bright = bright + rim * up_edge * (1.0 - smoothstep(0.0, 3.0 * PIXEL_DEG, inside))
        color = shade + (lit - shade) * np.clip(bright, 0.0, 1.0)[:, None]
        # Haze: low clouds take on the colour of the sky behind them.
        haze = (0.35 * (1.0 - smoothstep(0.0, 2.5, el[sel])))[:, None]
        color = color + (col[sel] - color) * haze
        cover = alpha[:, None]
        col[sel] = col[sel] * (1.0 - cover) + color * cover

    def _clouds(self, s: State, az, el, col):
        """Paint the clouds over col (the sky with sun, moon and stars) in place."""
        side = "morning" if s.hour < 12.0 else "evening"
        lit, shade = (np.array([np.interp(s.sun_elevation, _CLOUD_EL, _CLOUD[side + name][:, i] ** (1 / 2.2))
                                for i in range(3)]) ** 2.2 for name in ("_lit", "_shade"))  # gamma-encoded, as the sky
        # At night the lit colour is the moon's; with the moon down only a trace of it is left.
        night = float(smoothstep(-5.0, -12.0, s.sun_elevation))
        moon_up = float(smoothstep(-1.0, 3.0, s.moon_elevation))
        lit = lit + (shade + (lit - shade) * (0.25 + 0.75 * moon_up) - lit) * night
        # The light goes from the sun to the moon as a blend while the sun is 5 to 7 degrees down,
        # so the lit side never jumps from one frame to the next.
        by_sun = float(smoothstep(-7.0, -5.0, s.sun_elevation))
        light = by_sun * s.sun_dir + (1.0 - by_sun) * s.moon_dir
        rim = 0.15 + 0.45 * float(smoothstep(12.0, 0.0, s.sun_elevation))
        dim = 1.0 - 0.7 * night
        for c in CLOUDS:
            self._cloud(c, s, az, el, light, lit, shade, rim, dim, col)

    # --- paint -----------------------------------------------------------------------------------

    def paint(self, s: State, frame: Frame) -> None:
        idx = np.flatnonzero(frame.sky)
        if idx.size == 0:
            return
        d = frame.dirs[idx]
        col = frame.color[idx]
        az, el = _az_el(d)
        above = smoothstep(-0.4, 0.2, el)[:, None]  # nothing celestial below the horizon

        # Stars: fixed pixels (the camera never moves), twinkling, fading into the horizon haze.
        if s.stars > 0.0:
            if self._stars is None:
                self._stars = self._star_field(len(frame.sky))
            bright, color, cycles, phase = (a[idx] for a in self._stars)
            twinkle = 0.7 + 0.3 * np.sin(2.0 * np.pi * (cycles * s.t + phase))
            col += color * (bright * twinkle * s.stars * 0.9 * smoothstep(1.0, 9.0, el))[:, None]

        # Sun: a glow that outlasts the sunset, and the disc.
        sun_angle = _angle(d, s.sun_dir)
        warm = smoothstep(2.0, 30.0, s.sun_elevation)
        low, high = np.array([1.0, 0.45, 0.15]), np.array([1.0, 0.95, 0.85])
        glow_color = low + (high - low) * warm
        glow = 0.9 * np.exp(-sun_angle / 2.2) + 0.35 * np.exp(-sun_angle / 9.0)
        glow = glow * smoothstep(-6.0, 0.0, s.sun_elevation)
        col += glow_color * glow[:, None] * above
        low, high = np.array([1.0, 0.38, 0.10]), np.array([1.0, 0.93, 0.75])
        disc_color = low + (high - low) * smoothstep(0.0, 10.0, s.sun_elevation)
        disc = smoothstep(SUN_RADIUS + 0.2, SUN_RADIUS - 0.2, sun_angle) * smoothstep(-2.0, -0.5, s.sun_elevation)
        col += (disc_color * 5.0 - col) * disc[:, None] * above

        # Moon: silver disc with faint markings and a halo; not drawn by day.
        moon_angle = _angle(d, s.moon_dir)
        moon_strength = smoothstep(-2.0, -9.0, s.sun_elevation)  # not drawn by day: see config.MOON_KEYS
        moon_strength = moon_strength * smoothstep(-1.2, 0.3, s.moon_elevation)
        if moon_strength > 0.0:
            m_az, m_el = _az_el(s.moon_dir)
            marks = value_noise((az - m_az) * 1.6 + 40.0, (el - m_el) * 1.6 + 40.0, 6)
            moon_color = np.array([0.80, 0.86, 1.00])[None, :] * (1.35 - 0.45 * marks)[:, None]
            halo = 0.16 * np.exp(-moon_angle / 2.0) * moon_strength
            col += np.array([0.50, 0.62, 0.90]) * halo[:, None] * above
            disc = smoothstep(MOON_RADIUS + 0.2, MOON_RADIUS - 0.2, moon_angle) * moon_strength
            col += (moon_color - col) * disc[:, None] * above

        # Clouds over all of it.
        self._clouds(s, az, el, col)
        frame.color[idx] = col
