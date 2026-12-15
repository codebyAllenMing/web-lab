"""Render the scene at chosen times into out/shots/.

    uv run python -m tools.shot --at 15:00                      # whole scene
    uv run python -m tools.shot --at 07:00,18:30,22:00          # several times, one file each
    uv run python -m tools.shot --at 15:00 --compare afternoon  # side by side with reference/afternoon.png
    uv run python -m tools.shot --at 15:00 --only palm          # one object (or several: palm,veranda)
    uv run python -m tools.shot --at 15:00 --debug material     # material | normal | depth
    uv run python -m tools.shot --at 15:00 --grid               # 10 % grid and the horizon line
    uv run python -m tools.shot --at 15:00 --scale 2 --out out/shots/x.png
    uv run python -m tools.shot --at 22:00 --dots               # the dot-matrix look, 6x: 1920x1080
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from PIL import Image, ImageDraw

from beach import clock, config, post
from beach.render import DEBUG_MODES, Renderer

DOTS_SCALE = 6   # the target size: 320x180 -> 1920x1080, every pixel a 6x6 cell


def _grid(image: Image.Image) -> Image.Image:
    """Lines every 10 % with labels, and the calibrated horizon in red."""
    draw = ImageDraw.Draw(image)
    w, h = image.size
    for i in range(1, 10):
        x, y = round(w * i / 10), round(h * i / 10)
        draw.line([(x, 0), (x, h)], fill=(255, 255, 255), width=1)
        draw.line([(0, y), (w, y)], fill=(255, 255, 255), width=1)
        draw.text((x + 2, 1), f"{i * 10}", fill=(255, 255, 0))
        draw.text((2, y + 1), f"{i * 10}", fill=(255, 255, 0))
    y = round(h * config.HORIZON_FRAC)
    draw.line([(0, y), (w, y)], fill=(255, 60, 60), width=1)
    return image


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--at", default="15:00", help="scene clock HH:MM, or several separated by commas")
    ap.add_argument("--compare", metavar="NAME", help="put reference/NAME.png to the right of the render")
    ap.add_argument("--only", metavar="OBJECTS", help="render only these objects (comma-separated names)")
    ap.add_argument("--debug", choices=DEBUG_MODES, help="show the G-buffer instead of the lit image")
    ap.add_argument("--grid", action="store_true", help="overlay a 10 %% grid and the horizon line")
    ap.add_argument("--scale", type=int, default=3, help="enlargement of the 320x180 render (default 3)")
    ap.add_argument("--dots", action="store_true",
                    help=f"the dot-matrix look at {DOTS_SCALE}x: {config.WIDTH * DOTS_SCALE}x"
                         f"{config.HEIGHT * DOTS_SCALE} (--scale is ignored)")
    ap.add_argument("--out", type=Path, help="output file (only with a single --at time)")
    args = ap.parse_args()
    if args.dots and args.debug:
        ap.error("--dots shows the lit image; it does not go with --debug")

    from beach.scene import OBJECTS
    objects = OBJECTS
    if args.only:
        wanted = [n.strip() for n in args.only.split(",")]
        known = [o.name for o in OBJECTS]
        unknown = [n for n in wanted if n not in known]
        if unknown:
            ap.error(f"unknown object(s) {unknown}; the scene has {known}")
        objects = [o for o in OBJECTS if o.name in wanted]
    reference = None
    if args.compare:
        path = config.REFERENCE_DIR / f"{args.compare}.png"
        if not path.exists():
            ap.error(f"no reference image {path}")
        reference = Image.open(path).convert("RGB")
    times = [t.strip() for t in args.at.split(",")]
    if args.out and len(times) > 1:
        ap.error("--out needs a single --at time")

    renderer = Renderer(objects)
    print(f"static G-buffer: {renderer.timings['static_gbuffer'] * 1000:.1f} ms "
          f"({len(renderer.static_shapes)} static shapes)")
    config.SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    for text in times:
        hour = clock.parse_clock(text)
        t = clock.t_at_hour(hour)
        start = time.perf_counter()
        small = renderer.debug(t, args.debug) if args.debug else renderer.frame(t)
        elapsed = time.perf_counter() - start
        image = Image.fromarray(post.dot_matrix(small, DOTS_SCALE) if args.dots else post.enlarge(small, args.scale))
        if args.grid:
            image = _grid(image)
        if reference is not None:
            ref = reference.resize(image.size, Image.LANCZOS)
            if args.grid:
                ref = _grid(ref)
            both = Image.new("RGB", (image.width * 2 + 4, image.height), (0, 0, 0))
            both.paste(image, (0, 0))
            both.paste(ref, (image.width + 4, 0))
            image = both
        name = f"shot_{clock.format_clock(hour).replace(':', '')}"
        name += f"_only-{args.only.replace(',', '+')}" if args.only else ""
        name += f"_{args.debug}" if args.debug else ""
        name += f"_vs-{args.compare}" if args.compare else ""
        name += "_grid" if args.grid else ""
        name += "_dots" if args.dots else ""
        out = args.out or config.SHOTS_DIR / f"{name}.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        image.save(out)
        parts = ", ".join(f"{k} {v * 1000:.1f}" for k, v in renderer.timings.items() if k != "static_gbuffer")
        print(f"{clock.format_clock(hour)}  t={t:.4f}  {elapsed * 1000:.1f} ms ({parts})  -> {out}")


if __name__ == "__main__":
    main()
