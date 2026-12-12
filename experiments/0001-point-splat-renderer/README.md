---
title: point-splat-renderer
date: 2026-12-11
tags: [typescript, react, canvas, animation, performance, web-audio]
status: in-progress
summary: Reworked into a score-driven scene (tagged per-object points, 11 precomputed light channels relit per frame, a timetable derived from a text score, bloom and grain, a synthesized piano playing the same score); an earlier state with 85,633 points held 60 fps at 6.5-7.8 ms per frame at 256x144 on an M2, the relight costing 0.4-2.8 ms. Not re-measured after later scene changes (100,523 points, 40 s loop).
---

## Goal

Hand-write a tiny CPU point-splat renderer on Canvas 2D `ImageData` (perspective projection, opaque and
additive splats, a dot-matrix post-process) and use it to study how a music-driven dot-matrix scene is put
together: a fixed-camera living room on a winter night, on a 40 s loop, where a musical score written as text
decides when every light comes on.

The second version (2026-12-12) is about structure rather than the last fps. Five mechanisms:

1. one file per object, with the point range of every object and part recorded (`scene.ranges`)
2. dynamic lighting from precomputed light channels, relit every frame
3. an event timetable derived from the score (`src/score/`)
4. bloom and film grain in the post-process
5. the same score played by a synthesized piano voice (a music-box voice is kept as an alternative), with the picture following the audio clock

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

On the page:

- **Status line** under the canvas: current note, phase (`runner` / `star` / `fire` / `fade`),
  `bulbs N/88 · fire x.x · snow N`.
- **Start music** plays the score. From then on the picture takes its time from the audio clock
  (`currentTime - outputLatency`); before that, or if audio is unavailable, it runs silently on
  `performance.now()`. The HUD says which clock is in use.
- **t slider / pin**: drag to pin the show at a time; `pin` freezes the current time; click `pinned` to let
  it run again. `https://localhost:30001/?t=12.5` opens the page pinned at 12.5 s.
- **HUD**: smoothed fps, frame time, point counts, pixel taps, and milliseconds per stage
  (`sim | relight | project | splat | bloom | tone | grain | dots | total`), plus how many of the 11 light
  channels were non-zero.
- `resolution` (128x72, 192x108, 256x144), `points` (0.25x to 4x; locked while the music plays, like the
  bench), `glow radius`, `bloom`, `grain`, `dots`
  (mask / arcs), `tone map` (lut / exact), and `bench 120 frames` (120 frames spread over the loop, rendered
  back to back; mean per stage and the slowest frame).
- **objects / parts / particles**: one button per tagged range; click to stop drawing it. A toggle only
  hides the points: the light and the shadows the object casts on everything else stay (they are
  precomputed into the other points).
- In the dev server only, `window.lab` is the engine (`lab.scene.ranges`, `lab.scene.timetable`,
  `lab.scene.show`, `lab.frame(t)`).

Where to start reading: `src/score/score.ts` (the tune), `src/scene/room.ts` (what is in the room),
`src/scene/layout.ts` (where it is). `NOTES.md` has the map of every file.

## Conclusion

Interim; the experiment is still in progress.

Conditions for the numbers: MacBook Air M2, Chrome 158, devicePixelRatio 2, AC power, Vite dev server (not
a production build), 60 Hz display, 2026-12-12. Default settings: 256x144, points 1x (83,838 opaque + 1,795
emissive), bloom and grain on, silent clock. The browser was driven by automation. The scene has changed
since (now 88,277 opaque + 2,019 emissive at 1x, 40 s loop) and these timings were not taken again.

- **60 fps held with a wide margin.** Free-running for 43 s (more than one loop, HUD sampled every 0.5 s,
  86 samples): fps 59.9-60.2, frame 6.5-7.8 ms. Back-to-back bench over the loop: 5.85 ms mean, 6.90 ms
  slowest frame.
- **Relight is cheap enough to do every frame, and it is the stage that follows the music.** 0.4 ms at the
  darkest point of the loop, 2.8 ms with all 11 channels lit (84 k points x 11 channels x 3 floats). Bench mean 1.6 ms. It is the
  second largest stage after splatting (2.7 ms bench, 2.8-4.0 ms live).
- **Bloom 0.9-1.2 ms, grain 0.10-0.17 ms** at 256x144 (0.27 ms and 0.03 ms at 128x72): both scale with the
  pixel count only.
- **Everything is a function of t.** Rendering t = 0 and the last instant of the loop gives light intensities
  that differ by less than 0.0001 and emissive colours by less than 0.0005 (checked for the 30 s loop of the
  first rework and again for the current 40 s loop); pinning any t draws that frame directly.
- **Tagging pays for itself twice**: the object toggles are a loop over a range in the projected buffer, and
  the cat's breathing and ear flick rewrite only the points of `cat.body` and `cat.earNear`.
- **The slow state of the first version is still there**: right after a page load the live loop once showed
  37.6 ms per frame (26 fps) with every stage about 5x its bench value, then 7.7 ms a minute later with no
  change to the page. See `NOTES.md`.

Not measured: the sync between sound and picture, the dropped-note counter under load, and all timings
after the later scene changes. The music itself (tune, piano voice, tempo) was listened to and accepted
by ear.

## Status

In progress. Runs, builds and lints cleanly; visuals checked in Chrome at several pinned times, the loop
seam numerically, the object toggles and all three resolutions. The changes made after that check (audio
robustness, locked controls while the music plays, score validation) were built and linted only. Later the
same day the scene was changed further (star flash and firework, bulbs lighting evenly, a carol as the
tune, a piano voice with reverb, a more detailed tree with baubles, a 40 s loop; see `NOTES.md`, "Changes
after the first rework"): the picture was spot-checked at pinned times, the audio was heard and accepted
by ear, but nothing was re-measured and the audio-to-picture sync was not measured. Open: the fireplace stands on the left of the back wall, not on a side wall (see `NOTES.md`, decisions);
production build, Safari and Firefox not measured.

The first version of this experiment (a "desk at night" scene, measured 2026-12-11 up to 1.7 M points) is
recorded in `NOTES.md` under "Previous scene (desk)"; none of its numbers describe the current scene.
