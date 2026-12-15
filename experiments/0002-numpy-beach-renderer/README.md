---
title: numpy-beach-renderer
date: 2026-12-12
tags: [python, numpy, rendering, animation]
status: done
summary: A fixed camera lets pure NumPy render a lit, animated 3D scene at 320x180 in 0.16 s a frame, and an image built by AI agents matches a reference only when every part is measured on it and every colour compared by number.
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

Sound: `uv run python -m tools.audio` synthesises one loop of ambience into `out/audio/ambience.wav` (surf in
step with the waves on screen, wind and palm rustle from the scene's wind, crickets at night, the ship's
horn), and `uv run python -m tools.music` a tune of exactly one loop (ukulele strum, marimba lead; `--lead
steelpan` or `ukulele` for another lead) into `out/audio/music.wav`.
Other music is the user's own choice: put a file (`.mp3`, `.ogg`, `.wav`, `.m4a`, `.flac`) in `audio/` and the
viewer plays it over the ambience. Sound starts with Play; each track has a volume slider.

Video for a feed: `uv run python -m tools.export` writes `out/export/beach.mp4` (1080x1350, 60 s, 30 fps, with
sound): the scene above, the renderer's own source scrolling below. It needs `ffmpeg` and takes about 8
minutes; `--still file.png --at 18:30` writes one composed frame instead.

## Conclusion

It works, and the method read off the video holds: with a fixed camera the geometry is ray-cast once into
per-pixel buffers and only the light is recomputed, so about 4,000 lines of Python and NumPy render a whole
day of the scene (a lit, shadowed, animated veranda by the sea, 60 s at 30 fps, seamless) in about 0.16 s a
frame on a laptop, and a second pair of scripts synthesises its sound (surf in step with the waves on screen,
wind, crickets, a ukulele and marimba tune of exactly one loop). The user judged the picture about nine
tenths of the way to the three reference images.

What was learned beyond the renderer:

- **Matching a reference is measuring, not describing.** Every part that was accepted first time was laid
  out from positions measured on the reference and coloured by sampling reference and render at the same
  points; the one part briefed by description ("clouds that drift") was rejected and redone. An albedo is the
  target colour divided by the light the pixel really gets, not the target colour.
- **Wrong colour is often wrong light.** Neon wood in the morning, a pink veranda at night and a sand that
  glowed by the lantern were all fixed in the lighting (bounce light, a night grade, a lamp adaptation), not
  in the objects that showed them.
- **Compressed time breaks physical motion.** With an afternoon hour in 3.3 s, a real moon crosses the view
  in a second and a real canopy's shadow races across the floor. The moon and the dapple are placed by hand,
  the ship lies at anchor; each still follows the one clock.
- **A seamless loop is checked, not assumed.** Whole cycles per loop for everything that moves, and a diff
  of every neighbouring pair of the 1800 frames, found each of the jumps that were made along the way.
- **Agents, one object each.** A contract for objects, one file per object and one agent at a time made six
  phases possible with a review after the first and the fifth. What the coordinator could not perceive
  (sound) it could only check by numbers, and said so; the user's ear decided.

How the picture is computed, how the project was built and which AI models did which part is told for a
reader in `MAKING-OF.md` (code and notes by Claude Fable 5.2 and Claude Opus 5.5 in Claude Code, directed and
judged by a person). What is still off against the references is listed phase by phase in `NOTES.md`. Not done: a last review of
phase 6, the sound and the export.

## Status

Done (2026-12-15). All six phases, the ship and the sound are built and were accepted by the user in the
viewer. `out/` (frames, audio) is generated and not committed: `uv run python -m tools.frames --step 2`,
`tools.audio` and `tools.music` rebuild what the viewer shows and plays.
