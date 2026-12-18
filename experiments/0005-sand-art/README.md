---
title: sand-art
date: 2026-12-18
tags: [typescript, threejs, react, rendering, simulation, performance]
status: in-progress
---

## Goal

Sand art on a lightbox in the browser: a layer of sand lit from below, moved by hand gestures. Later stages record
strokes, replay them, and let a stroke planner perform a journey from reference pictures before handing the lightbox
to the viewer ("the story stops halfway; the lightbox is yours"). Stage 1: the lightbox and the sand.

## How to run

From `experiments/0005-sand-art/frontend/` (Node from the repo's `.nvmrc`, pnpm, the shared certificate from
`./lab setup`):

```sh
pnpm install
pnpm dev                       # https://localhost:30005/  (?grid=1024|1536|2048&dpr=1|2&clean=1)
pnpm build                     # type check + production build
```

Gestures (the hand's silhouette follows the pointer):

| | mouse | touch |
|---|---|---|
| fingertip | left drag | one finger |
| sprinkle (adds sand) | hold the left button still for half a second, then move to pour | hold one finger still |
| palm | right drag, or Shift + drag | two fingers (their distance is the palm's width) |
| side of the hand | middle drag, or Alt + drag | three fingers |
| width | wheel (Shift / Alt + wheel for palm / side) | panel, finger spread |

The panel (top right) has reset, k, grain, exposure, the width of each gesture, angle of repose, the hand on or off,
grid size, pixel ratio and a frame-time readout.

Scripts: run them from `frontend/` with the dev server running. They drive headless **Google Chrome** over the
DevTools protocol (no packages); `scripts/cdp.mjs` expects it at
`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` (macOS). Output goes to `out/` (git-ignored).

```sh
node scripts/shots.mjs --grid 2048     # fingertip test picture, full view + 100 % crops at DPR 1 and 2 -> out/shots/
node scripts/gestures.mjs              # palm, side, sprinkle picture, crops, the four hand poses -> out/gestures/
node scripts/mass.mjs [--gestures]     # 500 random strokes at 1024 and 2048: total == start + sprinkled?
node scripts/replay.mjs                # every gesture by real mouse / touch input, then the log replayed: identical?
node scripts/baseline.mjs              # fingerprint (total, checksum) of a fixed fingertip sequence, for refactors
node scripts/bench.mjs [--gestures]    # GPU frame cost, interleaved (rest the machine first)
```

## Conclusion

To be written at the end of the project. Stages 1 and 2 (see NOTES.md for details and measurements):

- The sand is a height field (R32F, 2048 x 1280 by default) moved only by input events consumed at fixed 120 Hz
  steps; the simulation's own event log replays to an identical field, with every gesture and real mouse and touch
  input.
- A fingertip is a capsule stamp every width / 8 along the path: the sand under it is scattered as points to beyond
  its edge (a ridge), and steep slopes slump toward the angle of repose. A palm is a disc that pushes what is under
  it forward into a bow wave spilling round its sides; the side of the hand is a blade that sweeps everything ahead
  into a wall. Big contacts cost little because only cells that give up sand do work (one 2 x 2 point each, passes
  scissored to the stamp).
- Heights are fixed point (multiples of 2^-15 mm) in float32, which makes moving sand exact: 500 random strokes of
  every gesture change the total by exactly the sand sprinkled, at 1024 and 2048. Every leak found on the way was
  also a behaviour bug (sand piled into a corner cell, a wall squeezed against the frame).
- Light through the sand is `exp(-k sigma h)` with grains as randomised whole layers per grain site; the hand is a
  silhouette of smooth capsules with a red rim where light passes through thin flesh.

## Status

Stage 2 done (palm, side push, sprinkle, mouse and touch mapping, the hand's silhouette). Next: stage 3, the stroke
planner and the performance; open questions in NOTES.md.
