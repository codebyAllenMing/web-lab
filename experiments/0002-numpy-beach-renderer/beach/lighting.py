"""Per-frame light. Geometry comes from the G-buffer; only this runs every frame.

    colour = albedo * (sun or moon with shadows + sky light from above + sand bounce from below
                       + point lights)

Shadows: one ray per pixel per light, tested against every shape that casts a shadow. Before a shape
is asked, the rays that cannot reach it are dropped: for the sun and moon by the rectangle of its
bounding box in light space, for point lights by the cone, seen from the light, around its
bounding sphere.
"""

from __future__ import annotations

import numpy as np

from beach import config
from beach.gbuffer import GBuffer
from beach.noise import fbm, smoothstep
from beach.types import KIND_CODE, PointLight, State

BIAS = 2e-3  # shadow rays start this far off the surface
_LUMA = np.array([0.2126, 0.7152, 0.0722])


def sky_gradient(dirs: np.ndarray, s: State) -> np.ndarray:
    """Plain sky colour along each direction: zenith above, horizon below, warmer toward the sun.

    No sun disc, stars or clouds (those are objects/sky.py). Also what water and glass reflect.
    """
    y = dirs[:, 1]
    flat = dirs[:, [0, 2]] / np.maximum(np.linalg.norm(dirs[:, [0, 2]], axis=1, keepdims=True), 1e-6)
    sun_flat = s.sun_dir[[0, 2]] / max(np.linalg.norm(s.sun_dir[[0, 2]]), 1e-6)
    toward_sun = (0.5 + 0.5 * flat @ sun_flat) ** 2
    horizon = s.sky_horizon_far + (s.sky_horizon - s.sky_horizon_far) * toward_sun[:, None]
    # By day the sky deepens steadily upward. Around an evening sunset the reference keeps a band of
    # orange along the horizon and turns violet between about 2 and 11 degrees up.
    w = 1.0 - np.exp(-np.clip(y, 0.0, 1.0) * 5.0)
    golden = float(smoothstep(15.0, 3.0, s.sun_elevation) * smoothstep(-9.0, -3.0, s.sun_elevation))
    if golden > 0.0 and s.hour >= 12.0:
        el = np.degrees(np.arcsin(np.clip(y, -1.0, 1.0)))
        w = w + (smoothstep(1.5, 11.0, el) - w) * golden
    color = horizon + (s.sky_zenith - horizon) * w[:, None]
    below = np.clip(-y * 6.0, 0.0, 1.0)  # under the horizon: fade down, in case nothing covers it
    return color * (1.0 - 0.5 * below[:, None])


def dapple(P: np.ndarray, light_dir: np.ndarray, s: State) -> np.ndarray:
    """Share of a directional light (0..1) that gets through the unseen palm canopy to each point.

    A pattern of leaf and gap lies on a virtual plane config.DAPPLE_HEIGHT above the deck; each point
    looks along the light to that plane (points above it, such as the tops of the posts, the beam and
    the lantern, look down along it: the same pattern, on purpose, so nothing near the veranda is
    left out). So the shade falls properly on deck, table and posts,
    creeps with the sun and stirs with the wind. Soft-edged, unlike the cast shadows.
    """
    el = np.degrees(np.arcsin(np.clip(light_dir[1], -1.0, 1.0)))
    strength = float(smoothstep(*config.DAPPLE_SUN, el))
    if strength <= 0.0 or len(P) == 0:
        return np.ones(len(P))
    reach = 1.0 - smoothstep(*config.DAPPLE_REACH, P[:, 2])
    k = (config.DAPPLE_HEIGHT - P[:, 1]) / light_dir[1]
    qx, qz = P[:, 0] + k * light_dir[0], P[:, 2] + k * light_dir[2]
    gust, wind_dir = s.wind(0.0, 3.0, 4.0)
    sway = 0.07 * (float(gust) - 0.6)  # metres: the whole canopy leans with the gusts
    qx, qz = qx + sway * wind_dir[0], qz + sway * wind_dir[2]
    gap = smoothstep(_dapple_cut() - 0.012, _dapple_cut() + 0.012, _dapple_field(qx, qz))
    return 1.0 - config.DAPPLE_DEPTH * strength * reach * (1.0 - gap)


