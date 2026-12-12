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

Not written yet. Environment: `uv sync` (Python 3.13, numpy, pillow).

## Conclusion

Not reached yet.

## Status

In progress: scene, script and reference images agreed; the plan for the core, the objects and the agents
is in `NOTES.md`. Phase 0 (Python environment with `uv`) done; no renderer code yet.
