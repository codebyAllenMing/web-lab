"""Export the loop as a video for a feed: the scene above, its own code scrolling below, with sound.

    uv run python -m tools.export                 # -> out/export/beach.mp4 (1080x1350, 60 s, 30 fps)
    uv run python -m tools.export --frames 90     # the first 3 s only, to look at the layout
    uv run python -m tools.export --at 18:30 --still out/export/still.png   # one frame, no video

The picture is 4:5, the tallest a feed shows. The scene is enlarged 3 times (a whole number: every
pixel the same size) at the top. Under it the renderer's own source scrolls, as in the piece this
experiment studies: the listing is a tour of the functions that matter at each hour (the clock in
the morning, the dapple and the drink in the afternoon, the lantern at dusk, the stars at night), a
bar marks the line "being run", and the status lines give the scene's clock, the sun or the moon,
and the function on screen. The listing is laid end to end round the loop, so the last line runs
into the first.

Sound: the ambience and the music, synthesised here (tools/audio.py, tools/music.py) and mixed
with the music in front. Encoding is ffmpeg's (H.264 and AAC), which must be installed; frames are
piped to it, nothing is written but the result.
"""

from __future__ import annotations

import argparse
import importlib
import inspect
import re
import shutil
import subprocess
import sys
import tempfile
import textwrap
import time
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from beach import clock, config
from beach.render import frame
from tools import audio, music

WIDTH, HEIGHT = 1080, 1350
SCALE = 3
SCENE_X, SCENE_Y = (WIDTH - config.WIDTH * SCALE) // 2, 78
SCENE_W, SCENE_H = config.WIDTH * SCALE, config.HEIGHT * SCALE
PANEL_X, PANEL_Y, PANEL_W, PANEL_H = SCENE_X, 690, SCENE_W, 594
LINE = 22                    # pixels per line of code
MARK_ROW = 9                 # the marked line sits this many lines down the panel
LINES_PER_SECOND = 2.3       # how fast the listing may pass: sets how much of each function is shown

AMBIENCE, MUSIC, LOUDNESS = 0.40, 1.0, 0.70   # the mix (the user: the surf must not be loud) and its peak

BG, PANEL, BAR = (22, 24, 29), (16, 18, 22), (30, 33, 40)
INK, DIM, GOLD, MARK = (216, 219, 226), (120, 126, 138), (255, 210, 122), (44, 50, 44)
COLOURS = {"comment": (106, 115, 125), "string": (152, 195, 121), "keyword": (198, 120, 221),
           "number": (209, 154, 102), "name": (97, 175, 239), "text": INK}
KEYWORDS = ("def class return if elif else for in not and or is None True False import from as with while lambda "
            "continue break pass global try except raise yield").split()
FONTS = ("/System/Library/Fonts/Menlo.ttc", "/System/Library/Fonts/Monaco.ttf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf")

# The tour: from this scene hour on, this function is on screen (module, name in the module).
TOUR = [
    (7.0, "beach.clock", "state_at"),
    (8.2, "beach.objects.palm", "_Frond.shapes"),
    (9.6, "beach.objects.veranda", "Veranda.moving_shapes"),
    (11.0, "beach.lighting", "shade"),
    (12.5, "beach.objects.boats", "_sailboat"),
    (14.0, "beach.lighting", "dapple"),
    (15.3, "beach.objects.table", "Table._paint_liquid"),
    (16.5, "beach.objects.shore", "Shore.paint"),
    (17.4, "beach.objects.lantern", "Lantern.lights"),
    (17.8, "beach.objects.sky", "Sky._clouds"),
    (18.4, "beach.objects.shore", "Shore._sources"),
    (19.0, "beach.objects.boats", "_ferry"),
    (20.3, "beach.objects.sky", "Sky.paint"),
    (22.0, "beach.clock", "moon_position"),
    (23.0, "beach.render", "Renderer.frame"),
]


def _font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONTS:
        try:
            return ImageFont.truetype(path, size)
        except OSError:
            continue
    return ImageFont.load_default(size)


CODE, LABEL, CLOCK = _font(17), _font(19), _font(30)


def _colour_line(text: str, in_doc: bool) -> tuple[list[tuple[str, str]], bool]:
    """Split a line of Python into (text, kind) runs; in_doc: the line starts inside a docstring."""
    quotes = text.count('"""')
    if in_doc or quotes:
        return [(text, "string")], in_doc != (quotes % 2 == 1)
    runs, rest = [], text
    pattern = re.compile(r"(#.*$)|(\"[^\"]*\"|'[^']*')|\b(\d+\.?\d*(?:e-?\d+)?)\b|\b([A-Za-z_]\w*)\b")
    at, after_def = 0, False
    for m in pattern.finditer(rest):
        if m.start() > at:
            runs.append((rest[at:m.start()], "text"))
        word = m.group(0)
        kind = ("comment" if m.group(1) else "string" if m.group(2) else "number" if m.group(3)
                else "keyword" if word in KEYWORDS else "name" if after_def else "text")
        after_def = word in ("def", "class")
        runs.append((word, kind))
        at = m.end()
    runs.append((rest[at:], "text"))
    return runs, False


