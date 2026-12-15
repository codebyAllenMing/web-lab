"""The one clock. Loop position t (0..1) -> scene hour -> sun, moon, sky colours, wind, events.

Everything that changes with time comes from here, so every object is in step, and everything is
periodic in t, so the loop closes: hour(t) is continuous modulo 24 with a continuous rate at the
seam, and wind uses only whole numbers of cycles per loop.
"""

from __future__ import annotations

import numpy as np

from beach import config
from beach.noise import smoothstep
from beach.types import State

TAU = 2.0 * np.pi

# --- hour(t) -------------------------------------------------------------------------------------

_KT = np.array([k[0] for k in config.HOUR_KEYS])
_KH = np.array([k[1] for k in config.HOUR_KEYS])


def _periodic_monotone_tangents(ts: np.ndarray, hs: np.ndarray) -> np.ndarray:
    """Fritsch-Butland tangents for a monotone cubic, with the last knot wrapping onto the first."""
    widths = np.diff(ts)
    slopes = np.diff(hs) / widths
    prev_w, prev_s = np.roll(widths, 1), np.roll(slopes, 1)  # the interval before each knot (periodic)
    w1, w2 = 2 * widths + prev_w, widths + 2 * prev_w
    m = (w1 + w2) / (w1 / prev_s + w2 / slopes)  # weighted harmonic mean: never overshoots
    return np.append(m, m[0])


_KM = _periodic_monotone_tangents(_KT, _KH)


def hour_unwrapped(t) -> np.ndarray:
    """Scene hour without the modulo: increasing, starts at HOUR_KEYS[0], +24 for every loop."""
    t = np.asarray(t, dtype=float)
    laps = np.floor(t)
    u = t - laps
    i = np.clip(np.searchsorted(_KT, u, side="right") - 1, 0, len(_KT) - 2)
    w = _KT[i + 1] - _KT[i]
    x = (u - _KT[i]) / w
    h00, h10 = 2 * x ** 3 - 3 * x ** 2 + 1, x ** 3 - 2 * x ** 2 + x
    h01, h11 = -2 * x ** 3 + 3 * x ** 2, x ** 3 - x ** 2
    return h00 * _KH[i] + h10 * w * _KM[i] + h01 * _KH[i + 1] + h11 * w * _KM[i + 1] + 24.0 * laps


def hour_at(t) -> np.ndarray:
    """Scene clock 0..24 at loop position t."""
    return hour_unwrapped(t) % 24.0


_INV_T = np.linspace(0.0, 1.0, 20001)
_INV_H = hour_unwrapped(_INV_T)


def t_at_hour(hour: float) -> float:
    """Loop position at which the scene clock shows `hour` (0..24). Inverse of hour_at."""
    h = float(hour) % 24.0
    if h < _INV_H[0]:
        h += 24.0
    return float(np.interp(h, _INV_H, _INV_T)) % 1.0


def parse_clock(text: str) -> float:
    """'15:30' or '15.5' -> 15.5"""
    if ":" in text:
        hh, mm = text.split(":")
        return int(hh) + int(mm) / 60.0
    return float(text)


def format_clock(hour: float) -> str:
    minutes = int(round(float(hour) * 60)) % (24 * 60)
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


# --- Sun and moon --------------------------------------------------------------------------------

def _celestial(hour_angle_deg: float, declination_deg: float) -> tuple[np.ndarray, float]:
    """Direction (world axes: +x north, +y up, +z west) and elevation in degrees."""
    lat, dec, ha = np.radians(config.LATITUDE_DEG), np.radians(declination_deg), np.radians(hour_angle_deg)
    north = np.cos(lat) * np.sin(dec) - np.sin(lat) * np.cos(dec) * np.cos(ha)
    up = np.sin(lat) * np.sin(dec) + np.cos(lat) * np.cos(dec) * np.cos(ha)
    west = np.cos(dec) * np.sin(ha)  # positive hour angle = after noon = toward the west
    return np.array([north, up, west]), float(np.degrees(np.arcsin(np.clip(up, -1, 1))))


