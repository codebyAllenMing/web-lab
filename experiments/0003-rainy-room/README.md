---
title: rainy-room
date: 2026-12-16
tags: [python, numpy, rendering, animation]
status: in-progress
summary:
---

## Goal

Render a small bedroom over one day, in a minute, in plain Python and NumPy, and learn the light that experiment 0002
did not have: corner occlusion, light that bounces off the lit patch, many small lamps, the sun through a window.

## How to run

From this folder (Python 3.13 through `uv`; dependencies: numpy, pillow):

```sh
uv sync                                        # once
uv run python -m tools.shot                    # dusk, night, dawn and day as stills -> out/shots/
uv run python -m tools.shot --at 12.2,46       # the loop at these seconds
uv run python -m tools.frames                  # the whole loop, 1800 frames -> out/frames/
uv run python -m tools.frames --from 42 --to 53 # a stretch; the other frames stay
uv run python -m tools.audio                   # rain, birds, city, paws -> out/audio/day.wav
uv run python -m tools.music                   # fits private/music.mp3 to the loop; tools.video --music mixes it in
uv run python -m tools.video                   # both together -> out/video/a-day.mp4 (needs ffmpeg)
uv run python -m tools.video --from 42 --to 53 # a stretch without sound -> out/video/part.mp4
```

The first picture traces the light of the empty room (about a minute). Every new pose of the cat takes 3 to 6 s more; all
of it is cached in `out/cache/` (over 1 GB), so the first whole loop takes the better part of an hour and later ones about
ten minutes.

## Conclusion

Not reached yet.

## Status

In progress: the room, the day with its light, the cat and the sound are built. Next: the viewer.