class Listing:
    """The tour's code laid end to end, each line drawn once, and where the loop is in it at any time."""

    def __init__(self):
        starts = [clock.t_at_hour(hour) for hour, _, _ in TOUR]
        starts = [t if t >= starts[0] else t + 1.0 for t in starts] + [starts[0] + 1.0]
        self.starts = np.array(starts) - starts[0]          # loop time from the tour's first hour
        self.offset = starts[0]
        self.lines: list[tuple[str, bool]] = []             # (text, is a heading)
        self.first, self.count, self.titles = [], [], []
        for i, (_, module, name) in enumerate(TOUR):
            obj = importlib.import_module(module)
            for part in name.split("."):
                obj = getattr(obj, part)
            source = textwrap.dedent(inspect.getsource(obj)).rstrip().splitlines()
            seconds = (self.starts[i + 1] - self.starts[i]) * config.LOOP_SECONDS
            room = max(int(round(seconds * LINES_PER_SECOND)), 4)
            path = module.replace(".", "/") + ".py"
            body = source[: max(room - 2, 2)]
            # Pad a short function so that the next heading arrives with the next hour.
            block = [(f"# {path}", True)] + [(line, False) for line in body]
            block += [("", False)] * max(room - len(block), 1)
            self.first.append(len(self.lines))
            self.count.append(len(block))
            self.titles.append((path, name.split(".")[-1]))
            self.lines += block
        self.total = len(self.lines)
        self.strips = self._draw()

    def _draw(self) -> np.ndarray:
        """Every line as a strip of pixels: (lines, LINE, PANEL_W, 3)."""
        strips = np.zeros((self.total, LINE, PANEL_W, 3), dtype=np.uint8)
        in_doc = False
        for i, (text, heading) in enumerate(self.lines):
            image = Image.new("RGB", (PANEL_W, LINE), PANEL)
            draw = ImageDraw.Draw(image)
            x = 14.0
            runs, in_doc = ([(text, "comment")], False) if heading else _colour_line(text, in_doc)
            for run, kind in runs:
                draw.text((x, 1), run, font=CODE, fill=GOLD if heading else COLOURS[kind])
                x += CODE.getlength(run)
            strips[i] = np.asarray(image)
        return strips

    def at(self, t: float) -> tuple[float, int]:
        """Loop position -> (line of the listing being run, as a real number; index of the tour's stop)."""
        u = (t - self.offset) % 1.0
        i = int(np.searchsorted(self.starts, u, side="right") - 1)
        share = (u - self.starts[i]) / (self.starts[i + 1] - self.starts[i])
        return self.first[i] + share * self.count[i], i

    def panel(self, t: float) -> np.ndarray:
        """The code panel at loop position t: (PANEL_H, PANEL_W, 3)."""
        line, _ = self.at(t)
        top = line - MARK_ROW                       # the listing line at the panel's top edge, a real number
        first = int(np.floor(top))
        rows = PANEL_H // LINE + 2
        idx = (first + np.arange(rows)) % self.total            # round the loop: the end runs into the start
        block = self.strips[idx].copy()
        marked = int(np.floor(line)) - first
        if 0 <= marked < rows:
            ground = (block[marked] == PANEL).all(axis=-1)
            block[marked][ground] = MARK
        block = block.reshape(rows * LINE, PANEL_W, 3)
        shift = int(round((top - first) * LINE))
        return block[shift:shift + PANEL_H]


def _period(hour: float) -> str:
    for until, name in ((5.0, "night"), (7.0, "dawn"), (11.0, "morning"), (13.0, "noon"), (17.0, "afternoon"),
                        (19.0, "sunset"), (20.5, "dusk")):
        if hour < until:
            return name
    return "night"


