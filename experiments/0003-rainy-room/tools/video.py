"""Put the frames and the sound together: out/video/a-day.mp4, 1080x1920. Needs ffmpeg.

    uv run python -m tools.frames && uv run python -m tools.audio && uv run python -m tools.video
    uv run python -m tools.video --music               # with the track fitted by tools.music -> out/video/a-day-music.mp4
    uv run python -m tools.video --story               # with the track, begins with all lamps on -> out/video/a-day-story.mp4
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
    ap.add_argument("--music", action="store_true", help="mix in out/audio/music.wav (tools.music)")
    ap.add_argument("--story", action="store_true", help="--music, and the loop begins at second 6.67, on a bar of the track")
    args = ap.parse_args()
    args.music = args.music or args.story
    first, count = round(args.start * day.FPS), round((args.end - args.start) * day.FPS)
    whole, sound = count == day.FRAMES, OUT / "audio" / "day.wav"
    missing = [i for i in range(first, first + count) if not (OUT / "frames" / f"f{i:04d}.png").exists()]
    if missing or (whole and not sound.exists()):
        sys.exit(f"{len(missing)} frames missing, sound {'there' if sound.exists() else 'missing'}: run tools.frames and tools.audio first")
    tune = OUT / "audio" / "music.wav"
    if args.music and not (whole and tune.exists()):
        sys.exit("--music needs the whole loop and out/audio/music.wav: run tools.music first")
    file = OUT / "video" / ("a-day-music.mp4" if args.music else "a-day.mp4" if whole else "part.mp4")
    mix = ["-i", str(tune), "-filter_complex", "[1:a][2:a]amix=inputs=2:normalize=0,alimiter=limit=0.9:level=0[a]", "-map", "0:v", "-map", "[a]"] if args.music else []
    file.parent.mkdir(exist_ok=True)
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(day.FPS), "-start_number", str(first), "-i", str(OUT / "frames" / "f%04d.png"),
                    *(["-i", str(sound), *mix, "-c:a", "aac", "-b:a", "192k"] if whole else []), "-frames:v", str(count),
                    "-vf", "scale=iw*4:ih*4:flags=neighbor:out_color_matrix=bt709:out_range=tv", "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
                    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-movflags", "+faststart", str(file)], check=True)
    if args.story:                                              # the same loop, turned so that it begins later
        turned, begin = file.with_name("a-day-story.mp4"), 200
        rate, at = 44100, begin / day.FPS
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-stream_loop", "1", "-framerate", str(day.FPS), "-i", str(OUT / "frames" / "f%04d.png"), "-i", str(sound), "-i", str(tune),
                        "-filter_complex", f"[0:v]trim=start_frame={begin}:end_frame={begin + day.FRAMES},setpts=PTS-STARTPTS,scale=iw*4:ih*4:flags=neighbor:out_color_matrix=bt709:out_range=tv[v];"
                        f"[1:a][2:a]amix=inputs=2:normalize=0,alimiter=limit=0.9:level=0,aloop=loop=1:size={int(day.SECONDS * rate)},atrim=start={at:.6f}:duration={day.SECONDS},asetpts=PTS-STARTPTS,volume=4dB,"
                        "alimiter=limit=0.9:level=0[a]", "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p", "-r", str(day.FPS),
                        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-ar", "44100", "-movflags", "+faststart", str(turned)], check=True)
        file = turned
    print(f"{file}  {file.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
