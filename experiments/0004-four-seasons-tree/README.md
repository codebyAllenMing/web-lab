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
pnpm dev        # https://localhost:30004/  (?seed=N picks the tree, ?look=bare|summer the still)
```

Drag to turn the camera, scroll to zoom. The arrows next to the seed step through trees.

## Conclusion

Not reached yet.

## Status

In progress: steps 1 and 2 done: the bare tree, and one still of summer (about 53,000 leaves, 7 draw calls, 270k
triangles). Waiting for a judgement of summer. Next: stills of spring, autumn and winter.