def sun_position(hour: float) -> tuple[np.ndarray, float]:
    return _celestial((hour - config.SOLAR_NOON) * 15.0, config.SUN_DECLINATION_DEG)


_MOON_KEYS = np.array(config.MOON_KEYS)


def moon_position(hour: float) -> tuple[np.ndarray, float]:
    """Direction and elevation of the moon, placed by hand (config.MOON_KEYS), not by astronomy."""
    h = (float(hour) - _MOON_KEYS[0, 0]) % 24.0 + _MOON_KEYS[0, 0]
    az = np.radians(np.interp(h, _MOON_KEYS[:, 0], _MOON_KEYS[:, 1]))
    el = np.radians(np.interp(h, _MOON_KEYS[:, 0], _MOON_KEYS[:, 2]))
    return np.array([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)]), float(np.degrees(el))


# --- Sky colours ---------------------------------------------------------------------------------
# Keyed on the sun's elevation in degrees; linear RGB. Read off the three reference images.
# The camera faces west: in the evening the sun is in front (warm horizon, violet sky above), in the
# morning it is behind (a pale, cool western sky). The two tables differ only below 20 degrees, and
# the sun is far above that at noon, where the choice switches, so the switch never shows.
# The numbers are the references' colours taken back through the tone map (see NOTES, phase 1).
_SKY_EL = np.array([-12.0, -5.0, 3.0, 20.0])  # night, dusk, golden hour, day
_SKY_EVENING = {
    "zenith": np.array(
        [(0.001, 0.008, 0.030), (0.022, 0.026, 0.150), (0.195, 0.216, 0.565), (0.020, 0.300, 1.100)]),
    "horizon": np.array(
        [(0.006, 0.034, 0.125), (0.560, 0.110, 0.085), (1.350, 0.305, 0.089), (0.305, 0.584, 1.170)]),
    "horizon_far": np.array(
        [(0.006, 0.034, 0.125), (0.160, 0.065, 0.160), (0.875, 0.195, 0.127), (0.305, 0.584, 1.170)]),
}
_SKY_MORNING = {
    "zenith": np.array(
        [(0.001, 0.008, 0.030), (0.020, 0.035, 0.150), (0.060, 0.220, 0.700), (0.020, 0.300, 1.100)]),
    "horizon": np.array(
        [(0.006, 0.034, 0.125), (0.250, 0.150, 0.200), (0.800, 0.620, 0.600), (0.305, 0.584, 1.170)]),
    "horizon_far": np.array(
        [(0.006, 0.034, 0.125), (0.080, 0.080, 0.200), (0.450, 0.560, 0.850), (0.305, 0.584, 1.170)]),
}
_SUN_LOW = np.array([1.00, 0.42, 0.14])          # evening: the deep orange of sunset.png
_SUN_LOW_MORNING = np.array([1.00, 0.78, 0.58])  # morning: a soft warm white; orange made wood glow neon
_SUN_HIGH = np.array([1.00, 0.95, 0.86])
_MOON = np.array([0.50, 0.62, 0.90])
_LUMA = np.array([0.2126, 0.7152, 0.0722])


def _sky(name: str, el: float, morning: bool) -> np.ndarray:
    # Interpolate gamma-encoded: in linear space the last steps into night are tiny numbers but big
    # steps on screen (one frame changed 9,000 pixels by more than 10/255).
    table = (_SKY_MORNING if morning else _SKY_EVENING)[name] ** (1.0 / 2.2)
    return np.array([np.interp(el, _SKY_EL, table[:, c]) for c in range(3)]) ** 2.2


# --- Wind ----------------------------------------------------------------------------------------

_WIND = np.asarray(config.WIND_DIR, dtype=float) / np.linalg.norm(config.WIND_DIR)
# (whole cycles per loop, amplitude, radians per metre along the wind, phase)
_GUSTS = ((7, 0.22, 0.35, 0.0), (19, 0.14, 0.90, 1.7), (43, 0.08, 2.10, 4.1))


