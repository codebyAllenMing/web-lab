# Notes

Working notes for experiment 0001. Written during the work, for whoever resumes it.

## Layout

```text
frontend/
  vite.config.ts            port 30001 (strictPort), HTTPS with infra/certs, no /api proxy
  src/
    App.tsx                 React shell: <canvas>, controls, HUD, bench button. Nothing else uses React.
    engine.ts               one frame = animate -> project -> splat -> tone map -> dots, timed per phase
    renderer/math.ts        PRNG (mulberry32), smoothstep, tiny vector helpers
    renderer/raster.ts      camera, projection, opaque + emissive splatting, tone mapping (typed arrays only)
    renderer/naive.ts       object-per-point variant of the opaque pass, only for the A/B measurement
    renderer/dotmatrix.ts   low-res ImageData -> round dots on the visible canvas ("mask" and "arcs")
    scene/builder.ts        surface samplers (quad, disc, tube, torus arc) -> opaque points, lighting baked
    scene/desk.ts           the "desk at night" scene, the time-pure particle functions, the camera path
```

## Setup decisions

- Scaffolded with `pnpm create vite frontend --template react-ts --no-interactive` (create-vite 9.4.0:
  Vite 8, React 19, TypeScript 7, oxlint instead of ESLint). `--no-interactive` is needed when no TTY.
- The scaffold's `tsconfig.app.json` sets `erasableSyntaxOnly`: no enums, no constructor parameter
  properties. String unions and plain fields are used instead.
- **No `/api` proxy**: this experiment has no backend. Only two of the "three frontend settings" apply
  (port 30001, HTTPS with the shared certificate).
- `vite.config.ts` reads the certificate only when `command === "serve"`, so `pnpm build` does not need
  `infra/certs/` to exist. The path is resolved from `import.meta.url` (three levels up from `frontend/`).
- **pnpm 11 `allowBuilds`**: not needed. `rm -rf node_modules && pnpm install` completes without
  `ERR_PNPM_IGNORED_BUILDS`, and no `pnpm-workspace.yaml` was created (none of the dependencies of this
  scaffold version has a build script).
- Scaffold demo assets, `App.css` and the scaffold `README.md` were deleted. Scaffold files that were kept
  untouched (`tsconfig*.json`, `.oxlintrc.json`, `index.html`, `public/favicon.svg`) still use the
  scaffold's 2-space style; files written here follow the repo `.editorconfig` (tabs).
- `StrictMode` was removed from `main.tsx`: its double-invoked effects would build the scene and start
  the render loop twice in dev.
- The scene is built once per engine: `createEngine` takes the initial scale, and `setScale` is a no-op
  when the scale is unchanged (an earlier version built the 1x scene three times at startup).

## Renderer decisions

### Occlusion: two kinds of points

- **Opaque points** (desk, wall, window frame, lamp, mug, notebook): per-pixel depth buffer
  (`Float32Array`, view-space z), nearest point wins and **replaces** the pixel colour.
  Why not purely additive: with additive surfaces the desk shows through the mug, and brightness depends
  on how many samples land in a pixel (far surfaces get brighter because they are denser on screen).
- **Emissive points** (steam, rain, droplets, dust in the light cone, glows): additive with a soft
  footprint, **depth-tested per tap against the opaque depth buffer, never writing depth**. So the wall
  hides the rain except through the window opening and the mullions cut the street-light glow, but
  emissive points never hide each other and need no sorting (addition is order independent).
- Consequence: opaque must be splatted before emissive. Nothing is sorted anywhere.
- Not handled: emissive points are not attenuated by anything semi-transparent, and there is no
  anti-aliasing on opaque edges (one colour per internal pixel).

### Footprints

- Opaque: square of `ceil(1.5 * spacing_px)` pixels (1 to 16), where `spacing` is the world-space
  sample spacing the sampler computed from `sqrt(area / n)`. Low point counts and high resolutions get
  bigger squares and still close the surface; high counts fall to 1 pixel. The colour
  (`base + lampOn * lamp`) is computed lazily, only for a point that wins at least one pixel.
- Emissive: round, weight `(1 - d^2 / r^2)^2`, evaluated at pixel centres with the sub-pixel position of
  the point, so slow particles fade between pixels instead of jumping. Minimum radius 1.2 px.
- **Energy conservation for small emissive points**: a point whose projected radius is below 1.2 px is
  drawn at 1.2 px and dimmed by `(radius / 1.2)^2`. Without it the image got darker as the internal
  resolution went up (a clamped point covers a smaller part of the screen), and each resolution would
  have needed its own intensity tuning. With it, the world-space radius is the brightness knob for
  rain, dust and droplets.

