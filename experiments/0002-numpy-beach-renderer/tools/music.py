"""Synthesise the scene's music: a ukulele strumming under a marimba, one loop long, every sample computed.

    uv run python -m tools.music                    # -> out/audio/music.wav (60 s, 44.1 kHz, stereo)
    uv run python -m tools.music --lead steelpan    # the tune on a steel pan instead (or: ukulele)

An original tune in C, light and bouncy: 120 beats a minute with swung quavers, so 30 bars of four
beats are exactly the 60 s of the loop and the last bar runs into the first. The island strum with
a muted "chuck" on beats two and four, a shaker and a tap on the body keep it moving; the tune is
short hopping figures. It follows the scene's day: strum alone at first light, the tune through the
morning, the tune in thirds through the afternoon, a higher bridge at sunset, quiet picked chords
at night.

The string is modal synthesis, the closed form of a plucked string (what a Karplus-Strong delay
line computes sample by sample): a sum of harmonics, each with its own weight, set by where the
string is plucked, and its own decay, the high ones dying first. Unlike a delay line of a whole
number of samples it is exactly in tune, and it is one NumPy expression per note. NumPy and the
standard library only.
"""

from __future__ import annotations

import argparse
import time
import wave

import numpy as np

from beach import config

RATE = 44100
SECONDS = config.LOOP_FRAMES / config.FPS
N = int(round(RATE * SECONDS))
TAU = 2.0 * np.pi

BPM = 120
BEAT = 60.0 / BPM
SWING = 0.62          # where the off-beat falls in a beat (0.5 = straight): the bounce
BARS = int(round(SECONDS / (4 * BEAT)))   # 30
PEAK = 0.80

# The four strings of a ukulele, as MIDI notes (G C E A: the G is the high one of a re-entrant
# tuning), and the frets of each chord.
STRINGS = (67, 60, 64, 69)
CHORDS = {
    "C": (0, 0, 0, 3), "Am": (2, 0, 0, 0), "F": (2, 0, 1, 0), "G7": (0, 2, 1, 2), "D7": (2, 2, 2, 3),
}
# One chord a bar, or two (half a bar each).
SONG = [
    "C", "C",                                              # first light: the strum alone
    "C", "C", "Am", "Am", "F", "F", "G7", "G7",            # morning: the tune
    "C", "C", "Am", "Am", "F", "G7", "C", "C",             # afternoon: the tune again, in thirds
    "F", "F", "C", "C", "D7", "D7", "G7", "G7",            # sunset: the bridge, higher
    "C", "Am", "F G7", "C",                                # night: picked, quietly
]
TUNE_A, TUNE_B, BRIDGE, NIGHT = 2, 10, 18, 26             # bars where the sections begin
# The tune: per bar, (quaver 0..7, length in quavers, note). Notes as MIDI: C4 = 60.
G4, A4, B4, C5, D5, E5, F5, Fs5, G5, A5 = 67, 69, 71, 72, 74, 76, 77, 78, 79, 81
_HOP_C = [(0, 1, E5), (1, 1, G5), (3, 1, G5), (4, 1, E5), (5, 1, G5), (6, 2, A5)]
_LAND_C = [(0, 2, G5), (2, 1, E5), (3, 3, C5)]
_HOP_AM = [(0, 1, C5), (1, 1, E5), (3, 1, E5), (4, 1, C5), (5, 1, E5), (6, 2, G5)]
_LAND_AM = [(0, 2, E5), (2, 1, C5), (3, 3, A4)]
_HOP_F = [(0, 1, A4), (1, 1, C5), (3, 1, C5), (4, 1, A4), (5, 1, C5), (6, 2, F5)]
TUNE = {
    2: _HOP_C, 3: _LAND_C, 4: _HOP_AM, 5: _LAND_AM, 6: _HOP_F,
    7: [(0, 2, E5), (2, 1, D5), (3, 3, C5)],
    8: [(0, 1, D5), (1, 1, D5), (3, 1, E5), (4, 2, D5), (6, 2, B4)],
    9: [(0, 3, G4), (4, 1, G4), (5, 1, A4), (6, 1, B4), (7, 1, D5)],
    10: _HOP_C, 11: _LAND_C, 12: _HOP_AM, 13: _LAND_AM, 14: _HOP_F,
    15: [(0, 1, D5), (1, 1, F5), (3, 1, E5), (4, 2, D5), (6, 2, B4)],
    16: [(0, 1, E5), (1, 1, D5), (2, 6, C5)],
    18: [(0, 2, A5), (2, 1, A5), (3, 1, G5), (4, 2, F5), (6, 2, A5)],
    19: [(0, 3, G5), (3, 1, F5), (4, 4, F5)],
    20: [(0, 2, G5), (2, 1, G5), (3, 1, E5), (4, 2, C5), (6, 2, E5)],
    21: [(0, 3, G5), (4, 4, E5)],
    22: [(0, 2, Fs5), (2, 1, Fs5), (3, 1, E5), (4, 2, D5), (6, 2, Fs5)],
    23: [(0, 3, A5), (4, 4, Fs5)],
    24: [(0, 2, G5), (2, 1, F5), (3, 1, D5), (4, 2, B4), (6, 2, D5)],
    25: [(0, 6, G5)],
    26: [(0, 4, E5), (4, 4, C5)],
    27: [(0, 4, C5), (4, 4, A4)],
    28: [(0, 4, A4), (4, 4, B4)],
    29: [(0, 6, C5)],
}
# The island strum with a chuck: per bar, (quaver, down?, loudness, muted?). "D  D-chuck U  U D-chuck U".
STRUM = [(0, True, 1.0, False), (2, True, 0.85, True), (3, False, 0.55, False),
         (5, False, 0.6, False), (6, True, 0.85, True), (7, False, 0.55, False)]
