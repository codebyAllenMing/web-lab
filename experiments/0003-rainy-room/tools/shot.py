"""Render stills into out/shots/.

    uv run python -m tools.shot                 # the quiet room and the room with a car
    uv run python -m tools.shot --car=-3.5,-2       # cars at these places on the street (z in metres)
    uv run python -m tools.shot --occlusion     # corner occlusion alone, as grey
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
from PIL import Image

from room.camera import HEIGHT, WIDTH, Camera
from room.light import StaticLight
from room.post import enlarge, shrink, tone_map
from room.scene import build

OUT = Path(__file__).resolve().parent.parent / "out" / "shots"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--car", default="none,-3.5", help="street positions in metres, comma-separated; none = no car")
    ap.add_argument("--occlusion", action="store_true", help="also write the corner occlusion on its own")
    ap.add_argument("--scale", type=int, default=4, help="enlargement of the 270x338 render (default 4)")
    ap.add_argument("--samples", type=int, default=3, help="rays per pixel along each side (default 3)")
    args = ap.parse_args()

    start = time.perf_counter()
    camera = Camera(WIDTH * args.samples, HEIGHT * args.samples)
    light = StaticLight(camera, build())
    print(f"static light: {time.perf_counter() - start:.1f} s")
    OUT.mkdir(parents=True, exist_ok=True)

    def save(linear: np.ndarray, name: str) -> None:
        image = tone_map(shrink(linear, WIDTH, HEIGHT, args.samples))
        Image.fromarray(enlarge(image, args.scale)).save(OUT / f"{name}.png")
        print(OUT / f"{name}.png")

    for text in args.car.split(","):
        start = time.perf_counter()
        linear = light.render(None if text == "none" else float(text))
        print(f"frame: {(time.perf_counter() - start) * 1000:.0f} ms")
        save(linear, "quiet" if text == "none" else f"car_{text}")
    if args.occlusion:
        grey = np.zeros((camera.n, 3))
        grey[light.seen] = light.open[:, None]
        save(grey, "occlusion")


if __name__ == "__main__":
    main()