### Sampling surfaces

- First version: R2 low-discrepancy sequence in the surface's (u, v). Better than uniform random
  (uniform random leaves `e^-k` of the pixels empty at k points per pixel), but an R2 lattice is only
  even on a square domain. On a long thin domain (lamp shade unrolled 3:1, window bars 15:1) it left
  visible holes.
- Now: a grid whose cell counts follow the aspect ratio of the surface, each sample jittered inside its
  cell by the R2 fractions (`setGrid` / `sample` in `builder.ts`). The real count is `gridU * gridV`,
  so it can be slightly above the requested one. Discs still use plain R2 with a sqrt radius.
- Cones (`tube` with two radii): grid and spacing are sized for the widest ring, so the narrow end is
  slightly oversampled instead of the wide end having holes.

### Lighting is baked

Each opaque point stores two colours: `base` (ambient + cool window light) and `lamp` (warm spot light
with inverse-square falloff, one analytic shadow caster = the mug cylinder, plus self-emission for the
inside of the shade and its brass rim). At run time the colour is `base + lampOn(t) * lamp`, which is
what makes the "lamp turns on" intro free. The diffuse term is wrapped
(`(n.l + 0.4) / 1.4`): with a hard terminator two thirds of the mug facing the camera were flat grey.

### Time

- `animate(scene, t)` rewrites all emissive points from immutable per-particle seeds
  (`mulberry32(20261211)` into one `Float32Array`). No particle state survives a frame.
- `age = fract(phase * cycles + seed)` with `phase = (t % LOOP) / LOOP` and an **integer** `cycles` per
  particle. Every other time term is `sin(TAU * (phase * integer + ...))`. That is the whole loop-seam
  argument: at `t = LOOP` every term is back where it started. LOOP = 12 s.
  - steam: cycles 2, 3 or 4; the strand waves use `phase * 2` and `phase * 1`
  - rain: cycles 10 to 19; droplets 1 to 3; dust 1 to 3; far lights `2 + j`; lamp flicker 9
  - camera sway: 1 and 2
- The intro envelopes (`smoothstep` on absolute `t`: lamp 0.3-1.8 s, steam 2-4.5 s, rain 3.5-6.5 s) are
  deliberately **not** looped; they play once. "replay intro" resets the time origin.
- Additive brightness grows with particle count, so emissive intensity is multiplied by `1 / scale`.
  Without that the 64x setting is a white screen.

### Dot matrix and resolution

Internal resolution is selectable: 128x72, 192x108, 256x144 (default). The cell is a whole number of
device pixels, `round(896 * dpr / cols)`, so the canvas is 896 x 504 CSS px at 128 and 256 columns and
864 x 486 at 192 (devicePixelRatio 2). Changing the resolution creates a new engine (scene rebuilt,
clock kept).

- `mask`: `putImageData` on a canvas of the internal size -> one `drawImage` upscale with
  `imageSmoothingEnabled = false` and composite `copy` -> one `drawImage` of a pre-rendered disc mask with
  composite `destination-in`. Three calls per frame.
- `arcs`: one `fillStyle` string + `beginPath` + `arc` + `fill` per cell.

## Visual pass (second session)

Feedback on the first version at 128x72: blurry, mug hard to recognise, steam nearly invisible, soft
outlines. Changes, all still a pure function of `t`:

- Default resolution 256x144 (128x72 and 192x108 stay selectable). This did most of the work.
- Mug: radius 0.11 -> 0.16, height 0.20 -> 0.27, moved towards the camera, pale enamel instead of dark
  red (the warm lamp turned a saturated glaze into mud), a bright rim torus, a bigger handle on the lamp
  side, darker tea.
- Lamp: moved forward so it lights the camera-facing side of the mug; thicker brass arm with an elbow
  joint, brighter enamel shade, glowing brass ring around the opening, softer and wider light pool
  (spot `smoothstep(0.1, 0.85)`, larger falloff constant).
- Steam: 4,000 particles per 1x in three sine-ribbon strands that travel upwards, taller rise, lit warm
  by the lamp and cool by the window.
- Rain: 700 drops per 1x, each 8 samples along its velocity with a fading tail (5,600 points), so a
  drop is a streak. Street light: bright core + halo + wide haze, placed in the upper-left pane.
- Window frame dark against the lit rain; camera a little wider (fov 44) with less sway.

## Measurements