def _dapple_field(qx, qz) -> np.ndarray:
    """Two layers of fronds crossing each other: long gaps, each layer stretched its own way."""
    size = config.DAPPLE_SIZE
    a = fbm((0.8 * qx + 0.6 * qz) / size, (0.6 * qx - 0.8 * qz) / (2.5 * size), 3, 3)
    b = fbm((0.6 * qx - 0.8 * qz) / size + 9.0, (0.8 * qx + 0.6 * qz) / (2.5 * size), 3, 5)
    return 0.5 * (a + b)


_cut = None


def _dapple_cut() -> float:
    """The field value above which light gets through, so that config.DAPPLE_SHADE of the plane is leaf."""
    global _cut
    if _cut is None:
        x, z = np.meshgrid(np.linspace(-6.0, 6.0, 240), np.linspace(-2.0, 10.0, 240))
        _cut = float(np.quantile(_dapple_field(x.ravel(), z.ravel()), config.DAPPLE_SHADE))
    return _cut


def directional_lights(s: State) -> list[tuple[np.ndarray, np.ndarray]]:
    """The sun by day, the moon at night: (direction, colour) of whichever is shining."""
    out = []
    if s.sun_color.max() > 1e-4 and s.sun_dir[1] > -0.02:
        out.append((s.sun_dir, s.sun_color))
    if s.moon_color.max() > 1e-4 and s.moon_dir[1] > -0.02:
        out.append((s.moon_dir, s.moon_color))
    return out


def ambient(N: np.ndarray, s: State) -> np.ndarray:
    """Sky light from above and sand bounce from below, so shade is never black."""
    up = 0.5 + 0.5 * N[:, 1:2]
    return s.ambient_sky * up + s.ambient_ground * (1.0 - up)


def _box_corners(bounds) -> np.ndarray:
    lo, hi = bounds
    return np.array([[x, y, z] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])


