---
title: four-seasons-tree
date: 2026-12-17
tags: [typescript, threejs, rendering, animation]
status: in-progress
summary:
---

## Goal

Grow a cherry tree from code in the browser and let it live through a year in 60 s: blossoms, green leaves, autumn
colours, snow. Learn how one number per frame can drive tens of thousands of things on the GPU.

## How to run

```
cd frontend
pnpm install
pnpm dev        # https://localhost:30004/  (?seed=N the tree; ?year=0.375&play=0 a still; ?grow=0 no opening; ?turn=0)
```

The tree grows (9 s), then a year of 60 s runs and repeats while the camera turns once around the tree. Drag to turn
the camera further, scroll to zoom. The panel steps through trees, pauses, moves through the year with a slider,
jumps to the middle of each season, stops the turning and grows the tree again.

## Conclusion

Not reached yet.

## Status

In progress: steps 1 to 5 done: the opening growth, the year in motion (60 s a loop without a seam), a time slider and
a camera that turns with the year (11 draw calls, 616k triangles; the timetables take about 1.8 s in a worker while
the tree grows). Next: check the seam of the loop again, measure frame time and draw calls.
