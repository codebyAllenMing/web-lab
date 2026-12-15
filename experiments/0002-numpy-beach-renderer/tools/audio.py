"""Synthesise the scene's ambience: one loop of sound, in step with the picture.

    uv run python -m tools.audio            # -> out/audio/ambience.wav (60 s, 44.1 kHz, stereo)

Every sound is driven by the same clock as the frames, so it belongs to what is on screen:
- the surf: one wave every 5 s, breaking and washing up the sand when the picture's wave does
  (the timing comes from the shore's own tables);
- the wind and the rustle of the palm: the strength of `clock.wind`, the breeze that moves the fronds;
- crickets, coming in as the stars do and gone by dawn;
- the ship's horn, once, as it comes in to anchor.

NumPy and the standard library only. All filtering is done on the whole loop in the frequency
domain, which makes every noise periodic: the last sample runs into the first without a click.
"""

from __future__ import annotations

import argparse
import time
import wave

import numpy as np

from beach import clock, config
from beach.noise import smoothstep
from beach.objects import shore

RATE = 44100
SECONDS = config.LOOP_FRAMES / config.FPS
N = int(round(RATE * SECONDS))
TAU = 2.0 * np.pi

# Mix: the level of each part before the whole is normalised.
SURF_CRASH, SURF_HISS, SEA_BED, WIND, RUSTLE, CRICKETS, HORN = 0.55, 0.40, 0.09, 0.12, 0.07, 0.035, 0.05
HORN_HOUR = 18.2   # the ship is slowing down to anchor (objects/boats.py: at anchor by 18:30)
PEAK = 0.89        # of full scale


def _noise(rng: np.random.Generator, low: float, high: float, tilt: float = 0.0) -> np.ndarray:
    """Periodic noise in a band of frequencies (Hz), with soft edges. tilt: dB per octave (negative = darker)."""
    spectrum = np.fft.rfft(rng.standard_normal(N))
    f = np.fft.rfftfreq(N, 1.0 / RATE)
    gain = smoothstep(low * 0.7, low, f) * (1.0 - smoothstep(high, high * 1.4, f))
    gain = gain * (np.maximum(f, 1.0) / 1000.0) ** (tilt / 6.02)
    out = np.fft.irfft(spectrum * gain, N)
    return out / np.sqrt(np.mean(out * out))


def _smooth(x: np.ndarray, seconds: float) -> np.ndarray:
    """Periodic low-pass of an envelope: no steps, no clicks."""
    f = np.fft.rfftfreq(N, 1.0 / RATE)
    return np.fft.irfft(np.fft.rfft(x) * np.exp(-0.5 * (f * seconds * 2.0) ** 2), N)


