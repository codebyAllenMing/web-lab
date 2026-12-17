"""Fit a track of one's own to the loop: private/music.mp3 -> out/audio/music.wav (60 s, 44.1 kHz, stereo).

    uv run python -m tools.music        # needs ffmpeg

The track is not part of the repository. The numbers below belong to the one chosen by the user: 72 beats a minute, so
18 bars are exactly the 60 s of the loop and nothing is stretched. Two stretches of it are used. The first runs into the
track's own ending, which dies away in the rainy night; the second enters at sunrise without drums, and the drums come
back as the cat leaps onto the sill. The second ends where the first begins in the track itself: the loop has no seam.
"""

from __future__ import annotations

import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

from room import day
from room.noise import smoothstep
from tools.audio import N, OUT, RATE

TRACK = Path(__file__).resolve().parent.parent / "private" / "music.mp3"
FILE = OUT.with_name("music.wav")
BAR, FIRST_BAR = 4 * 60 / 72, 3.31      # seconds; where the track's bar 0 begins
# (bar of the loop, bar of the track, how many, seconds of fading in, seconds of fading out)
PIECES = ((0, 30, 11, 0.0, 5.0), (11, 23, 7, 1.6, 0.0))
LOUD = -12.5                            # dB
# (second, dB on top of that, how much is heard straight; the rest is muffled)
SHAPE = ((0, 0, 1), (14, 0, 1), (21, -2, .45), (33, -3, .25), (36.7, -5, .35), (42, -3, 1), (49, -2, 1), (50, 0.5, 1), (57, 0.5, 1), (60, 0, 1))


def main() -> None:
    if not TRACK.exists():
        sys.exit(f"{TRACK} is missing: put a track of your own there")
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(TRACK), "-ar", str(RATE), "-ac", "2", "-f", "f32le", "-"], check=True, capture_output=True).stdout
    track, sound = np.frombuffer(raw, np.float32).reshape(-1, 2).T.astype(float), np.zeros((2, N))
    for here, there, bars, rise, fall in PIECES:
        early = rise                                             # a fade begins before its bar, so the bar itself is heard
        first, count = round((FIRST_BAR + there * BAR - early) * RATE), round((bars * BAR + early) * RATE)
        piece = track[:, first:first + count].copy()
        if rise:
            piece[:, :int(rise * RATE)] *= np.sin(np.linspace(0, np.pi / 2, int(rise * RATE))) ** 2
        if fall:
            piece[:, -int(fall * RATE):] *= np.cos(np.linspace(0, np.pi / 2, int(fall * RATE))) ** 2
        start = round((here * BAR - early) * RATE)
        sound[:, start:start + count] += piece[:, :N - start]
    freq = np.fft.rfftfreq(N, 1 / RATE)
    muffled = np.fft.irfft(np.fft.rfft(sound) / np.sqrt(1 + (freq / 420) ** 4), N)
    time = np.arange(N) / RATE
    keys = np.array(SHAPE, float)

    def curve(column) -> np.ndarray:
        i = np.clip(np.searchsorted(keys[:, 0], time, "right") - 1, 0, len(keys) - 2)
        share = smoothstep(0.0, 1.0, (time - keys[i, 0]) / (keys[i + 1, 0] - keys[i, 0]))
        return keys[i, column] + (keys[i + 1, column] - keys[i, column]) * share
    clear = curve(2)
    sound = (sound * clear + muffled * (1 - clear)) * 10 ** ((LOUD + curve(1)) / 20)
    with wave.open(str(FILE), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((np.clip(sound, -1, 1).T * 32767).astype("<i2").tobytes())
    print(FILE)
    for second in range(0, int(day.SECONDS), 5):                  # nobody hears it here: numbers instead
        part = sound[:, second * RATE:(second + 5) * RATE]
        print(f"  {second:2d} s  rms {20 * np.log10(part.std()):6.1f} dB  peak {20 * np.log10(np.abs(part).max()):6.1f} dB")
    print(f"  seam: step {np.abs(sound[:, 0] - sound[:, -1]).max():.4f}, largest step inside {np.abs(np.diff(sound)).max():.4f}")


if __name__ == "__main__":
    main()
