"""Render stills into out/shots/.

    uv run python -m tools.shot                   # dusk, night, dawn, day
    uv run python -m tools.shot --at 5,12.6       # the loop at these seconds
    uv run python -m tools.shot --samples 1       # quick and jagged
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from PIL import Image

from room.camera import HEIGHT, WIDTH, Camera
from room.light import Renderer
from room.post import enlarge, shrink, tone_map

OUT = Path(__file__).resolve().parent.parent / "out" / "shots"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--at", default="6.3,25,40.2,46", help="seconds of the loop, comma-separated (default: dusk, night, dawn, day)")
    ap.add_argument("--samples", type=int, default=3, help="rays per pixel along each side (default 3)")
    args = ap.parse_args()
    start = time.perf_counter()
    renderer = Renderer(Camera(WIDTH * args.samples, HEIGHT * args.samples), args.samples)
    print(f"unmoving light: {time.perf_counter() - start:.1f} s")
    OUT.mkdir(parents=True, exist_ok=True)
    for text in args.at.split(","):
        start = time.perf_counter()
        linear = renderer.render(float(text))
        image = tone_map(shrink(linear, WIDTH, HEIGHT, args.samples))
        file = OUT / f"at_{text}.png"
        Image.fromarray(enlarge(image, 4)).save(file)
        print(f"{file}  {(time.perf_counter() - start) * 1000:.0f} ms")


if __name__ == "__main__":
    main()