def occluded_directional(origins: np.ndarray, light_dir: np.ndarray, casters: list) -> np.ndarray:
    """For each origin: is something between it and a light infinitely far along light_dir?"""
    n = len(origins)
    occluded = np.zeros(n, dtype=bool)
    if n == 0:
        return occluded
    helper = np.array([0.0, 1.0, 0.0]) if abs(light_dir[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    a = np.cross(helper, light_dir)
    a /= np.linalg.norm(a)
    b = np.cross(light_dir, a)
    ua, ub, ul = origins @ a, origins @ b, origins @ light_dir  # light-space coordinates
    alive = np.arange(n)
    for shape in casters:
        if alive.size == 0:
            break
        bounds = shape.bounds()
        if bounds is None:
            cand = alive
        else:
            c = _box_corners(bounds)
            ca, cb = c @ a, c @ b
            xa, xb = ua[alive], ub[alive]
            keep = ((xa >= ca.min()) & (xa <= ca.max()) & (xb >= cb.min()) & (xb <= cb.max())
                    & (ul[alive] < (c @ light_dir).max()))
            cand = alive[keep]
            if cand.size == 0:
                continue
        hit = shape.intersect(origins[cand], np.broadcast_to(light_dir, (cand.size, 3)))
        blocked = np.isfinite(hit.t)
        if blocked.any():
            occluded[cand[blocked]] = True
            alive = alive[~occluded[alive]]
    return occluded


def occluded_point(origins: np.ndarray, dirs: np.ndarray, dist: np.ndarray, casters: list) -> np.ndarray:
    """For each origin: is something between it and a light `dist` away along `dirs`?

    Culling: seen from the light, a shape lies inside a cone around the direction to the centre of
    its bounding sphere; only surface points inside that cone and beyond the sphere's near side can
    be in its shadow. One dot product per ray per shape.
    """
    n = len(origins)
    occluded = np.zeros(n, dtype=bool)
    if n == 0:
        return occluded
    alive = np.arange(n)
    light_pos = origins[0] + dirs[0] * dist[0]
    for shape in casters:
        if alive.size == 0:
            break
        bounds = shape.bounds()
        cand = alive
        if bounds is not None:
            to_centre = (bounds[0] + bounds[1]) / 2 - light_pos
            radius = np.linalg.norm(bounds[1] - bounds[0]) / 2
            away = np.linalg.norm(to_centre)
            if away > radius:  # otherwise the light is inside the bounds: every ray is a candidate
                cos_limit = np.sqrt(1.0 - (radius / away) ** 2)
                inside = (-dirs[alive]) @ (to_centre / away) >= cos_limit
                cand = alive[inside & (dist[alive] > away - radius)]
                if cand.size == 0:
                    continue
        hit = shape.intersect(origins[cand], dirs[cand])
        blocked = hit.t < dist[cand] - BIAS
        if blocked.any():
            occluded[cand[blocked]] = True
            alive = alive[~occluded[alive]]
    return occluded


def _two_sided(ndl: np.ndarray, translucency: np.ndarray) -> np.ndarray:
    """Light on the front, plus the share of light on the back that a thin surface lets through."""
    return np.clip(ndl, 0.0, None) + np.clip(-ndl, 0.0, None) * translucency


def shade(gb: GBuffer, s: State, casters: list, lights: list[PointLight]) -> np.ndarray:
    """Linear RGB (n, 3) for the opaque layer; sky pixels get the plain sky gradient."""
    cam, layer = gb.camera, gb.opaque
    color = np.empty((cam.n, 3))
    sky = ~np.isfinite(layer.depth)
    color[sky] = sky_gradient(cam.dirs[sky], s)
    idx = np.flatnonzero(~sky)
    if idx.size == 0:
        return color
    P, N = gb.positions(layer, idx), layer.normal[idx]
    albedo, kind, through = layer.albedo[idx], layer.kind[idx], layer.translucency[idx]

    light = ambient(N, s)
    for light_dir, light_color in directional_lights(s):
        ndl = N @ light_dir
        amount = _two_sided(np.sign(ndl) * np.abs(ndl) ** config.GRAZING_POWER, through)
        need = np.flatnonzero(amount > 1e-4)
        origins = P[need] + N[need] * (np.sign(ndl[need]) * BIAS)[:, None]
        seen = np.where(occluded_directional(origins, light_dir, casters), 1.0 - layer.shadowed[idx][need], 1.0)
        got = seen > 0.0
        lit = need[got]
        light[lit] += light_color * (amount[lit] * seen[got] * dapple(P[lit], light_dir, s))[:, None]

    lamp = np.zeros_like(light)
    for pl in lights:
        to_light = np.asarray(pl.pos, dtype=float) - P
        dist = np.linalg.norm(to_light, axis=1)
        dirs = to_light / np.maximum(dist, 1e-6)[:, None]
        ndl = np.einsum("ij,ij->i", N, dirs)
        amount = _two_sided(ndl, through) / (1.0 + (dist / pl.radius) ** 2)
        need = np.flatnonzero(amount * layer.lamplit[idx] * max(pl.color) > 0.003)  # no rays for unlit sea
        if pl.shadows and need.size:
            origins = P[need] + N[need] * (np.sign(ndl[need]) * BIAS)[:, None]
            need = need[~occluded_point(origins, dirs[need], dist[need], casters)]
        lamp[need] += np.asarray(pl.color) * amount[need, None]

    # Night grade: what the sky and the moon light loses most of its own colour and turns blue, as in
    # night.png, where leaves, wood and sand out of the lantern's reach are all dark blue-green. What
    # lamps light keeps its colour, so the lantern's circle stays warm.
    out = albedo * light
    share = config.NIGHT_SHARE * s.stars
    if share > 0.0:
        out = out * (1.0 - share) + (out @ _LUMA)[:, None] * np.asarray(config.NIGHT_TINT) * share
    if lights:
        lamp *= layer.lamplit[idx][:, None]
        if s.stars > 0.0:
            # Where a lamp is bright the eye is set for it and the blue of the night around falls away:
            # without this the cold fill under the warm light turned the veranda pink-mauve at night.
            near = np.clip((lamp @ _LUMA) / config.LAMP_ADAPT, 0.0, 1.0)
            out *= (1.0 - config.LAMP_DROWNS * s.stars * near)[:, None]
    out = out + albedo * lamp
    emissive = kind == KIND_CODE["emissive"]
    out[emissive] = albedo[emissive] * layer.emission[idx][emissive, None]
    water = kind == KIND_CODE["water"]
    if water.any():
        out[water] = _water(out[water], N[water], cam.dirs[idx][water], s)
    color[idx] = out
    return color


def _water(lit: np.ndarray, N: np.ndarray, view: np.ndarray, s: State) -> np.ndarray:
    """Placeholder water: lit albedo, plus the plain sky and a sun / moon glint by Fresnel.

    Unused since phase 4: the sea is a white diffuse plane coloured by objects/shore.py, where phase 6
    adds the reflections. Kept for any other water a later object may want.
    """
    cos = np.clip(-np.einsum("ij,ij->i", N, view), 0.0, 1.0)
    fresnel = (0.02 + 0.98 * (1.0 - cos) ** 5)[:, None]
    reflected = view + 2.0 * cos[:, None] * N
    mirror = sky_gradient(reflected, s)
    glint = 0.0
    for light_dir, light_color in directional_lights(s):
        glint = glint + light_color * (4.0 * np.clip(reflected @ light_dir, 0.0, 1.0) ** 400)[:, None]
    return lit * (1.0 - fresnel) + mirror * fresnel + glint


def composite_glass(color: np.ndarray, gb: GBuffer, s: State, lights: list[PointLight]) -> None:
    """Lay the glass layer over the lit image, in place: tint, a little sky, a highlight.

    Glass casts no shadow and is not shadowed; it gets more opaque and more mirror-like edge-on.
    """
    cam, glass = gb.camera, gb.glass
    idx = np.flatnonzero(glass.depth < gb.opaque.depth)
    if idx.size == 0:
        return
    N, view, tint = glass.normal[idx], cam.dirs[idx], glass.albedo[idx]
    cos = np.clip(-np.einsum("ij,ij->i", N, view), 0.0, 1.0)
    edge = (1.0 - cos) ** 3
    alpha = (glass.alpha[idx] + (1.0 - glass.alpha[idx]) * edge)[:, None]
    light = ambient(N, s)
    highlight = np.zeros((idx.size, 3))
    sources = directional_lights(s)
    P = gb.positions(glass, idx)
    for pl in lights:
        to_light = np.asarray(pl.pos, dtype=float) - P
        dist = np.linalg.norm(to_light, axis=1, keepdims=True)
        light += np.asarray(pl.color) * 0.5 / (1.0 + (dist / pl.radius) ** 2)
    for light_dir, light_color in sources:
        light += light_color * (0.3 + 0.7 * np.clip(N @ light_dir, 0.0, None))[:, None]
        half = light_dir - view
        half /= np.linalg.norm(half, axis=1, keepdims=True)
        highlight += light_color * (1.5 * np.clip(np.einsum("ij,ij->i", N, half), 0.0, 1.0) ** 80)[:, None]
    mirror = sky_gradient(view + 2.0 * cos[:, None] * N, s) * (0.3 * edge)[:, None]
    behind = color[idx] * (1.0 - alpha) * (0.4 + 0.6 * tint / np.maximum(tint.max(axis=1, keepdims=True), 1e-6))
    color[idx] = behind + tint * light * alpha + mirror + highlight