def _surf(u: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Envelopes (crash, hiss) of the surf over the loop, from the shore's wave tables.

    A wave's front comes in from the sea (front > 0, metres from the still waterline), breaks as it
    reaches the shore, runs up the sand (front < 0) and slides back. Two waves are alive at a time.
    """
    tau_table, front = np.asarray(shore._TAU, dtype=float), np.asarray(shore._FRONT, dtype=float)
    fine = np.linspace(tau_table[0], tau_table[-1], 2001)
    f = np.interp(fine, tau_table, front)
    breaks = float(fine[np.argmax(f < 0.4)])     # the front reaches the waterline: the wave breaks
    top = float(fine[np.argmin(f)])              # furthest up the sand
    gone = float(fine[-1])
    crash, hiss = np.zeros(N), np.zeros(N)
    for other in (0.0, 1.0):
        tau = (shore.WAVES * u + other) % 2.0
        crash += np.interp(tau, [breaks - 0.22, breaks, breaks + 0.25, top], [0.0, 1.0, 0.3, 0.0]) ** 1.6
        hiss += np.interp(tau, [breaks - 0.02, breaks + 0.2, top, gone], [0.0, 1.0, 0.45, 0.0]) ** 1.3
    return _smooth(crash, 0.08), _smooth(hiss, 0.10)


def _night(u: np.ndarray) -> np.ndarray:
    """0 by day .. 1 when the stars are out, per sample."""
    grid = np.linspace(0.0, 1.0, config.LOOP_FRAMES + 1)
    stars = np.array([clock.state_at(t).stars for t in grid[:-1]] + [clock.state_at(0.0).stars])
    return np.interp(u, grid, stars)


def _crickets(rng: np.random.Generator, t: np.ndarray, u: np.ndarray) -> np.ndarray:
    """A few crickets, left and right: trains of short pulses, each at its own pitch and pace."""
    out = np.zeros((N, 2))
    for i in range(6):
        pitch = int(rng.integers(3900, 5300))            # whole Hz: a whole number of cycles in the loop
        pulses = int(rng.integers(26, 36))               # per second
        chirps = int(rng.integers(70, 115))              # per loop
        gate = ((chirps * u + rng.random()) % 1.0) < rng.uniform(0.35, 0.55)
        sound = np.sin(TAU * pitch * t) * np.maximum(np.sin(TAU * pulses * t), 0.0) ** 2 * gate
        pan = rng.uniform(0.1, 0.9)
        level = rng.uniform(0.5, 1.0)
        out[:, 0] += sound * level * (1.0 - pan)
        out[:, 1] += sound * level * pan
    return out


def _horn(t: np.ndarray) -> np.ndarray:
    """One long distant blast: two low notes a third apart, soft at both ends."""
    start = clock.t_at_hour(HORN_HOUR) * SECONDS
    age = (t - start) % SECONDS
    envelope = smoothstep(0.0, 0.35, age) * (1.0 - smoothstep(1.7, 2.6, age))
    sound = np.zeros(N)
    for note, level in ((147, 1.0), (185, 0.8)):
        for harmonic, weight in ((1, 1.0), (2, 0.45), (3, 0.2), (4, 0.08)):
            sound += level * weight * np.sin(TAU * note * harmonic * t)
    return sound * envelope


def synthesise() -> np.ndarray:
    """The whole loop: (N, 2) float in -1..1."""
    rng = np.random.default_rng(20261215)
    t = np.arange(N) / RATE
    u = t / SECONDS
    crash, hiss = _surf(u)
    gust = _smooth(clock.wind(0.0, 3.0, 4.0, u)[0], 0.6)
    gust = np.clip(gust / 0.6, 0.0, None)   # 1 at the mean breeze
    night = _night(u)
    out = np.zeros((N, 2))
    for ch in (0, 1):   # separate noise left and right: the sea is wide
        side = 1.0 + (0.12 if ch == 0 else -0.12) * np.sin(TAU * 3 * u)   # the surf wanders a little
        out[:, ch] += SURF_CRASH * crash * side * _noise(rng, 70.0, 1400.0, tilt=-4.0)
        out[:, ch] += SURF_HISS * hiss * side * _noise(rng, 1500.0, 9000.0, tilt=-2.0)
        out[:, ch] += SEA_BED * (0.8 + 0.2 * np.sin(TAU * 5 * u + ch)) * _noise(rng, 50.0, 500.0, tilt=-5.0)
        out[:, ch] += WIND * gust ** 1.5 * _noise(rng, 140.0, 900.0, tilt=-3.0)
        flutter = 0.7 + 0.3 * _smooth(np.abs(_noise(rng, 2.0, 9.0)), 0.05)
        palm = 0.5 if ch == 0 else 1.0   # the palm stands on the right
        out[:, ch] += RUSTLE * palm * gust ** 3 * flutter * _noise(rng, 2500.0, 7500.0)
    out += CRICKETS * night[:, None] * _crickets(rng, t, u)
    horn = HORN * _horn(t)
    out[:, 0] += horn          # the ship comes in on the left
    out[:, 1] += 0.55 * horn
    return out * (PEAK / np.abs(out).max())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(config.AUDIO_DIR / "ambience.wav"), help="output file")
    args = ap.parse_args()
    start = time.perf_counter()
    sound = synthesise()
    config.AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    with wave.open(args.out, "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((sound * 32767.0).astype("<i2").tobytes())
    seam = float(np.abs(sound[0] - sound[-1]).max())
    step = float(np.abs(np.diff(sound, axis=0)).max())
    print(f"{args.out}: {SECONDS:.0f} s, {N} samples, {time.perf_counter() - start:.1f} s to make; "
          f"step across the seam {seam:.4f} (largest step anywhere {step:.4f})")


if __name__ == "__main__":
    main()
