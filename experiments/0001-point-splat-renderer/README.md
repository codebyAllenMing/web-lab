---
title: point-splat-renderer
date: 2026-12-11
tags: [typescript, react, canvas, animation, performance]
status: done
summary: A hand-written CPU point-splat renderer on Canvas 2D ImageData held 60 fps on an M2 up to about 319 k points per frame at 256x144 (5.9 taps per point) and 426 k at 128x72 (2.2 taps per point), with splatting 63-74 % of the frame; frame times read from the live loop were sometimes several times the back-to-back bench, for a reason that was not identified.
---

## Goal

Hand-write a tiny 3D point-splat renderer on Canvas 2D `ImageData` (perspective projection, additive splats, a dot-matrix post-process) with an original "desk at night" scene, and measure how point count relates to frame rate.

## How to run

Requires `./lab setup` to have been run once (it creates the shared HTTPS certificate in `infra/certs/`).

```sh
cd experiments/0001-point-splat-renderer/frontend
nvm use            # Node 24, from the repo .nvmrc
pnpm install
pnpm dev           # https://localhost:30001/
```

Checks:

```sh
pnpm build         # tsc -b && vite build
pnpm lint          # oxlint
```

There is no backend and no database.

On the page: the HUD shows smoothed fps, frame time, internal resolution, point count, pixel taps and
milliseconds per phase. `resolution` picks the internal resolution (128x72, 192x108, 256x144; the dots
shrink so the canvas stays about 896 CSS px wide), `points` scales the point count (0.25x to 64x),
`glow radius` scales the emissive footprint, `dots` / `opaque storage` / `tone map` switch between the
fast and the naive implementation of one phase, `replay intro` restarts the lamp / steam / rain intro,
and `bench 120 frames` renders 120 frames back to back and appends the mean time per phase (plus the
mean of the first and last 20 frames) below the controls.

## Conclusion

Conditions: MacBook Air M2, Chrome 158, devicePixelRatio 2, AC power, Vite dev server (not a
production build), 60 Hz display. Default settings. Full tables, method and the A/B runs are in
`NOTES.md`. "Bench" is the back-to-back run; "live" is the requestAnimationFrame loop.

**How far it goes.**

| internal resolution | points per frame | taps per point | frame time (bench) | frame time (live) | fps (live) |
| --- | --- | --- | --- | --- | --- |
| 256x144 | 318,941 | 5.9 | 14.5 ms | 14.2 ms | 60.0 |
| 256x144 | 425,798 | 5.7 | 19.0 ms | 19.0 ms | 51.8 |
| 256x144 | 636,971 | 5.3 | 27.5 ms | 27.2 ms | 36.8 |
| 256x144 | 848,123 | 5.3 | 36.3 ms | 36.0 ms | 27.6 |
| 128x72 | 425,798 | 2.2 | 13.2 ms | 12.9 ms | 60.0 |
| 128x72 | 636,971 | 2.2 | 19.5 ms | 19.6 ms | 50.0 |
| 128x72 | 848,123 | 2.2 | 25.8 ms | 26.0 ms | 38.7 |
| 128x72 | 1,273,371 | 2.1 | 38.5 ms | 38.3 ms | 26.2 |

- **60 fps**: held up to 318,941 points at 256x144 and up to 425,798 at 128x72. The next settings
  measured (425,798 and 636,971) did not hold it. The edge in between was not measured; from the cost
  per point it should be near 370,000 and 540,000 points.
- **30 fps**: held at 636,971 points at 256x144 and at 848,123 at 128x72; missed at 848,123 and
  1,273,371. Estimated edge near 780,000 and 1,100,000 points.
- Cost per point is flat only at high counts: 42-46 ns from 212,734 points up at 256x144, 30-32 ns
  from 212,734 up at 128x72. With fewer points the footprints are larger (59 ns per point at 53,436
  points and 102 ns at 13,491, at 256x144).