MacBook Air M2, macOS, Chrome 158, devicePixelRatio 2, AC power, **Vite dev server** (not a
production build), 2026-12-11, taken **after** the visual pass on the final scene. All settings default
(glow 1x, mask, typed, lut) unless a table says otherwise.

- **Bench** = the page's "bench 120 frames" button: 20 warm-up + 120 frames rendered back to back,
  mean per phase. Every bench row below was run right after a calibration loop (`sqrt` summed 2e7
  times; 17.4-18.2 ms from 4x up, 19-23 ms at the lighter settings), and its first-20 and last-20 frame
  means agree within 1.5 % except where noted.
- **Live** = the smoothed HUD after 5.5 s at that setting, in the requestAnimationFrame loop.
- `sim` is `animate()`, `project` is projection into the scratch buffer, `splat` is clear + both
  splat passes, `tone` is the tone map into `ImageData`, `dots` is `putImageData` + the canvas calls.
- Display is 60 Hz, so live fps is capped at 60.

### 256x144 (default)

| scale | points | taps/point | bench sim | project | splat | tone | dots | bench total ms | ns/point | live ms | live fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.25x | 13,491 | 21.5 | 0.10 | 0.05 | 1.02 | 0.18 | 0.02 | 1.37 | 102 | 3.83 | 60.0 |
| 1x | 53,436 | 9.8 | 0.38 | 0.22 | 2.39 | 0.17 | 0.01 | 3.16 | 59 | 5.09 | 60.0 |
| 2x | 106,705 | 7.4 | 0.76 | 0.42 | 4.08 | 0.17 | 0.01 | 5.45 | 51 | 7.32 | 60.0 |
| 4x | 212,734 | 6.2 | 1.54 | 0.83 | 7.34 | 0.16 | 0.02 | 9.88 | 46 | 10.05 | 60.0 |
| 6x | 318,941 | 5.9 | 2.32 | 1.23 | 10.73 | 0.16 | 0.02 | 14.47 | 45 | 14.22 | 60.0 |
| 8x | 425,798 | 5.7 | 3.08 | 1.66 | 14.09 | 0.17 | 0.02 | 19.02 | 45 | 18.96 | 51.8 |
| 12x | 636,971 | 5.3 | 4.63 | 2.49 | 20.17 | 0.17 | 0.03 | 27.49 | 43 | 27.21 | 36.8 |
| 16x | 848,123 | 5.3 | 6.19 | 3.32 | 26.62 | 0.17 | 0.03 | 36.32 | 43 | 35.97 | 27.6 |
| 24x | 1,273,371 | 5.2 | 9.28 | 4.98 | 39.48 | 0.17 | 0.04 | 53.96 | 42 | 53.38 | 18.7 |
| 32x | 1,697,079 | 5.2 | 12.36 | 6.65 | 52.33 | 0.16 | 0.05 | 71.54 | 42 | 70.29 | 14.1 |

### 128x72

| scale | points | taps/point | bench sim | project | splat | tone | dots | bench total ms | ns/point | live ms | live fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1x | 53,436 | 3.2 | 0.39 | 0.23 | 1.26 | 0.05 | 0.01 | 1.93 | 36 | 4.68 | 60.0 |
| 4x | 212,734 | 2.3 | 1.56 | 0.83 | 4.26 | 0.04 | 0.01 | 6.71 | 32 | 8.07 | 60.0 |
| 8x | 425,798 | 2.2 | 3.11 | 1.67 | 8.31 | 0.05 | 0.02 | 13.15 | 31 | 12.92 | 60.0 |
| 12x | 636,971 | 2.2 | 4.65 | 2.49 | 12.29 | 0.05 | 0.03 | 19.51 | 31 | 19.61 | 50.0 |
| 16x | 848,123 | 2.2 | 6.19 | 3.33 | 16.23 | 0.04 | 0.02 | 25.81 | 30 | 26.03 | 38.7 |
| 24x | 1,273,371 | 2.1 | 9.27 | 5.00 | 24.12 | 0.05 | 0.03 | 38.46 | 30 | 38.33 | 26.2 |
| 32x | 1,697,079 | 2.1 | 12.37 | 6.64 | 31.72 | 0.05 | 0.03 | 50.80 | 30 | 50.35 | 19.9 |

192x108 was not measured.

Reading the tables:

- `sim` and `project` do not depend on the resolution (7.3 ns and 3.9 ns per point). Only `splat`
  does: 31 ns per point at 256x144 against 19 ns at 128x72 at high counts, because the same world-space
  footprint covers more pixels (5.2 against 2.1 taps per point).
