"""Put the frames and the sound together: out/video/rainy-room.mp4, 1080x1350. Needs ffmpeg.

    uv run python -m tools.frames && uv run python -m tools.audio && uv run python -m tools.video
    uv run python -m tools.video --loops 2      # twice round, to judge the seam
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from room import traffic

OUT = Path(__file__).resolve().parent.parent / "out"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--loops", type=int, default=1, help="times round (default 1)")
    args = ap.parse_args()
    missing = [i for i in range(traffic.FRAMES) if not (OUT / "frames" / f"f{i:04d}.png").exists()]
    sound = OUT / "audio" / "rain.wav"
    if missing or not sound.exists():
        sys.exit(f"{len(missing)} frames missing, sound {'there' if sound.exists() else 'missing'}: "
                 "run tools.frames and tools.audio first")
    file = OUT / "video" / "rainy-room.mp4"
    file.parent.mkdir(exist_ok=True)
    again = ["-stream_loop", str(args.loops - 1)]
    # 4x with hard pixels; the render is 1352 high, a feed wants 1350.
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *again, "-framerate", str(traffic.FPS),
                    "-i", str(OUT / "frames" / "f%04d.png"), *again, "-i", str(sound),
                    "-vf", "scale=iw*4:ih*4:flags=neighbor:out_color_matrix=bt709:out_range=tv,crop=1080:1350",
                    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-colorspace", "bt709",
                    "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "192k",
                    "-movflags", "+faststart", "-t", str(traffic.SECONDS * args.loops), str(file)], check=True)
    print(f"{file}  {file.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
