"""Synthesise one loop of sound: rain heard from inside, and the cars of room/traffic.py.

    uv run python -m tools.audio        # -> out/audio/rain.wav (30 s, 44.1 kHz, stereo)

All noise is shaped on the whole loop in the frequency domain, so it is periodic, and every event wraps round the
end: the last sample runs into the first.
"""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

from room import traffic
from room.noise import smoothstep

OUT = Path(__file__).resolve().parent.parent / "out" / "audio" / "rain.wav"
RATE = 44100
N = int(RATE * traffic.SECONDS)
TIME = np.arange(N) / RATE
FREQ = np.fft.rfftfreq(N, 1 / RATE)
TAU = 2 * np.pi
# Mix: rms of the steady parts, and of a car at its loudest.
BED, LOW, PATTER, DRIPS, TYRES, SPRAY, ENGINE = 0.050, 0.030, 0.030, 0.035, 0.200, 0.085, 0.170


def noise(rng, low: float, high: float, tilt: float = 0.0) -> np.ndarray:
    """Periodic noise between two frequencies (Hz), rms 1. tilt in dB per octave."""
    gain = smoothstep(low * 0.6, low, FREQ) * smoothstep(high * 1.5, high, FREQ)
    gain = gain * (np.maximum(FREQ, 1.0) / 1000) ** (tilt / 6.02)
    out = np.fft.irfft(np.fft.rfft(rng.standard_normal(N)) * gain, N)
    return out / out.std()


def swell(rng, depth: float) -> np.ndarray:
    """A slow change of strength about 1, whole cycles per loop."""
    return 1 + depth * sum(np.sin(TAU * (k * TIME / traffic.SECONDS + rng.random())) for k in (1, 2, 3, 5, 8)) / 3


def drops(rng, count: int, pitch: tuple[float, float], decay: tuple[float, float], bend: float = 0.0) -> np.ndarray:
    """Short struck sounds at random moments, stereo, rms 1: drops on the glass and the sill."""
    out = np.zeros((2, N))
    for _ in range(count):
        tail = rng.uniform(*decay)
        s = np.arange(int(tail * 7 * RATE)) / RATE
        hz = np.exp(rng.uniform(*np.log(pitch)))
        tone = np.sin(TAU * hz * (s + bend * tail * (1 - np.exp(-s / tail)))) * np.exp(-s / tail) * np.minimum(s / 0.0006, 1)
        at = (rng.integers(N) + np.arange(len(s))) % N
        loud, side = rng.exponential(0.5) + 0.1, rng.uniform(0.25, 0.65)
        out[0, at] += tone * loud * np.sqrt(1 - side)
        out[1, at] += tone * loud * np.sqrt(side)
    return out / out.std()


def cars(rng) -> np.ndarray:
    """Tyres on a wet road, spray and engine, louder as a car passes; heard through the closed window on the left."""
    out = np.zeros((2, N))
    tyres, spray = noise(rng, 180, 1400, -3), noise(rng, 1500, 6500, -4)
    for car in traffic.CARS:
        van = car.height > 1.0
        level, near, pace, place = (np.zeros(N) for _ in range(4))
        for lap in (-traffic.SECONDS, 0.0, traffic.SECONDS):
            s = TIME + lap
            z = car.place(s)
            here = (np.abs(z) < traffic.FAR) & (s >= car.times[0]) & (s <= car.times[-1])
            loud = smoothstep(traffic.FAR, traffic.FAR * 0.5, np.abs(z)) * 49 / (49 + (z - 1.0) ** 2) * here
            level, near = level + loud, near + loud ** 1.8
            pace, place = pace + here * car.pace(s) / 6, place + here * z
        hum = sum(np.sin(TAU * round(hz * traffic.SECONDS) * TIME / traffic.SECONDS + p) * a
                  for hz, p, a in ((31, 0, 0.5), (46.5, 1, 0.6), (62, 2, 1.0), (93, 0.5, 0.5), (124, 3, 0.35)))
        rumble = 0.6 * noise(rng, 45, 150, -3) + 0.5 * hum
        sound = (TYRES * tyres * level * pace ** 1.3 + SPRAY * spray * near * pace ** 1.6
                 + ENGINE * (1.0 if van else 0.45) * rumble * level * (0.55 + 0.45 * pace))
        side = 0.22 + 0.33 * smoothstep(-6, 22, place)          # 0 left .. 1 right
        out += np.stack([np.sqrt(1 - side), np.sqrt(side)]) * sound
    return out


def main() -> None:
    rng = np.random.default_rng(5)
    bed = np.stack([noise(rng, 350, 7000, -4.5) for _ in range(2)]) * swell(rng, 0.16)
    low = np.stack([noise(rng, 70, 380, -3) for _ in range(2)]) * swell(rng, 0.22)
    sound = (BED * bed + LOW * low + PATTER * drops(rng, 1500, (1300, 4200), (0.0015, 0.005))
             + DRIPS * drops(rng, 26, (420, 900), (0.012, 0.03), bend=-0.25) + cars(rng))
    peak = np.abs(sound).max()
    sound *= 0.80 / peak
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((sound.T * 32767).astype("<i2").tobytes())
    print(OUT)
    for second in range(0, int(traffic.SECONDS), 2):             # nobody hears it here: numbers instead
        part = sound[:, second * RATE:(second + 2) * RATE]
        left, right = 20 * np.log10(part.std(axis=1))
        print(f"  {second:2d} s  left {left:6.1f} dB  right {right:6.1f} dB")
    print(f"  seam: step {np.abs(sound[:, 0] - sound[:, -1]).max():.4f}, largest step inside "
          f"{np.abs(np.diff(sound)).max():.4f}")


if __name__ == "__main__":
    main()
