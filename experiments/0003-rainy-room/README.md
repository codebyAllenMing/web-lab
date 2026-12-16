---
title: rainy-room
date: 2026-12-16
tags: [python, numpy, rendering, animation]
status: in-progress
summary:
---

## Goal

Render a small bedroom on a rainy morning before dawn in plain Python and NumPy, and learn the light that
experiment 0002 did not have: corner occlusion, bounce light that follows the lit patch, and mirror
reflections. The scene comes first as plain boxes; only then is a reference image made from that render.

## How to run

From this folder (Python 3.13 through `uv`; dependencies: numpy, pillow):

```sh
uv sync                                  # once
uv run python -m tools.shot              # the quiet room and the room with a car -> out/shots/
uv run python -m tools.shot --car=-3.5,-2 # cars at these places on the street (z in metres)
uv run python -m tools.shot --samples 1  # quick and jagged
uv run python -m tools.shot --compare    # next to reference/car.png, with colours at fixed places
```

## Conclusion

Not reached yet.

## Status

In progress: the furnished room renders as a still, close to the reference image. Next: the animation (rain, steam,
candle, three cars), then the viewer.
