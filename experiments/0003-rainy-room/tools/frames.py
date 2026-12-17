"""Render the loop into out/frames/ (270x480 PNGs), with a manifest for the viewer.

    uv run python -m tools.frames                      # the whole loop: 1800 frames
    uv run python -m tools.frames --from 42 --to 53    # a stretch, in seconds; the other frames stay
    uv run python -m tools.frames --step 3             # every 3rd frame
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

from PIL import Image

from room import day
from room.camera import HEIGHT, WIDTH, Camera
from room.light import Renderer
from room.post import shrink, tone_map

FOLDER = Path(__file__).resolve().parent.parent / "out" / "frames"
SAMPLES = 3


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="start", type=float, default=0.0, help="second of the loop (default 0)")
    ap.add_argument("--to", dest="end", type=float, default=day.SECONDS, help="second, exclusive (default 60)")
    ap.add_argument("--step", type=int, default=1, help="render every Nth frame (default 1)")
    args = ap.parse_args()

    FOLDER.mkdir(parents=True, exist_ok=True)
    renderer = Renderer(Camera(WIDTH * SAMPLES, HEIGHT * SAMPLES), SAMPLES)
    indices = range(round(args.start * day.FPS), round(args.end * day.FPS), args.step)
    start = time.perf_counter()
    for count, i in enumerate(indices, 1):
        linear = renderer.render(i / day.FPS)
        Image.fromarray(tone_map(shrink(linear, WIDTH, HEIGHT, SAMPLES))).save(FOLDER / f"f{i:04d}.png")
        if count % 100 == 0 or count == len(indices):
            print(f"  {count}/{len(indices)}  {time.perf_counter() - start:.0f} s", flush=True)
    manifest = {"width": WIDTH, "height": HEIGHT, "fps": day.FPS, "loopFrames": day.FRAMES,
                "frames": sorted(f.name for f in FOLDER.glob("f*.png"))}
    (FOLDER / "manifest.json").write_text(json.dumps(manifest))
    print(FOLDER)


if __name__ == "__main__":
    main()
