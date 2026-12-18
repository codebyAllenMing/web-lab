---
title: four-seasons-tree
date: 2026-12-17
tags: [typescript, threejs, react, rendering, animation]
status: done
summary: One year number per frame and a timetable per item, computed once, drive 155,000 leaves, blossoms and petals on the GPU at 4 to 8 ms a frame; time-lapse needs its own speeds, and seasons must be timed by what the tree shows.
---

## Goal

Grow a cherry tree from code in the browser and let it live through a year in 60 s: blossoms, green leaves, autumn
colours, snow. Learn how one number per frame can drive tens of thousands of things on the GPU.

## How to run

Deployed: https://0004-four-seasons-tree.allenmingstudio.com/ (free mode) and
https://0004-four-seasons-tree.allenmingstudio.com/?mode=film (film mode). Cloudflare Pages builds `frontend/` on
every push to `main` that touches this folder.

```
cd frontend
pnpm install
pnpm dev        # https://localhost:30004/
```

Needs the shared certificate once (`./lab setup` at the repo root). URL parameters: `?seed=N` picks the tree,
`?year=0.36&play=0` shows a still of that moment, `?grow=0` skips the opening growth, `?turn=0` keeps the camera still,
`?post=0` renders without post-processing (bloom, vignette, sky light) as the experiment was closed.
`?mode=film` (or the film checkbox) hands the camera to a list of shots instead of the mouse. The summer evening and
its fireflies are in film mode only: its cuts hide the jump from evening back to day.

The tree grows (9 s), then a year of 60 s runs and repeats while the camera turns once around the tree. Drag to turn
the camera further, scroll to zoom. The panel steps through trees, pauses, moves through the year with a slider,
jumps to the middle of each season, stops the turning and grows the tree again.

Video: with `pnpm dev` running, `pnpm export` writes `frontend/out/four-seasons-tree.mp4` (1920×1080, 30 fps, 69 s:
the growth, then one year; no sound), frame by frame, in about 7 minutes. It needs Google Chrome and `ffmpeg`.
`--mode film` renders film mode, `--from` / `--to` (seconds) render a stretch, `--seed` another tree, `--crf` a smaller file (default 18, about 160 MB).

## Conclusion

It works, and cheaply: 11 draw calls and 4 to 8 ms a frame on an M2 (DPR 1 to 2), a steady 60 fps, about 0.1 ms of
CPU a frame. The CPU only sets a handful of uniforms from the year; everything else is decided once per tree.

- **A timetable per item.** Each leaf, blossom bunch and petal gets its times (open, turn, let go, gone), its fall
  and its light once, in a worker, while the tree grows. The vertex shader works out its state at any moment. The
  leaf on the ground is the one that fell, and a still of any second costs nothing extra.
- **Growth is a reveal**: the finished tree is uploaded once with each vertex's distance from the root along the
  branches; a front moves out, the tube narrows to a point behind it, and the shadow uses the same rule.
- **A seamless loop** follows from one clock: every item's events inside one year, every periodic motion a whole
  number of cycles per year, the camera one turn per year. A sweep of 500 moments found no jump anywhere.
- **What took the most correcting was not the GPU but the look**: a summer crown that was a flat blob (light through
  a grid of the crown, crown normals, light bounced off neighbours), shaded blossoms that turned grey or olive,
  falling leaves at real speed that became a wall in a 15 s autumn, and seasons timed by quarters when a season is
  seen by what the tree shows.

Method learned from "Code Sakura" by Arpita Tech AI (a cherry tree in one three.js file, published as a PDF); no
code was copied. Details, measurements and decisions in `NOTES.md`.

## Status

Done: all six planned steps, and a video export added after closing. After closing, a film mode is being added in
three stages (NOTES, "Film"); stages 1 (post-processing, the sky's light), 2 (film mode, shots, depth of field) and 3 (a followed leaf,
fireflies at summer dusk, light and grade per shot, grain) are done. Not done: wind on the branches themselves (only the leaves move),
sound. Measured only in headless Chrome on one machine.
