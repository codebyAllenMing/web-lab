"""Put the frames and the sound together: out/video/a-day.mp4, 1080x1920. Needs ffmpeg.

    uv run python -m tools.frames && uv run python -m tools.audio && uv run python -m tools.video
    uv run python -m tools.video --from 42 --to 53     # a stretch without sound -> out/video/part.mp4
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from room import day

OUT = Path(__file__).resolve().parent.parent / "out"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--from", dest="start", type=float, default=0.0, help="second of the loop (default 0)")
    ap.add_argument("--to", dest="end", type=float, default=day.SECONDS, help="second, exclusive (default 60)")
    args = ap.parse_args()
    first, count = round(args.start * day.FPS), round((args.end - args.start) * day.FPS)
    whole, sound = count == day.FRAMES, OUT / "audio" / "day.wav"
    missing = [i for i in range(first, first + count) if not (OUT / "frames" / f"f{i:04d}.png").exists()]
    if missing or (whole and not sound.exists()):
        sys.exit(f"{len(missing)} frames missing, sound {'there' if sound.exists() else 'missing'}: run tools.frames and tools.audio first")
    file = OUT / "video" / ("a-day.mp4" if whole else "part.mp4")
    file.parent.mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(day.FPS), "-start_number", str(first), "-i", str(OUT / "frames" / "f%04d.png"),
                    *(["-i", str(sound), "-c:a", "aac", "-b:a", "192k"] if whole else []), "-frames:v", str(count),
                    "-vf", "scale=iw*4:ih*4:flags=neighbor:out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
                    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", str(file)], check=True)
    print(f"{file}  {file.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
