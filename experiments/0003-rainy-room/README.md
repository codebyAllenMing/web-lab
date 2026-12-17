---
title: rainy-room
date: 2026-12-16
tags: [python, numpy, rendering, animation]
status: done
summary: With a fixed camera and the light split into layers traced once, plain NumPy renders a whole day in a room (sun, seven lamps, rain, a jointed cat) at about 0.24 s a frame, and only the sun needs new shadow rays.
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
uv run python -m tools.video --story           # with the track, beginning at dusk with all lamps on -> a-day-story.mp4
uv run python -m tools.video                   # both together -> out/video/a-day.mp4 (needs ffmpeg)
uv run python -m tools.video --from 42 --to 53 # a stretch without sound -> out/video/part.mp4
```

The first picture traces the light of the empty room (about a minute). Every new pose of the cat takes 3 to 6 s more; all
of it is cached in `out/cache/` (over 1 GB), so the first whole loop takes the better part of an hour and later ones about
ten minutes.

## Conclusion

It works. One day in a room passes in 60 s without a seam: 1800 frames at 270x480, enlarged four times to 1080x1920,
with sound. With the caches filled the whole loop renders in 7 minutes on an M2 (about 0.24 s a frame).

- **Split the light, not the picture.** How open each point is to the window, to the room and to each of seven lamps is
  traced once, without colour. An hour of the day is then a handful of colours and a lamp is a factor, so dusk, night
  and day cost the same. Only the sun needs new shadow rays in every frame.
- **Corner occlusion and bounce light are what experiment 0002 lacked.** They make plain boxes look like a room before
  any detail is added.
- **A moving figure fits into a still scene.** The cat is a vector of joint positions; each pose is traced only in a
  rectangle around it and cached. Its random numbers belong to the camera's rays, so the grain does not change from
  pose to pose.
- **Settle the camera on plain boxes first.** Detail was added only after the view was accepted. Following the
  reference picture loosely was rejected; reading every position off it was accepted.
- **A city by day needs more than a city by night.** Lit windows carry it in the dark; in daylight the same houses were
  flat patches until they had walls, edges and panes.
- **A leap reads as a leap only under real gravity, with no stop at take-off or landing.** At a third to a half of g
  and with keys eased to a standstill it looked like slow motion that stopped dead. The landing time now follows from
  the height, and the cat keeps its speed into the air and out of it.
- **Recorded music suited the room better than synthesised.** At 72 beats a minute 18 bars are exactly 60 s, so the
  track loops without being stretched.

The final files are videos. The viewer in the browser that was planned at first was not built.

## Status

Done (2026-12-17). `out/` (frames, sound, video) is generated and not committed. The music track and a few pictures are
private and not in the repository: without the pictures the room renders with plain ones in their place, and without
the track `tools.video` still makes the version with ambience only.
