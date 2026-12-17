"""Synthesise the sound of the loop, heard from inside the room: rain at night, birds in the morning, the far city by
day, and the cat's landings. It reads room/day.py and room/cat.py, so it belongs to what is on screen.

    uv run python -m tools.audio        # -> out/audio/day.wav (60 s, 44.1 kHz, stereo)

All noise is shaped on the whole loop in the frequency domain, so it is periodic, and every event wraps round the
end: the last sample runs into the first.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

from room import cat, day
from room.noise import smoothstep

OUT = Path(__file__).resolve().parent.parent / "out" / "audio" / "day.wav"
RATE = 44100
N = int(RATE * day.SECONDS)
TIME = np.arange(N) / RATE
FREQ = np.fft.rfftfreq(N, 1 / RATE)
TAU = 2 * np.pi
# Levels: rms for what is steady, peak for single sounds.
RAIN, LOW_RAIN, PATTER, CITY, AIR, BIRDS, PAWS = 0.027, 0.015, 0.009, 0.036, 0.0075, 0.16, 0.24


def noise(rng, low: float, high: float, tilt: float = 0.0) -> np.ndarray:
    """Periodic noise between two frequencies (Hz), rms 1. tilt in dB per octave."""
    gain = smoothstep(low * 0.6, low, FREQ) * smoothstep(high * 1.5, high, FREQ)
    gain = gain * (np.maximum(FREQ, 1.0) / 1000) ** (tilt / 6.02)
    out = np.fft.irfft(np.fft.rfft(rng.standard_normal(N)) * gain, N)
    return out / out.std()


def swell(rng, depth: float) -> np.ndarray:
    """A slow change of strength about 1, whole cycles per loop."""
    return 1 + depth * sum(np.sin(TAU * (k * TIME / day.SECONDS + rng.random())) for k in (2, 3, 5, 9, 14)) / 3


def put(out, sound, second, side) -> None:
    """Add a mono sound at a second; side 0 left .. 1 right."""
    at = (int(second * RATE) + np.arange(len(sound))) % N
    out[0, at] += sound * np.sqrt(1 - side)
    out[1, at] += sound * np.sqrt(side)


def room(dry, rng, seconds: float, wet: float, dark: float) -> np.ndarray:
    """A short reverberation, wrapped round the loop."""
    out = np.empty(dry.shape)
    s = np.arange(int(seconds * 3 * RATE)) / RATE
    for i in range(2):
        tail = np.zeros(N)
        tail[:len(s)] = rng.standard_normal(len(s)) * np.exp(-s / seconds * 2.3)
        spectrum = np.fft.rfft(tail) / np.sqrt((1 + (FREQ / dark) ** 2))
        back = np.fft.irfft(np.fft.rfft(dry[i]) * spectrum, N)
        out[i] = dry[i] + wet * back / np.sqrt((tail ** 2).sum())
    return out


def patter(rng, strength: np.ndarray) -> np.ndarray:
    """Drops on the glass and the sill while it rains."""
    out = np.zeros((2, N))
    for _ in range(2600):
        second = rng.uniform(0, day.SECONDS)
        if rng.random() > strength[int(second * RATE)]:
            continue
        sill = rng.random() < 0.04
        tail, hz = (rng.uniform(0.010, 0.024), rng.uniform(420, 800)) if sill else (rng.uniform(0.0015, 0.005), np.exp(rng.uniform(np.log(1200), np.log(3800))))
        s = np.arange(int(tail * 7 * RATE)) / RATE
        put(out, np.sin(TAU * hz * s) * np.exp(-s / tail) * np.minimum(s / 0.0006, 1) * min(rng.exponential(0.5) + 0.1, 1.3) * (1.4 if sill else 1), second, rng.uniform(0.35, 0.65))
    return out / out[:, strength > 0.5].std()


def birds(rng) -> np.ndarray:
    """Three birds outside, each with a phrase of its own that it varies; first one before sunrise, then all, then few."""
    out = np.zeros((2, N))
    voices = ((3100, 0.30, ((0.10, 1.25), (0.08, 0.85), (0.14, 1.10)), 0.02), (4300, 0.62, ((0.05, 0.90),) * 5, 0.0), (2500, 0.50, ((0.16, 1.18), (0.22, 0.80)), 0.035))
    for base, side, phrase, trill in voices:
        second = 34.6 + rng.uniform(0, 1.6) + (0 if base == 3100 else 2.2)
        while second < 57.5:
            here = second
            level = float(smoothstep(34, 38, second) * (1 - 0.55 * smoothstep(43, 49, second)) * smoothstep(58, 54, second)) * rng.uniform(0.45, 1.0)
            shift = rng.uniform(0.94, 1.07)
            for long, slide in phrase[:rng.integers(2, len(phrase) + 1)]:
                s = np.arange(int(long * RATE)) / RATE
                k = s / long
                hz = base * shift * (1 + (slide - 1) * k + trill * np.sin(TAU * 28 * s))
                tone = np.sin(TAU * np.cumsum(hz) / RATE) + 0.12 * np.sin(2 * TAU * np.cumsum(hz) / RATE)
                put(out, tone * np.sin(np.pi * k) ** 1.5 * level, here, side)
                here += long + rng.uniform(0.03, 0.08)
            second = here + rng.uniform(0.7, 2.6) * (1.0 + 1.6 * float(smoothstep(42, 48, second)))
    return out / np.abs(out).max()


def paws(rng) -> np.ndarray:
    """The cat comes down: a soft low thump on the floor, a softer one on the bed, a small wooden one on the sill."""
    out = np.zeros((2, N))
    leaps = [(key[0], key[2]) for key in cat.KEYS if not isinstance(key[4], str)]
    for second, (x, y, z) in leaps:
        hz, tail, loud = (95, 0.030, 1.0) if y < 0.1 else (70, 0.040, 0.45) if y < 0.6 else (170, 0.022, 0.55)
        s = np.arange(int(0.3 * RATE)) / RATE
        for late, share in ((0.0, 1.0), (0.055, 0.7)):           # fore paws, hind paws
            body = np.sin(TAU * hz * s) * np.exp(-s / tail) + 0.25 * np.convolve(rng.standard_normal(len(s)), np.ones(60) / 60, "same") * 6 * np.exp(-s / 0.012)
            put(out, body * np.minimum(s / 0.003, 1) * loud * share, second + late, 0.5)
    return out / np.abs(out).max()


def main() -> None:
    rng = np.random.default_rng(8)
    fine = np.arange(0, day.SECONDS, 0.05)

    def curve(f) -> np.ndarray:
        return np.interp(TIME, np.append(fine, day.SECONDS), [f(s) for s in fine] + [f(0.0)])
    rain = curve(day.rain)
    light = curve(lambda s: (lambda looks: looks["day"] + 0.75 * looks["dusk"] + 0.5 * looks["dawn"] + 0.45 * looks["blue"] + 0.15 * looks["night"])(day.looks(s)))
    bed = np.stack([noise(rng, 300, 5200, -5) for _ in range(2)]) * swell(rng, 0.18)
    low = np.stack([noise(rng, 70, 360, -3) for _ in range(2)]) * swell(rng, 0.22)
    city = np.stack([noise(rng, 45, 420, -5) for _ in range(2)]) * swell(rng, 0.35)
    air = np.stack([noise(rng, 250, 3000, -5) for _ in range(2)])
    sound = (RAIN * bed * rain ** 1.3 + LOW_RAIN * low * rain + PATTER * patter(rng, rain) + CITY * city * light + AIR * air
             + BIRDS * room(birds(rng), rng, 0.9, 0.5, 2500) + PAWS * room(paws(rng), rng, 0.25, 0.25, 900))
    sound = np.tanh(sound * 1.5) * 0.80                          # rounds off the few loudest drops
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((sound.T * 32767).astype("<i2").tobytes())
    print(OUT)
    for second in range(0, int(day.SECONDS), 4):                  # nobody hears it here: numbers instead
        part = sound[:, second * RATE:(second + 4) * RATE]
        print(f"  {second:2d} s  rms {20 * np.log10(part.std()):6.1f} dB  peak {20 * np.log10(np.abs(part).max()):6.1f} dB")
    print(f"  seam: step {np.abs(sound[:, 0] - sound[:, -1]).max():.4f}, largest step inside {np.abs(np.diff(sound)).max():.4f}")


if __name__ == "__main__":
    main()