- Cost per point is only flat at high counts: 42-46 ns from 212,734 points up at 256x144 and 30-32 ns
  from 212,734 up at 128x72. Below that the footprints are large (opaque squares grow to close the
  surface, 9.8 taps per point at 1x and 21.5 at 0.25x for 256x144) and the fixed per-frame work
  (clear, tone map) shows.
- Live and bench frame times agree within 2 % from 6x up at 256x144 and from 8x up at 128x72. Below
  that the live loop reports more than the bench (see the slow-state section).
- What held 60.0 fps live: up to 318,941 points at 256x144 (14.2 ms) and up to 425,798 at 128x72
  (12.9 ms). The next settings measured did not: 425,798 at 256x144 ran at 51.8 fps and 636,971 at
  128x72 at 50.0 fps. The edge was not bracketed more finely; from the bench cost per point a 16.7 ms
  frame is about 370,000 points at 256x144 and about 540,000 at 128x72 (estimates, not measured).
- 30 fps: 636,971 points ran at 36.8 fps at 256x144 and 848,123 at 27.6 fps; at 128x72, 848,123 ran at
  38.7 fps and 1,273,371 at 26.2 fps. Estimated 33.3 ms points: about 780,000 and about 1,100,000.

### A/B at 256x144, 4x (212,734 points), bench, ms per frame

| change | phase | baseline | changed | total baseline -> changed |
| --- | --- | --- | --- | --- |
| opaque pass: typed arrays -> one object per point + per-frame `map()` | project | 0.84 | 3.52 | 10.20 -> 12.99 |
| (same) | splat | 7.62 | 7.70 | |
| tone map: LUT -> exact `exp` + `pow` per channel (36,864 px) | tone | 0.17 | 2.34 | 10.20 -> 12.38 |
| dots: mask -> arcs (36,864 arcs) | dots | 0.01 | 10.86 | 10.19 -> 21.09 |
| glow radius 1x -> 0.5x (1,319,139 -> 551,949 taps) | splat | 7.62 | 4.49 | 10.19 -> 7.08 |
| glow radius 1x -> 2x (1,319,139 -> 4,321,644 taps) | splat | 7.62 | 18.98 | 10.19 -> 21.58 |

- Objects: the `project` phase is 4.2x slower (0.84 -> 3.52 ms). That phase also contains the emissive
  projection, which stays on typed arrays in both runs, so the opaque projection alone slowed down by
  more than 4.2x; it was not timed separately. The object run was also the only one whose first-20 and
  last-20 means differed (12.64 against 13.26 ms), probably garbage collection.
- Glow radius gives a splat cost model. The two steps give slightly different fits: 4.1 and 3.8 ns per
  extra tap, and 10.5 and 12.4 ns per point of fixed cost. So about 4 ns per tap and 10-12 ns per point.
- These bench runs gave 10.2 ms for the baseline against 9.88 ms in the sweep table a few minutes
  earlier: run-to-run drift of about 3 %.

### First session (previous scene, 128x72 only)

Kept only as a cross-check; the scene had fewer points per 1x (42,642) and smaller footprints:
about 33-36 ns per point from 170,542 points up, 341,069 points held 60.0 fps (11.5 ms),
511,596 ran at 56.5-57.9 fps (17.3 ms), 1,023,174 at 29.6 fps (33.7 ms).

## Pitfalls

### Slow state: the HUD frame time can be several times the bench (cause not confirmed)

The same code on the same page ran at clearly different speeds, with **every phase scaled by about
the same factor** (including the tone map, which does not depend on the scene).

Observed in the first session (previous scene, 128x72):

- Light load: live loop at 1x reported 11.3 ms per frame, a bench of the same frames 1.8 ms (6x).
  A few minutes later the same live setting read 5.7 ms. Live at 4x (7.8 ms) was *cheaper* than live
  at 1x (11.3 ms) in the same session.
- Benches that started right after a period of light live load were sometimes slow for their whole
  duration, first-20 and last-20 alike (1x: 9.25 ms and 11.14 ms instead of 1.8 ms). So "first-20 and
  last-20 agree" does not prove the fast state; the calibration loop next to the bench does.
- **Heavy load too, once**: 12x (511,596 points) ran at 102 ms per frame, 9.6 fps, for a whole live
  period and the bench that followed (first-20 94.8, last-20 102.1 ms). Three later readings of the same
  setting were 17.3 ms (57 fps).
- A pure-JS calibration loop took 17.5-18 ms in the fast state and 25-33 ms when it was the first thing
  run after an idle wait.

Observed in the second session (final scene), 17 live readings and 26 benches:

