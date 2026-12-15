"""Render frames of the loop into out/frames/, with the manifest the viewer reads.

    uv run python -m tools.frames                          # the whole loop: 1800 frames
    uv run python -m tools.frames --step 10                # every 10th frame
    uv run python -m tools.frames --from 0.75 --to 0.80    # a stretch, by loop position 0..1
    uv run python -m tools.frames --from 18:00 --to 19:00  # ... or by scene clock
    uv run python -m tools.frames --from 0.99 --to 0.01    # across the seam of the loop

Frame i is loop position i / 1800. --to is exclusive; if it is not after --from the range wraps.
out/frames/ is emptied first (unless --keep), and manifest.json lists what this run wrote.

    uv run python -m tools.frames --dots --from 18:00 --to 18:10   # the dot-matrix look, 1920x1080

--dots writes dNNNN.png into out/frames_dots/ instead (for making a video; the viewer has its own
dots toggle and keeps reading the small frames in out/frames/, which --dots leaves alone). These
are heavy: see NOTES, phase 6, for what a whole loop weighs before running one.
"""

from __future__ import annotations

import argparse
import json
import time

from PIL import Image

from beach import clock, config, post
from beach.render import Renderer

DOTS_DIR = config.OUT_DIR / "frames_dots"
DOTS_SCALE = 6
DOTS_MEGABYTES = 0.85   # one 1920x1080 dots frame as PNG, measured over 553 frames: a whole loop is 1.5 GB


def _position(text: str) -> float:
    """A loop position 0..1, or a scene clock HH:MM."""
    return clock.t_at_hour(clock.parse_clock(text)) if ":" in text else float(text)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="start", default="0", help="loop position 0..1 or HH:MM (default 0)")
    ap.add_argument("--to", dest="end", default="1", help="loop position 0..1 or HH:MM, exclusive (default 1)")
    ap.add_argument("--step", type=int, default=1, help="render every Nth frame (default 1)")
    ap.add_argument("--keep", action="store_true", help="do not empty the output folder first")
    ap.add_argument("--dots", action="store_true",
                    help=f"write the dot-matrix look at {DOTS_SCALE}x into out/frames_dots/ instead of out/frames/")
    args = ap.parse_args()

    n = config.LOOP_FRAMES
    first, last = round(_position(args.start) * n), round(_position(args.end) * n)
    if last <= first:
        last += n
    indices = [i % n for i in range(first, last, args.step)]

    folder, prefix = (DOTS_DIR, "d") if args.dots else (config.FRAMES_DIR, "f")
    if args.dots:   # said before anything is written: a range that rounds to no frames wraps into a whole loop
        print(f"--dots: {len(indices)} frames of {config.WIDTH * DOTS_SCALE}x{config.HEIGHT * DOTS_SCALE}, "
              f"about {len(indices) * DOTS_MEGABYTES / 1000:.2f} GB -> {folder}", flush=True)
    folder.mkdir(parents=True, exist_ok=True)
    if not args.keep:
        for old in folder.glob(f"{prefix}*.png"):
            old.unlink()

    renderer = Renderer()
    print(f"static G-buffer: {renderer.timings['static_gbuffer'] * 1000:.1f} ms")
    entries = []
    start = time.perf_counter()
    for count, i in enumerate(indices, 1):
        t = i / n
        image = renderer.frame(t)
        image = post.dot_matrix(image, DOTS_SCALE) if args.dots else image
        Image.fromarray(image).save(folder / f"{prefix}{i:04d}.png")
        hour = float(clock.hour_at(t))
        entries.append({"index": i, "file": f"{prefix}{i:04d}.png", "t": round(t, 6), "hour": round(hour, 4),
                        "clock": clock.format_clock(hour)})
        if count % 100 == 0 or count == len(indices):
            print(f"  {count}/{len(indices)}  {clock.format_clock(hour)}", flush=True)
    elapsed = time.perf_counter() - start

    size = DOTS_SCALE if args.dots else 1
    manifest = {"width": config.WIDTH * size, "height": config.HEIGHT * size, "fps": config.FPS, "loopFrames": n,
                "step": args.step, "frames": entries}
    (folder / "manifest.json").write_text(json.dumps(manifest))
    print(f"{len(indices)} frames in {elapsed:.1f} s ({elapsed / len(indices) * 1000:.1f} ms per frame, "
          f"PNG writing included) -> {folder}")


if __name__ == "__main__":
    main()