PICK = (1, 2, 3, 2, 0, 2, 3, 2)   # strings picked on the eight quavers of a night bar


def _when(bar: int, quaver: int) -> float:
    """Seconds into the loop of a quaver of a bar, the off-beats swung."""
    return (bar * 4 + quaver // 2 + (SWING if quaver % 2 else 0.0)) * BEAT


def _hz(note: float) -> float:
    return 440.0 * 2.0 ** ((note - 69) / 12.0)


def _pluck(note: float, seconds: float, loud: float, rng: np.random.Generator, sing: bool = False,
           slide: float = 0.0, muted: bool = False) -> np.ndarray:
    """One plucked nylon string: `seconds` long, ending in a short fade (the next pluck damps it).

    sing: a tune's note: it rings a little longer (no vibrato: a regular waver on a clean tone sounded
    like a synthesiser, and a ukulele's note is gone too soon to waver). slide: semitones below
    the note at which it starts, gliding up to it in a twentieth of a second (a finger sliding up).
    muted: the palm is on the strings: a click with a trace of the note, the "chuck" of a strum.
    """
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    f0 = _hz(note)
    k = np.arange(1, int(min(24, 0.45 * RATE / f0)) + 1)
    where = 0.21 + 0.04 * rng.random()                      # plucked about a fifth of the way along
    weight = np.sin(k * np.pi * where) / k ** (1.55 - 0.35 * loud)   # a harder pluck is brighter
    # The small body of a ukulele: it speaks most around 500 Hz and 1.1 kHz.
    f = k * f0 * np.sqrt(1.0 + 0.00012 * k * k)             # stiff strings are a little sharp up high
    weight = weight * (1.0 + 0.9 * np.exp(-((f - 520.0) / 260.0) ** 2) + 0.5 * np.exp(-((f - 1150.0) / 350.0) ** 2))
    decay = ((1.45 if sing else 1.7) + 0.4 * rng.random()) * (1.0 + (k / 5.0) ** 2)   # high harmonics die first
    if muted:
        decay = decay * 14.0
    phase = rng.random(k.size) * 0.4
    # Pitch over the note, in semitones from it: the slide up, then a slow waver once the note is held.
    bend = -slide * np.exp(-t / 0.022)
    turns = np.cumsum(2.0 ** (bend / 12.0)) / RATE          # the time the string has "sung", for its phase
    sound = (weight[:, None] * np.exp(-decay[:, None] * t[None, :])
             * np.sin(TAU * f[:, None] * turns[None, :] + phase[:, None])).sum(axis=0)
    thump = rng.standard_normal(n) * np.exp(-t / 0.004) * (0.6 if muted else 0.22)   # the finger on the string
    sound = (sound + thump) * np.minimum(t / 0.0015, 1.0)
    fade = min(int(0.03 * RATE), n)
    sound[-fade:] *= np.linspace(1.0, 0.0, fade)
    return sound * loud


def _marimba(note: float, seconds: float, loud: float, rng: np.random.Generator) -> np.ndarray:
    """One note of a marimba: a rosewood bar struck by a soft mallet, over its resonator.

    A bar does not ring in harmonics as a string does: its partials are tuned to 1 : 4 : about 10, and
    the upper two are gone in a few hundredths of a second, leaving the fundamental. That, and the
    knock of the mallet, is what makes it sound like wood.
    """
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    f0 = _hz(note) * 2.0 ** (rng.normal(0.0, 0.02) / 12.0)     # no two bars are tuned alike
    sound = np.zeros(n)
    for ratio, weight, decay in ((1.0, 1.0, 2.6 + f0 / 260.0), (3.98, 0.30 * loud, 16.0), (9.9, 0.10 * loud, 45.0)):
        if ratio * f0 < 0.45 * RATE:
            sound += weight * np.exp(-decay * t) * np.sin(TAU * ratio * f0 * t + rng.random())
    sound *= np.sin(np.minimum(t / 0.004, 1.0) * np.pi / 2.0) ** 2      # the mallet is on the bar for 4 ms
    knock = rng.standard_normal(n) * np.exp(-t / 0.0025)
    knock = np.convolve(knock, np.ones(12) / 12.0, mode="same")         # a soft mallet: no hiss in the knock
    sound = 1.25 * sound + 0.9 * knock
    fade = min(int(0.05 * RATE), n)
    sound[-fade:] *= np.linspace(1.0, 0.0, fade)
    return sound * loud


def _steelpan(note: float, seconds: float, loud: float, rng: np.random.Generator) -> np.ndarray:
    """One note of a steel pan: the fundamental swells in after the stroke, the octave and the twelfth
    shimmer against it (each a shade out of tune, as the hammered notes of a real pan are)."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    f0 = _hz(note)
    sound = np.zeros(n)
    for ratio, weight, decay, swell in ((1.0, 1.0, 3.0, 0.018), (2.003, 0.55, 4.5, 0.006), (2.996, 0.28, 7.0, 0.004),
                                        (4.01, 0.12 * loud, 11.0, 0.003)):
        sound += weight * (1.0 - np.exp(-t / swell)) * np.exp(-decay * t) * np.sin(TAU * ratio * f0 * t + rng.random())
    sound += 0.25 * rng.standard_normal(n) * np.exp(-t / 0.0015)
    fade = min(int(0.05 * RATE), n)
    sound[-fade:] *= np.linspace(1.0, 0.0, fade)
    return sound * loud * 0.8


LEAD = "marimba"   # what plays the tune: "marimba", "steelpan" or "ukulele" (set by --lead)


def _lead(note: float, seconds: float, loud: float, rng: np.random.Generator, held: bool) -> np.ndarray:
    """A note of the tune on the chosen instrument. Struck bars and pans are not damped: they ring out."""
    if LEAD == "marimba":
        return _marimba(note, max(seconds, 0.75), loud, rng)
    if LEAD == "steelpan":
        return _steelpan(note, max(seconds, 0.75), loud, rng)
    return _pluck(note, seconds, loud, rng, sing=held)


def _add(track: np.ndarray, start: float, sound: np.ndarray, left: float, right: float) -> None:
    """Add a note into the loop at `start` seconds; what runs past the end comes round to the beginning."""
    idx = (int(round(start * RATE)) + np.arange(sound.size)) % N
    np.add.at(track[:, 0], idx, sound * left)
    np.add.at(track[:, 1], idx, sound * right)


def _chord(bar: int, quaver: int) -> str:
    halves = SONG[bar].split()
    return halves[min(quaver // 4, len(halves) - 1)]


def _events() -> list[tuple[float, int, float, float, float, bool]]:
    """Every pluck of the accompaniment: (time in s, string, note, loudness, pan, muted)."""
    out = []
    for bar in range(BARS):
        if bar >= NIGHT:   # night: one string after another
            for quaver, string in enumerate(PICK):
                frets = CHORDS[_chord(bar, quaver)]
                out.append((_when(bar, quaver), string, STRINGS[string] + frets[string], 0.40, 0.5, False))
            continue
        level = 0.55 if bar < TUNE_A else 0.62 if bar < TUNE_B else 0.72 if bar < BRIDGE else 0.66
        for quaver, down, loud, muted in STRUM:
            frets = CHORDS[_chord(bar, quaver)]
            order = (0, 1, 2, 3) if down else (3, 2, 1)   # an up-strum catches the top three strings
            for i, string in enumerate(order):
                out.append((_when(bar, quaver) + i * (0.011 if down else 0.009), string,
                            STRINGS[string] + frets[string], level * loud * (1.0 - 0.07 * i),
                            0.36 + 0.09 * string, muted))
    return out


def _third_below(note: int, chord: str) -> int:
    """The harmony voice: a third under the tune, on a note of the chord if one is there, else of the scale."""
    tones = {(STRINGS[i] + fret) % 12 for i, fret in enumerate(CHORDS[chord])}
    scale = {0, 2, 4, 5, 7, 9, 11} | tones
    for low in (note - 3, note - 4):
        if low % 12 in tones:
            return low
    return note - 3 if (note - 3) % 12 in scale else note - 4


def _percussion(track: np.ndarray, rng: np.random.Generator) -> None:
    """A shaker on every quaver, leaning on the off-beats, and a soft tap on the body on beats one and three."""
    n = int(0.09 * RATE)
    t = np.arange(n) / RATE
    spectrum = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1.0 / RATE)
    grains = np.fft.irfft(spectrum * (f > 4500.0) * (f < 11000.0), n)
    shake = grains / np.abs(grains).max() * np.minimum(t / 0.006, 1.0) * np.exp(-t / 0.022)
    # A knuckle on the soundboard: a click of noise ringing briefly at two of the body's own pitches. (A
    # sine falling in pitch was tried first: that is how a drum machine makes a kick, and it sounded like one.)
    knock = np.fft.irfft(spectrum * (np.exp(-((f - 190.0) / 70.0) ** 2) + 0.6 * np.exp(-((f - 410.0) / 110.0) ** 2)), n)
    tap = knock / np.abs(knock).max() * np.minimum(t / 0.002, 1.0) * np.exp(-t / 0.018)
    for bar in range(BARS):
        if bar >= NIGHT:
            continue
        level = 0.6 if bar < TUNE_A else 1.0
        for quaver in range(8):
            loud = (0.085 if quaver % 2 else 0.05) * level * (0.85 + 0.3 * rng.random())
            _add(track, _when(bar, quaver), shake * loud, 0.35, 0.65)
        for quaver in (0, 4):
            _add(track, _when(bar, quaver), tap * 0.13 * level, 0.5, 0.5)


def _room(track: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """A little air: the loop convolved, round the loop, with a quarter of a second of decaying noise."""
    n = int(0.28 * RATE)
    tail = np.zeros(N)
    tail[:n] = rng.standard_normal(n) * np.exp(-np.arange(n) / (0.07 * RATE))
    tail[: int(0.004 * RATE)] = 0.0
    tail /= np.sqrt((tail ** 2).sum())
    wet = np.fft.irfft(np.fft.rfft(track, axis=0) * np.fft.rfft(tail)[:, None], N, axis=0)
    return track + 0.22 * wet


def synthesise() -> np.ndarray:
    """The whole loop: (N, 2) float in -1..1."""
    rng = np.random.default_rng(20261215)
    track = np.zeros((N, 2))
    # Each string rings until it is plucked again (at most 2.6 s): find the next pluck on the same string.
    events = sorted(_events())
    for string in range(4):
        mine = [e for e in events if e[1] == string]
        for i, (at, _, note, loud, pan, muted) in enumerate(mine):
            nxt = mine[(i + 1) % len(mine)][0] + (SECONDS if i + 1 == len(mine) else 0.0)
            length = float(np.clip(nxt - at + 0.03, 0.06, 0.2 if muted else 2.6))
            _add(track, at, _pluck(note, length, loud, rng, muted=muted), 1.0 - pan, pan)
    for bar, notes in TUNE.items():   # the tune: short and bright, in the middle
        level = 0.95 if bar < TUNE_B else 1.0 if bar < NIGHT else 0.6
        for quaver, length, note in notes:
            at = _when(bar, quaver)
            seconds = min(_when(bar, quaver + length) - at if quaver + length < 8 else
                          _when(bar, 7) - at + BEAT * (1.0 - SWING) + (quaver + length - 8) * 0.5 * BEAT, 2.0)
            held = length >= 3
            seconds = seconds * (1.0 if held else 0.85) + (0.3 if held else 0.04)   # short notes are clipped: the hop
            _add(track, at, _lead(note, seconds, level, rng, held), 0.5, 0.5)
            if TUNE_B <= bar < NIGHT:   # from the afternoon on, a voice a third below, to one side
                low = _third_below(note, _chord(bar, quaver))
                _add(track, at + 0.007, _lead(low, seconds, 0.55 * level, rng, held), 0.3, 0.7)
    _percussion(track, rng)
    track = _room(track, rng)
    return track * (PEAK / np.abs(track).max())


def main() -> None:
    global LEAD
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(config.AUDIO_DIR / "music.wav"), help="output file")
    ap.add_argument("--lead", choices=("marimba", "steelpan", "ukulele"), default=LEAD,
                    help="the instrument that plays the tune (default: %(default)s)")
    args = ap.parse_args()
    LEAD = args.lead
    start = time.perf_counter()
    sound = synthesise()
    config.AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    with wave.open(args.out, "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((sound * 32767.0).astype("<i2").tobytes())
    seam = float(np.abs(sound[0] - sound[-1]).max())
    print(f"{args.out}: lead {LEAD}, {BARS} bars at {BPM} bpm = {SECONDS:.0f} s, "
          f"{time.perf_counter() - start:.1f} s to make; "
          f"step across the seam {seam:.4f}")


if __name__ == "__main__":
    main()
