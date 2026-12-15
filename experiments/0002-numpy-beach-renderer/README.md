---
title: numpy-beach-renderer
date: 2026-12-12
tags: [python, numpy, rendering, animation]
status: in-progress
summary:
---

## Goal

Write a tiny 3D renderer in plain Python and NumPy, in the manner reverse-engineered from a public
creative-coding piece: a fixed camera, geometry ray-cast once into per-pixel buffers, and only the light
recomputed every frame. The scene is our own: the veranda of a beach hut looking out to sea, from morning to
night, with a sea breeze moving the palm, the thatch, the lantern and the clouds, and boats crossing the
horizon. A generated reference image (`reference/`) is the target the renderer aims at.

## How to run

From this folder (Python 3.13 through `uv`; dependencies: numpy, pillow):

```sh
uv sync                                                      # once
uv run python -m tools.shot --at 15:00                       # one image -> out/shots/
uv run python -m tools.shot --at 07:00,18:30,22:00           # several times
uv run python -m tools.shot --at 15:00 --compare afternoon   # side by side with reference/afternoon.png
uv run python -m tools.shot --at 15:00 --only palm,veranda   # some objects (comma-separated names)
uv run python -m tools.shot --at 15:00 --debug material      # material | normal | depth
uv run python -m tools.shot --at 15:00 --grid                # 10 % grid and the horizon line
uv run python -m tools.shot --at 22:00 --dots                # the dot-matrix look, 1920x1080
uv run python -m tools.frames --step 6                       # every 6th frame of the loop -> out/frames/
uv run python -m tools.frames --from 18:00 --to 19:00        # a stretch, by scene clock or loop position 0..1
uv run python -m tools.frames --dots --from 18:00 --to 18:10 # dot-matrix frames -> out/frames_dots/ (heavy)
uv run python -m tools.serve                                 # viewer: https://localhost:30002/
uv run python -m tools.calibrate                             # camera calibration: solved values and a check
```

The viewer needs the shared certificate in `infra/certs/` (`./lab setup` at the repo root) and frames
rendered by `tools.frames`. Its "Dots" box shows the dot-matrix look on the small frames, at whole scales
of 3 and more. `tools.frames --dots` is for making a video, not for the viewer: a whole loop is about
1.5 GB. Everything rendered goes to `out/` (git-ignored).

## Conclusion

Not reached yet.

## Status

In progress. Phase 1 (the core and the sky) is done: camera calibrated against `reference/afternoon.png`,
shapes, G-buffer, clock, lighting with shadows, sky with sun, moon, stars and clouds laid out from the
references, the `shot` / `frames` / `serve` tools and the web viewer. Phase 2 (the veranda: deck, posts,
railing, roof, thatch fringe moving in the wind) is done and lines up with the reference at 15:00.
Phase 3 (the palm, its fronds moving in the wind, the shrubs, dappled shade on the deck) and phase 4 (sand,
sea, waves washing up the shore; the sea takes its colour from the sky through the day) are done, and so is
phase 5: the table and the drink, the lantern that swings, comes on at dusk and lights the veranda, a
sailboat by day and a ferry at night; and phase 6: the golden path under the setting sun, the silver path
under the moon, the ferry's lights in the water, and the dot-matrix look (`--dots`, and a toggle in the
viewer, not yet tried in a browser). What is still off against the references is listed phase by phase in
`NOTES.md`.