- Light load again: live 3.83 ms against bench 1.37 ms at 0.25x (2.8x), 5.09 against 3.16 at 1x,
  7.32 against 5.45 at 2x (256x144); 4.68 against 1.93 at 1x and 8.07 against 6.71 at 4x (128x72).
  The calibration loop next to those benches was also slower (19-23 ms instead of 17.4-18.2 ms).
- No slow state under heavy load this time: every live reading from 6x up matched its bench within 2 %.

Hypotheses, **none verified** (no `powermetrics` without sudo):

1. The renderer main thread sits on an efficiency core and/or at a low frequency while its load is
   light, and is promoted under sustained load. Fits the light-load cases. Does **not** explain the
   slow 12x run or the benches that stayed slow for over a second.
2. Chrome lowered the renderer's priority because its window was not frontmost: the browser was driven
   by automation in a separate window while another experiment's tabs were open and the user worked in
   another application. Not ruled out, and it would explain a slow state under heavy load.

What to do about it: do not multiply the HUD's ms at a light setting to predict a heavy one. Use the
bench, run it more than once, and compare with a known-good number (or a calibration loop); for "does
it hold 60 fps" read the fps at that setting, several times.

### Others

- **Z-fighting between point sets**: the glowing inside of the lamp shade was 0.01 world units inside
  the outer shell and won single pixels through it (bright speckles on the dark shade). A splat writes
  the point's own depth to every pixel of its footprint, so two nearly coincident surfaces cannot be
  ordered reliably. Fix: keep them apart by clearly more than one pixel of depth slope (now 0.02-0.025
  and the inside starts further down the cone).
- Camera sway showed the end of the wall and the desk as a black bar at the screen edge once the
  field of view got wider. The wall and desk now extend well past the frustum.
- `performance.now()` is rounded to 0.1 ms in Chrome (page is not cross-origin isolated), so phases
  around 0.01-0.05 ms are only meaningful as averages over many frames.
- The `dots` time for `mask` is only the cost of issuing the canvas calls. Rasterisation happens off the
  main thread (GPU process) and is invisible to `performance.now()`; the only evidence that it is cheap
  is that the fps stays at 60.
- Exact tone mapping (`Math.exp` + `Math.pow`) scales with the pixel count: 2.3 ms at 256x144. The LUT
  index is `sqrt(x / (1 + x))`: it maps [0, inf) to [0, 1) and gives the dark end, where gamma is
  steepest, most of the 4,096 entries.
- A few dozen bright emissive points can saturate a whole region because the minimum footprint covers
  4-9 pixels; small counts still need the `1 / scale` factor and a low intensity.
- A light, low-contrast window frame disappears behind rain; a dark frame against the lit rain reads as
  a window immediately.
- Two control groups have a button labelled `1x` (points and glow radius). Each group has a
  `data-choice="<label>"` attribute so automation can address them unambiguously.

## Open questions

- At 1x the lamp's light cone reads as rows of separate sparkles rather than a beam. It is the dust
  itself: 1,500 motes per 1x, each drawn at the 1.2 px minimum footprint, are too sparse to merge
  (at 16x the cone is smooth). A larger world radius or more motes would fix it but changes taps or
  point counts, so it was left alone after the measurements. Whether the motes also line up more than
  chance would explain was not investigated.
- What exactly is the slow state (E-cores, frequency scaling, Chrome process priority)? Needs
  `sudo powermetrics --samplers cpu_power` while switching settings, with the tab frontmost.
- The 60 fps and 30 fps edges are bracketed coarsely (see "Reading the tables"); a finer point scale
  would pin them down.
- Fusing `project` and `splat` into one loop would save the scratch-buffer round trip (4 floats written
  and read per point). Not tried; they were kept separate so the phases could be timed.
- `sim` is 16-24 % of the frame because every dust and steam particle calls 6-7 trig functions.
  A sine table or cheaper motion would cut it; not tried.
- Only Chrome was measured. Safari and Firefox were not opened. 192x108 was looked at but not measured.
- The loop seam at t = 12 s and the intro were checked by construction (see "Time") and by still
  frames after the intro, not by watching the seam frame by frame.
- Production build (`pnpm build` + `pnpm preview`) was not measured.

## References

- R2 low-discrepancy sequence: <https://extremelearning.com.au/unreasonable-effectiveness-of-quasirandom-sequences/>
- `performance.now()` resolution: <https://developer.mozilla.org/en-US/docs/Web/API/Performance/now#security_requirements>
- Canvas compositing modes (`copy`, `destination-in`): <https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation>