- Resolution only changes splatting: the same world-space footprint covers more pixels, so splatting
  costs 31 ns per point at 256x144 against 19 ns at 128x72 at high counts (1,697,079 points; 33 ns
  and 20 ns at 425,798), while particle animation (7.3 ns) and
  projection (3.9 ns) stay the same.

**Where the time goes** (425,798 points, bench): at 256x144, splatting 74 % (14.1 of 19.0 ms),
computing the particles as pure functions of time 16 % (3.1 ms, mostly trig calls), projection 9 %
(1.7 ms), tone mapping plus `putImageData` plus the dot-matrix draw 1 % (0.19 ms). At 128x72 the split
is 63 % / 24 % / 13 % / 0.5 %. The output stage only depends on the number of internal pixels.

**Techniques with a clear measured difference** (256x144, 212,734 points, bench):

- Typed arrays (struct of arrays, no allocation per frame) vs. one object per point with a per-frame
  `map()` for the opaque points: the project phase went from 0.84 ms to 3.52 ms, 4.2x. (That phase
  also projects the emissive points, which stayed on typed arrays, so the opaque part alone slowed
  down by more than that.)
- Footprint size dominates splatting: doubling the glow radius took splatting from 7.6 ms to 19.0 ms,
  halving it to 4.5 ms. The two steps fit to about 4 ns per pixel tap (3.8 and 4.1) plus 10-12 ns per
  point regardless of size.
- Dot matrix as one nearest-neighbour upscale plus one mask blit vs. 36,864 `arc` + `fill` calls:
  0.01 ms vs. 10.9 ms on the main thread.
- Tone-map lookup table vs. `exp` + `pow` per channel: 0.17 ms vs. 2.34 ms.

**Caveat: an unexplained slow state.** The same code sometimes ran several times slower with every
phase scaled alike.

- At light load it happened every time: the live loop reported 1.2x to 2.8x the bench time in this
  session (for example 3.83 ms against 1.37 ms at 13,491 points) and up to 6x in an earlier session.
  From 318,941 points up at 256x144, and from 425,798 up at 128x72, live and bench agreed within 2 %.
- It also happened once under heavy load in the earlier session: 511,596 points ran at 102 ms per
  frame (9.6 fps) for a whole live period and the bench after it, then at 17.3 ms on three later tries.
  It did not recur in the 17 live readings and 26 bench runs of this session.
- Cause not identified. Core selection or frequency scaling for a lightly loaded thread fits the
  light-load cases but not the heavy one; Chrome lowering the priority of a window that was not
  frontmost (the browser was driven by automation while other work was going on) was not ruled out.
- Evidence for the numbers above: every bench row ran next to a pure-JS calibration loop. From
  212,734 points up it showed the fast state (17.4-18.2 ms). At the lighter settings it read
  19.3-22.8 ms, so those bench rows (the 59 ns and 102 ns per-point figures, and the bench side of the
  1.2x-2.8x ratios) may themselves be up to about 30 % high. First-20 and last-20 frames agreed within
  1.5 % except in the object-storage run (12.64 against 13.26 ms). The live rows are single 5.5 s
  readings. Agreement of first and last frames alone is not proof: slow benches were slow from start
  to end.
- Practical rule: do not extrapolate the frame time shown at a light setting. Use the bench, repeat it,
  and compare against a known-good run; for "does it hold 60 fps", read the fps at that setting more
  than once.

Occlusion decision: opaque surface points go through a per-pixel depth buffer (nearest wins); emissive
points (steam, rain, glows) are additive and depth-tested against that buffer without writing to it, so
nothing needs sorting.

## Status

Done. Runs, builds and lints cleanly. Not done: the cause of the slow state was not identified, the
60 fps and 30 fps edges are only bracketed by the measured settings, 192x108 was not measured, only
Chrome on the dev server was measured, and the 12 s loop seam was verified by construction rather than
frame by frame.