def wind(x, y, z, t):
    """The sea breeze at a point: -> (strength, direction).

    strength: array shaped like x, about 0.15..1.05 (0.6 on average); gusts travel downwind, so
    things further along the wind move a little later. direction: constant unit vector (3,).
    Periodic in t with period 1: every gust makes a whole number of cycles per loop.
    """
    x, y, z = np.asarray(x, dtype=float), np.asarray(y, dtype=float), np.asarray(z, dtype=float)
    along = x * _WIND[0] + z * _WIND[2]
    across = z * _WIND[0] - x * _WIND[2]
    strength = np.full(np.broadcast(x, y, z).shape, 0.6)
    for cycles, amp, q, phase in _GUSTS:
        strength = strength + amp * np.sin(TAU * cycles * t - q * along + 0.3 * q * across + phase)
    return strength * (1.0 + 0.03 * np.clip(y, 0.0, 10.0)), _WIND


# --- Events --------------------------------------------------------------------------------------

def _progress(hour: float, window: tuple[float, float]):
    a, b = window
    if hour < a:
        hour += 24.0  # a window may run past midnight: its end is then given as more than 24
    return (hour - a) / (b - a) if a <= hour <= b else None


def events_at(hour: float) -> dict:
    """sailboat, ferry: progress 0..1 while crossing, None otherwise. lantern: brightness 0..1."""
    if hour >= 12.0:
        lantern = float(smoothstep(*config.LANTERN_ON, hour))
    else:
        lantern = float(1.0 - smoothstep(*config.LANTERN_OFF, hour))
    return {
        "sailboat": _progress(hour, config.SAILBOAT_HOURS),
        "ferry": _progress(hour, config.FERRY_HOURS),
        "lantern": lantern,
    }


# --- State ---------------------------------------------------------------------------------------

def state_at(t: float) -> State:
    t = float(t) % 1.0
    hour = float(hour_at(t))
    sun_dir, sun_el = sun_position(hour)
    moon_dir, moon_el = moon_position(hour)

    warm = smoothstep(2.0, 30.0, sun_el)
    # Morning and evening differ only while the sun is low: equal at noon (warm = 1) and at night (no sun).
    # The sun comes up slowly in the morning: the veranda faces it, and with the evening's quick ramp its
    # upright faces went from dark to full sun in half a second of the compressed dawn.
    low, rise = (_SUN_LOW_MORNING, (-1.0, 12.0)) if hour < 12.0 else (_SUN_LOW, (-1.0, 4.0))
    sun_color = (low + (_SUN_HIGH - low) * warm) * 1.15 * smoothstep(*rise, sun_el)
    night = smoothstep(-2.0, -9.0, sun_el)
    moon_color = _MOON * 0.32 * night * smoothstep(-1.0, 3.0, moon_el)

    morning = hour < 12.0
    zenith, horizon = _sky("zenith", sun_el, morning), _sky("horizon", sun_el, morning)
    horizon_far = _sky("horizon_far", sun_el, morning)
    mix = 0.6 * zenith + 0.2 * (horizon + horizon_far)
    ambient_sky = 0.75 * (0.4 * mix + 0.6 * (mix @ _LUMA)) + 0.25 * moon_color + np.array([0.006, 0.008, 0.014])
    sand = np.asarray(config.SAND_COLOR)
    # The bounce from sunlit sand and deck is what lights faces turned away from the sun and the underside
    # of the roof. With 0.35 here and a bluer ambient_sky, shaded wood needed an albedo half again as red as
    # sunlit wood to match afternoon.png; with these numbers one albedo fits lit floor, shaded faces and roof.
    ambient_ground = sand * (0.7 * sun_color * max(np.sin(np.radians(sun_el)), 0.0) + 0.5 * ambient_sky)

    return State(
        t=t, hour=hour,
        sun_dir=sun_dir, sun_color=sun_color, sun_elevation=sun_el,
        moon_dir=moon_dir, moon_color=moon_color, moon_elevation=moon_el,
        sky_zenith=zenith, sky_horizon=horizon, sky_horizon_far=horizon_far,
        ambient_sky=ambient_sky, ambient_ground=ambient_ground,
        stars=float(smoothstep(-4.0, -10.0, sun_el)),
        events=events_at(hour), _wind=wind,
    )
