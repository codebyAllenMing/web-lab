"""Render stills into out/shots/.

    uv run python -m tools.shot                  # the quiet room and the room with a car
    uv run python -m tools.shot --car=-3.5,-2    # cars at these places on the street (z in metres)
    uv run python -m tools.shot --at 12.4,23     # the loop at these seconds
    uv run python -m tools.shot --samples 1      # quick and jagged
    uv run python -m tools.shot --compare        # next to reference/car.png, and colours at fixed places
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np
from PIL import Image

from room import traffic
from room.camera import HEIGHT, WIDTH, Camera
from room.light import Renderer
from room.post import enlarge, shrink, tone_map

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "out" / "shots"
# Places to compare with the reference, as shares of width and height.
PROBES = {
    "ceiling near": (0.30, 0.04), "ceiling far": (0.60, 0.14), "far wall": (0.90, 0.30), "far wall, low": (0.85, 0.44),
    "left wall": (0.41, 0.28), "under desk": (0.18, 0.64), "patch": (0.70, 0.30), "patch, left": (0.58, 0.33),
    "curtain": (0.04, 0.30), "window, top": (0.29, 0.26), "window, low": (0.15, 0.36), "desktop": (0.31, 0.53),
    "desk side": (0.06, 0.66), "chair seat": (0.22, 0.645), "cardigan": (0.35, 0.60), "headboard": (0.57, 0.55),
    "bed frame": (0.65, 0.69), "sheet": (0.59, 0.60), "quilt top": (0.90, 0.59), "quilt side": (0.93, 0.70),
    "pillow": (0.61, 0.53), "pink pillow": (0.83, 0.49), "floor, left": (0.05, 0.85), "floor, mid": (0.52, 0.72),
    "floor, right": (0.90, 0.92), "rug": (0.30, 0.92), "page": (0.54, 0.87), "slipper": (0.86, 0.85),
}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--car", default="none,-3.5", help="street positions in metres, comma-separated; none = no car")
    ap.add_argument("--at", help="seconds of the loop, comma-separated, instead of --car")
    ap.add_argument("--scale", type=int, default=4, help="enlargement of the 270x338 render (default 4)")
    ap.add_argument("--samples", type=int, default=3, help="rays per pixel along each side (default 3)")
    ap.add_argument("--compare", action="store_true", help="compare the car at -3.5 with the reference")
    args = ap.parse_args()

    start = time.perf_counter()
    renderer = Renderer(Camera(WIDTH * args.samples, HEIGHT * args.samples), args.samples)
    print(f"unmoving light: {time.perf_counter() - start:.1f} s")
    OUT.mkdir(parents=True, exist_ok=True)

    def picture(car: float | None, second: float | None = None) -> np.ndarray:
        start = time.perf_counter()
        t = (second or 0.0) / traffic.SECONDS
        cars = None if second is not None else [] if car is None else [traffic.Seen(car)]
        image = tone_map(shrink(renderer.render(t, cars), WIDTH, HEIGHT, args.samples))
        print(f"frame: {(time.perf_counter() - start) * 1000:.0f} ms")
        return image

    if args.compare:
        mine = picture(-3.5)
        theirs = np.array(Image.open(ROOT / "reference" / "car.png").convert("RGB").resize((WIDTH, HEIGHT), Image.BOX))
        for name, (u, v) in PROBES.items():
            x, y = int(u * WIDTH), int(v * HEIGHT)
            a, b = (i[y - 2:y + 3, x - 2:x + 3].reshape(-1, 3).mean(axis=0).astype(int) for i in (mine, theirs))
            print(f"{name:15s} mine {a}  reference {b}  ratio {np.round((b / np.maximum(a, 1)) ** 2.2, 2)}")
        Image.fromarray(enlarge(np.concatenate([mine, theirs], axis=1), args.scale)).save(OUT / "compare.png")
        print(OUT / "compare.png")
        return
    for text in args.at.split(",") if args.at else []:
        Image.fromarray(enlarge(picture(None, float(text)), args.scale)).save(OUT / f"at_{text}.png")
        print(OUT / f"at_{text}.png")
    for text in [] if args.at else args.car.split(","):
        name = "quiet" if text == "none" else f"car_{text}"
        image = picture(None if text == "none" else float(text))
        Image.fromarray(enlarge(image, args.scale)).save(OUT / f"{name}.png")
        print(OUT / f"{name}.png")


if __name__ == "__main__":
    main()