class Composer:
    """Puts one frame of the video together."""

    def __init__(self):
        self.listing = Listing()
        base = Image.new("RGB", (WIDTH, HEIGHT), BG)
        draw = ImageDraw.Draw(base)
        draw.rectangle((0, 0, WIDTH, 54), fill=BAR)
        draw.rectangle((0, HEIGHT - 50, WIDTH, HEIGHT), fill=BAR)
        draw.rectangle((PANEL_X, PANEL_Y, PANEL_X + PANEL_W, PANEL_Y + PANEL_H), fill=PANEL)
        draw.ellipse((SCENE_X, 19, SCENE_X + 16, 35), fill=(96, 200, 120))
        draw.text((WIDTH - SCENE_X, 27), f"running · {config.FPS} fps", font=LABEL, fill=DIM, anchor="rm")
        self.base = np.asarray(base).copy()

    def compose(self, t: float) -> np.ndarray:
        s = clock.state_at(t)
        canvas = self.base.copy()
        scene = frame(t)
        canvas[SCENE_Y:SCENE_Y + SCENE_H, SCENE_X:SCENE_X + SCENE_W] = np.repeat(np.repeat(scene, SCALE, 0), SCALE, 1)
        canvas[PANEL_Y:PANEL_Y + PANEL_H, PANEL_X:PANEL_X + PANEL_W] = self.listing.panel(t)
        _, stop = self.listing.at(t)
        path, name = self.listing.titles[stop]
        image = Image.fromarray(canvas)
        draw = ImageDraw.Draw(image)
        draw.text((SCENE_X + 28, 27), path, font=LABEL, fill=INK, anchor="lm")
        hud_y = SCENE_Y + SCENE_H + 34
        draw.text((SCENE_X, hud_y), clock.format_clock(s.hour), font=CLOCK, fill=GOLD, anchor="lm")
        light = (f"sun {s.sun_elevation:.0f}°" if s.sun_elevation > -4.0 else
                 f"moon {s.moon_elevation:.0f}°" if s.moon_elevation > 0.0 else "stars")
        gust = float(s.wind(0.0, 3.0, 4.0)[0])
        draw.text((SCENE_X + 112, hud_y), f"· {_period(s.hour)} · {light} · wind {gust:.2f}", font=LABEL, fill=DIM,
                  anchor="lm")
        status = f"{clock.format_clock(s.hour)} · {name}()"
        draw.text((SCENE_X, HEIGHT - 25), status, font=LABEL, fill=INK, anchor="lm")
        draw.text((WIDTH - SCENE_X, HEIGHT - 25), "python · numpy", font=LABEL, fill=DIM, anchor="rm")
        return np.asarray(image)


def mix(seconds: float) -> np.ndarray:
    """The sound of the first `seconds` of the loop: music in front, ambience behind. (n, 2) float."""
    sound = AMBIENCE * audio.synthesise() + MUSIC * music.synthesise()
    sound = sound * (LOUDNESS / np.abs(sound).max())
    return sound[: int(round(seconds * audio.RATE))]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default=str(config.OUT_DIR / "export" / "beach.mp4"), help="the video file")
    ap.add_argument("--frames", type=int, default=config.LOOP_FRAMES, help="how many frames, from the loop's start")
    ap.add_argument("--at", help="with --still: scene clock HH:MM of the frame")
    ap.add_argument("--still", help="write one composed frame to this PNG instead of a video")
    args = ap.parse_args()
    composer = Composer()
    if args.still:
        t = clock.t_at_hour(clock.parse_clock(args.at)) if args.at else 0.0
        Path(args.still).parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(composer.compose(t)).save(args.still)
        print(args.still)
        return
    if shutil.which("ffmpeg") is None:
        sys.exit("ffmpeg is not installed (brew install ffmpeg)")
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    start = time.perf_counter()
    with tempfile.TemporaryDirectory() as folder:
        sound_file = str(Path(folder) / "mix.wav")
        with wave.open(sound_file, "wb") as f:
            f.setnchannels(2)
            f.setsampwidth(2)
            f.setframerate(audio.RATE)
            f.writeframes((mix(args.frames / config.FPS) * 32767.0).astype("<i2").tobytes())
        command = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
                   "-s", f"{WIDTH}x{HEIGHT}", "-r", str(config.FPS), "-i", "-", "-i", sound_file,
                   "-vf", "scale=out_color_matrix=bt709", "-c:v", "libx264", "-preset", "slow", "-crf", "17",
                   "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                   "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-shortest", str(out)]
        encoder = subprocess.Popen(command, stdin=subprocess.PIPE)
        for i in range(args.frames):
            encoder.stdin.write(composer.compose(i / config.LOOP_FRAMES).tobytes())
            if i % 150 == 149:
                print(f"  {i + 1}/{args.frames}", flush=True)
        encoder.stdin.close()
        if encoder.wait() != 0:
            sys.exit("ffmpeg failed")
    print(f"{out}: {args.frames / config.FPS:.1f} s, {out.stat().st_size / 1e6:.1f} MB, "
          f"{time.perf_counter() - start:.0f} s to make")


if __name__ == "__main__":
    main()
