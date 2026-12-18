# Notes: sand-art

Stage 1: the lightbox and the sand, one gesture (fingertip). Stage 2: palm, side of the hand, sprinkle, touch and
mouse mapping, the hand's silhouette (section "Stage 2" below). Written for whoever starts stage 3.

## Where things are

```text
frontend/src/sand/strokes.ts    StrokeEvent (the input as data), gestures, width ranges, plate size (400 x 250 mm)
frontend/src/sand/sim.ts        SandSim: height field, fixed steps, stamps, sprinkle, slumping, mass read-back
frontend/src/sand/shaders.ts    all GLSL (init, stamp passes, sprinkle, slump, reduction, lightbox + hand)
frontend/src/sand/input.ts      GestureInput: pointer, touch, wheel, keys -> StrokeEvents; the hand's state
frontend/src/sand/hand.ts       HandPose -> capsules (the silhouette), the shoulder, reach angle
frontend/src/sand/lightbox.ts   the look (k, sigma, grain, exposure), the plate rectangle, the hand uniforms
frontend/src/sand/stage.ts      renderer, clock, frame loop, hand pose from the input, benchmarks
frontend/src/Components/DevPanel.tsx
frontend/scripts/               headless Chrome over CDP (cdp.mjs is the shared part): shots, gestures, mass,
                                replay, baseline, bench
```

`window.__lab` (App.tsx) is the scripting surface: `pause`, `reset(seed)`, `play(events, settle)`, `log()`,
`mass()`, `massExact()`, `sprinkled()`, `fixedQ`, `bench`, `throughput`, `setGrid`, `setDpr`, `look`, `settings()`,
`plate()`, `setWidth(gesture, mm)`, `widths()`, `setHand(pose | null)`, `hand()`.
`?grid=1024|1536|2048&dpr=1|2&clean=1` (clean hides the panel).

## Model and decisions

**Units.** Plate 400 x 250 mm; heights are sand thickness in mm. Base layer 0.5 mm with 10 % unevenness at 13 to
70 mm and 9 % mottling at 1 to 5 mm (both far below the angle of repose, so they never slump). A 1 mm base made the
ridges twice as tall and their slopes (slumped to the angle of repose) twice as wide: edges looked blurred. With
0.5 mm and k = 7/mm the base looks the same and the cuts are crisp.

**Input is data, steps are fixed.** Pointer handlers only make `StrokeEvent`s `{t, stroke, phase, gesture, x, y,
width, pressure}` (plate mm, sim seconds) and `feed` them. The simulation clamps x and y to the plate as it consumes
them (stage 2; see "Pitfalls"). The simulation runs 120 steps per second; step n consumes
the events with `t <= (n + 1) / 120`. Nothing reads the frame rate or `performance.now()` inside the simulation.
`feed` moves an event that arrives too late (t at or before the last simulated step) to just after it, and `log`
keeps every event as consumed, so the log is an exact record. `reset` sets time, step and stamp counters to 0.
Replay check (`scripts/replay.mjs`): three strokes drawn with real mouse events through CDP on the live clock, then
the log fed into a reset, paused simulation: same total and same position-weighted checksum ("IDENTICAL"), and the
checksum differs from the untouched layer. Exactness holds on one machine and GPU; float maths on another GPU may
differ (not tested).

**Stamps along the path at fixed spacing**, not one per event or per step: a stroke's path (polyline of its event
points) is walked and a capsule stamp is placed every `width / 8` mm. The result does not depend on how often the
pointer reports (60 or 120 Hz, coalesced events) or on the step rate. Each stamp removes a share chosen so that the
~2R / spacing stamps covering the centre line together clear `clean` (0.99 slow, 0.65 fast). Speed is smoothed
over 40 ms inside the simulation (raw per-step speed jitters because events and steps do not line up).

**One stamp (GPU, three passes; as rebuilt in stage 2):**

1. amount: each cell inside the capsule gives up `m = h * share` (soft, ragged rim; a fixed 0.35 mm pattern of
   spots that keep most of their sand, 3 % slow to 22 % fast: grains left in the cut). Written to a texture,
   scissored to the stamp's source box.
2. remove: `-m` blended additively into the heights, in place, scissored to the box (stage 1: `h - m` into the
   other half of a ping-pong pair, a full-window pass).
3. deposit: one `gl.POINTS` draw, one 2 x 2 point per source cell (stage 1: four 1-pixel points), additive blending
   into the float target: `m` lands beyond the contact edge (perpendicular to the segment, radial at the caps),
   sand from the centre furthest, density falling linearly outward (a ridge highest at the cut), plus jitter,
   tangential scatter and a "fling" share for fast strokes. The fragment shader splits it bilinearly over the four
   cells around the landing spot. Cells with `m = 0` skip before any hashing.
Pushing radially at the leading cap carries a little heap forward that the next stamps push sideways, like a
plough; no special code.

**Slumping**: thresholded flux between each cell and its 8 neighbours: a pair exchanges `rate x (|dh| - tan(repose)
x distance)` when positive. 2 iterations per step, repose 45° by default (tunable). Rates sum to 0.75, so no cell
goes negative. It is subtle as asked: it trims ridge tops and cut walls steeper than 45° and stops.

**Mass is conserved exactly (fixed point in float32).** Every height and every amount moved is a whole multiple of 2^-15
mm (stage 1: 2^-19), and values stay below 512 mm (stage 1: 32 mm), so additions and subtractions are exact in float32
whatever the order (also the order of blending). `qz()` rounds every amount; the pair flux is rounded from `|dh|`, so it
stays exactly antisymmetric. The deposit splits `m` into four fixed-point parts that add up to `m` exactly. The amount
is written to a texture once and read by both the removal and the deposit.

**Work windows.** A step collects its stamps as data, then runs them in a work texture loaded from the field
(512 x 512, or 1024 x 1024 for a stamp that does not fit, allocated on first use), and stores the touched cells back
once (scissor). A stamp larger than 1024 cells runs on the field itself (in place, no load or store).

**Rendering** (`lightboxFragment`): backlight (warm, 1 - 0.32 r^2 falloff, darker within 14 mm of the plate edge)
x `exp(-k x sigma_rgb x thickness)`, sigma = (0.6, 1, 1.8) so thin sand glows amber and thick goes brown to black.
Thickness is broken into grains: a lattice of grain sites (0.18 mm, rotated against the grid), each holding
`floor(n + u)` grains for `n = h / grain size` layers on average (randomised rounding, mean n), blended into blobs,
two lattices. Thin sand becomes scattered single grains on clear glass; thick sand is softened (light diffuses
through it: the grain term fades as 1.6 / (n + 0.6)). Everything is a function of the plate position and the
height, so grain never swims; where sand moves, grains appear and vanish in place. A little room light on the top
of the sand (with the height field's normal) keeps ridges from flat black; tone curve `1 - exp(-x exposure)`,
sRGB, static triangular dither of one 8-bit step. Height is sampled bilinearly from the R32F field with `texelFetch`
(no reliance on float linear filtering).

## Measurements

### Mass conservation

`node scripts/mass.mjs` (500 random strokes: lines and curves anywhere, edges included, 40 to 940 mm/s, widths 4 to
20 mm, pointer rates 60 to 120 Hz; 41,278 steps, 80,940 stamps). Reference total: the field copied to RGBA32F, read
back whole and summed in double (exact for fixed-point values). App total: a GPU reduction (4x4 sums per pass,
RGBA32F, down to 8 x 5), read back and summed in double. Results with the stage 2 code (`out/mass.txt`):

| grid | total (mm x cells) | drift after 500 strokes | reduction vs. exact |
|---|---|---|---|
| 1024 x 640 | 323,070.99 | **0** (every 100 strokes: 0) | ±0.012 (float32 sums of 16) |
| 2048 x 1280 | 1,292,283.99 | **0** (every 100 strokes: 0) | ±0.02 |

Stage 1 had 1 to 8 stray fixed-point steps at 2048 (found and removed in stage 2: sand piled into the edge cells
beyond 32 mm, see "Stage 2"). No cell goes below 0, every cell stays a whole multiple of the fixed-point step.
Mixed gestures: see "Stage 2".

The road there, worth knowing:

- First version (plain float32): +4e-6 relative at 1024, +1e-5 at 2048 after 500 strokes, steadily positive.
  Split by script: stamps 2e-10, slumping 1.35e-7 in 20 s. Cause: a flux smaller than half an ulp of the higher
  cell vanished from it but arrived in the lower cell, whose ulp is finer. Fixed point removed it (0 in 20 s).
- With fixed point the stamps lost 2.8e-7: the bilinear split's remainder went to the upper-right corner, which at
  `tc == gridSize - 1` is off the grid. Clamp to `gridSize - 1.001`.
- At 2048 a handful of whole fixed-point steps still appeared or vanished. Stage 2 found the cause: sand sent past
  the plate's edge was clamped onto the edge cells, and a corner cell reached 150 mm (34 mm with slumping), above
  the 32 mm where 2^-19 steps stop being exact. Now mirrored off the frame.

### GPU cost

Measured in headless Chrome (ANGLE Metal, Apple M2, fanless MacBook Air) after a rest, all options interleaved in
one round, two rounds: `node scripts/bench.mjs`. A frame = the simulation advanced by 1/60 s (two steps, with or
without a stroke at 250 mm/s), the lightbox drawn, then a 1-pixel `readPixels` so the GPU has finished. 400 frames
after 60 warm-up frames. Viewport 1600 x 1000 CSS px. `performance.now()` resolution is 0.1 ms here.

Final run (`out/bench.txt`), median / p95 per frame in ms. Round 1 started after a rest; round 2 followed straight
on and is throttled (the same work took up to 3x longer, and the throughput below doubled in the same run), which
is the fanless M2 after about half an hour of on-and-off GPU tests. Round 1 is the number to use. (Stage 1 code;
stage 2 measurements are in "Stage 2".)

| grid | DPR (canvas px) | idle, round 1 | stroke, round 1 | idle, round 2 | stroke, round 2 |
| --- | --- | --- | --- | --- | --- |
| 1024 x 640 | 1 (1600 x 1000) | 1.5 / 2.4 | 2.1 / 2.7 | 4.0 / 11.3 | 8.2 / 15.8 |
| 1024 x 640 | 2 (3200 x 2000) | 6.3 / 10.5 | 4.1 / 6.3 | 8.3 / 14.3 | 9.3 / 15.8 |
| 2048 x 1280 | 1 (1600 x 1000) | 3.1 / 8.1 | 3.7 / 4.0 | 7.4 / 14.0 | 11.2 / 17.1 |
| 2048 x 1280 | 2 (3200 x 2000) | 6.8 / 12.7 | 5.8 / 15.1 | 9.6 / 14.8 | 15.1 / 18.8 |

Draw only (slumping off, no strokes), earlier rested runs: 1.0 to 1.2 ms at DPR 1, 2.9 to 3.1 ms at DPR 2.

Throughput (600 units submitted back to back, one read-back at the end, so no wait per unit):

| unit | 1024 x 640 | 2048 x 1280 |
| --- | --- | --- |
| idle step (2 slump passes) | 0.04 to 0.06 ms | 0.19 ms |
| stroke step, 250 mm/s (1.85 stamps + 2 slump passes) | 0.33 ms | 0.94 ms |
| stroke step, slumping off | 0.20 ms | 0.21 ms |

Rested runs, three of them agreeing within 10 %. In the throttled round they doubled to tripled (1.07 and 2.5 ms
for a stroke step).

Reading: rested, every median fits a 60 Hz frame with room (at most 6.8 ms), but p95 reaches 15 ms at 2048 and DPR 2,
and once throttled the 2048 / DPR 2 stroke frame is 15 ms at the median. For a long performance on this machine, 1024 or
DPR 1.5 is the safer default; decide in stage 5 with the full piece running. The back-to-back frame times vary a lot
between rounds and between idle and stroke (an idle frame was sometimes slower than a stroke frame): the GPU's clock
follows the load, and a 1-pixel read-back after a small amount of work catches it low. The throughput numbers are
steadier and show the real split: the lightbox draw is about 1 ms at DPR 1 and 3 ms at DPR 2 (draw-only bench), an idle
step 0.06 ms at 1024 and 0.19 ms at 2048 (two full-grid slump passes), a stroke step 0.33 ms at 1024 and 0.94 ms at
2048. The "draw" throughput numbers (0.01 to 0.04 ms) are not credible (1.6 Mpx in 10 µs): repeated identical draws to
the canvas without a read-back in between are probably not all executed; use the draw-only bench instead.

Unexplained: with slumping switched off a stroke step costs 0.2 ms at both grid sizes, and an idle step 0.19 ms at
2048, but together 0.94 ms, not 0.4. The work-window version (one load and one store per step instead of four
full-size passes per stamp) was meant to fix a suspected cost of render passes into full-size targets on a
tile-based GPU; it measured the same (0.93 to 1.03 ms before, 0.94 after). A variant that merged the window into
the first slump pass (no store pass; the slump shader reads the window where it overlaps) was slower: the extra
branch per fetch made every idle step cost 0.275 ms instead of 0.19. Removed.

**Grid choice: 2048 x 1280** by default (0.195 mm per cell, about the size of a grain; at DPR 2 on a 1600-wide view
a pixel is 0.125 mm, so a 1024 grid is magnified 3x and its cut edges are softer). 1024 is about 3x cheaper in
simulation and looks nearly the same at DPR 1 (compare `1024-*.png` and `2048-*.png`). Both are in the panel.

### Looks (screenshots)

`node scripts/shots.mjs --grid 2048` (and `--grid 1024`) plays a fixed sequence into the paused simulation and saves
to `frontend/out/shots/` (git-ignored): `<grid>-full.png` (1600 x 1000 at DPR 1) and 480 x 300 crops at 100 %
(one device pixel per image pixel) at DPR 1 and 2: `crossing`, `curve`, `circle`, `widths`.
The sequence: horizontal lines at 50, 250 and 900 mm/s, a vertical crossing them at 120, a fast diagonal (400)
crossing everything, a sine curve (150), a circle (300), a fast wave (700), a press, and a 5 mm and a 16 mm line.

Judgement after iterating: it reads as sand on a lightbox. Slow lines are clean and bright with a few stray grains
and a thin dark ridge on each side; fast lines are shallower, speckled, and their ridges are lower and frayed; a
line drawn across an earlier one dumps its ridge into it (the crossing reads right). Weak points: the dark ridge is
uniform along a line (real ridges vary more); the 16 mm line looks a bit like a scoop in clay; the base layer's
texture is a fine, even noise at DPR 1 (pixels are bigger than grains there).

Iterations that mattered: (1) the first look was a pale tan with an embossed, plastic look: base too thin
optically, ridges barely visible, room light with a strong relief; (2) k up and exposure up, room light down to
0.015, surround near black; (3) thinner base (0.5 mm) for crisp edges; (4) grain softened in thick sand
(otherwise every pixel at the base flickered between 4 and 5 grain layers: salt-and-pepper); (5) spots that keep
their sand, ragged rims and a slightly breathing contact width for a hand-made line; (6) sigma (0.6, 1, 1.8) chosen
from three side by side (0.72/1/1.55 muddy, 0.5/1/2.1 too orange).

## Stage 2: gestures and the hand

### Moving sand with a big contact

The stage 1 open question: an 80 mm palm at 2048 is a 410 x 410 cell box, 670k deposit points per stamp. Decision:
keep the scatter (remove a share, land it beyond the edge) for every gesture, and make its cost follow the sand
that actually moves instead of the box:

- one 2 x 2 point per source cell instead of four 1-pixel points (the fragment shader picks its quarter of the
  bilinear split from `gl_FragCoord`), and cells with `m = 0` skip before any hashing (under a palm most cells have
  been cleared by earlier stamps);
- amount and removal scissored to the stamp's box, the removal blended in place (`-m`, additive; exact in fixed
  point), so no ping-pong copy of the whole window per stamp; that also made a 1024 window cheap enough to add.

Advecting the field under a velocity field (donor cell) was the alternative; it was not tried: at 250 mm/s a hand
moves 10 cells a step at 2048, so a stable explicit scheme needs dozens of full-window passes per step, and the
sand under the hand would need special treatment anyway (it moves with the hand, it is not pulled behind it).

Contact shapes in one shader (`uMode`):

- **fingertip** (0): unchanged from stage 1 (capsule, ridge profile).
- **palm** (1): a disc at the stamp's end point. Each cell's sand is pushed forward (the smoothed direction of
  motion), bent outward by its lateral position (`n = normalize(t + side x 1.3 lateral / R)`), and lands just beyond
  where that ray leaves the disc: a bow wave in front that rides along and spills round the sides into soft mounds.
  Soft rim from 0.45 R, skin streaks along the path (`uStreak`, bands of 0.9 mm across the path, fixed per stroke),
  clears 95 % slow to 70 % fast, never to the glass.
- **side** (2): a blade across the path, `width` long and 7 mm thick, swept from the last stamp to this one. Its
  face takes everything it sweeps in one stamp and puts it in a band ahead (a wall that rides along and grows); its
  ends push sand round them (radial); cells behind it are not touched.
- **sprinkle**: not a stamp. Grains (0.004 mm³ each, a fixed-point mass computed on the CPU) fall around the path
  the pinch moved in the step, Gaussian with sigma = width / 4, at 40 mm³/s x pressure. The simulation adds grains x
  mass to an integer counter: `sprinkled()` is exact, so the check is `total == reset total + sprinkled`.

Iterations that mattered (`out/gestures/`):

1. First palm (capsule, ridge profile as the fingertip, spread 0.14 R): a chain of rings (each stamp's ridge left in
   the next stamp's rim) and sand thrown 40 mm sideways from the middle of the path. Forward push instead.
2. First side push (a share per stamp, like the fingertip): the swept area stayed covered, darker than before: at
   every stamp part of the wall stayed behind, and the blade's rounded back pushed it backward. One stamp clears the
   face's path now (`remove = clean / 0.7`, clamped), and nothing behind the blade moves.
3. Forward-pushing palm with spacing width / 8: rings again, from the bands it leaves in front. Spacing width / 16,
   band 1.6 to 2.4 spacings wide (bands of successive stamps overlap), triangular instead of even distribution in the
   band, and coverage counting rim stamps as half (otherwise the palm cleared far less than `clean`).

### Walls, the frame and fixed point

The mixed-gesture mass test found four ways to break exact conservation, each a real behaviour problem as well:

- **The wall's band.** A wall carried in a fixed 1.6 mm band stood 44 mm high inside a step before slumping spread
  it (2^-19 steps are exact below 32 mm). The band is now `spread + m` wide (a taller column carried lands over a
  wider band, roughly a 45-degree front), capped at 3.5 spreads (the reach).
- **The frame.** A wall pushed against the frame was mirrored back into the shrinking gap between blade and frame:
  over 100 mm. Sand of a blade that would land off the plate, and a column taller than the hand (25 mm), now spills
  back over the hand (lands behind the blade).
- **Headroom.** Even so, a wall pushed along the frame by a 115 mm blade stood 134 mm for a moment inside a step.
  The fixed-point step went from 2^-19 to 2^-15 mm (3e-5 mm, still far below a grain), exact below 512 mm.
- **Off-plate contacts.** A scripted sprinkle centred 0.5 mm off the plate lost mirrored grains outside its window.
  The simulation clamps every event's position to the plate as it consumes it.

After these, `node scripts/mass.mjs --gestures` (500 random strokes, fingertip, palm 30 to 130 mm, side 30 to
130 mm, sprinkle holds and pours 6 to 36 mm; 58,830 steps, 64,281 stamps; `out/mass-gestures.txt`): drift **0**
fixed-point steps after every 100 strokes at 1024 and 2048, min 0, max 16 to 17 mm (sprinkled heaps and walls,
slumped), sprinkled 61,075 (1024) and 244,302 (2048) mm x cells.

### Input

`input.ts` turns pointer events into StrokeEvents; nothing else changed in the contract.

| input | gesture | width |
|---|---|---|
| mouse left drag | fingertip | panel / wheel |
| mouse left held still 0.45 s (within 1.5 mm) | sprinkle; the pinch then follows the pointer | wheel |
| right button, or Shift + left | palm | wheel (Shift + wheel when hovering) |
| middle button, or Alt + left | side | wheel (Alt + wheel when hovering) |
| touch, one finger | fingertip; held still 0.45 s: sprinkle | panel |
| touch, two fingers | palm: centre = midpoint, width = their distance (30 to 130 mm) | the fingers |
| touch, three fingers | side: centre = centroid, length = the widest pair | the fingers |

- A press is undecided until it moves 1.5 mm (fingertip) or is held (sprinkle); nothing is fed before. A tap is a
  fingertip dimple.
- A second finger ends what the first did and starts a palm; a third ends the palm and starts a side push (so
  landing three fingers makes a short palm with no movement first: no stamps). A touch stroke ends when any of its
  fingers lifts; nothing new starts until all are lifted.
- The side of the hand has no button in the brief; middle button / Alt and three fingers are my choice.
- The blade lies across the smoothed direction of motion (smoothed over about 5 mm of path, so it does not swivel
  with pointer jitter). It is data the simulation derives, not part of the event.
- The wheel changes the width of the stroke in progress (it takes effect at once: a move event at the same spot),
  or of the gesture the modifier keys select.

`node scripts/replay.mjs` drives all of these with real CDP input (left, right, middle, Shift, Alt, wheel, held
press, one to three touch points via `Input.dispatchTouchEvent` after `Emulation.setTouchEmulationEnabled`):
12 strokes (3 fingertip, 4 palm, 3 side, 2 sprinkle; the wheel widened a palm from 80 to 116 mm, two fingers spread
from 50 to 72 mm), replayed from the log: **IDENTICAL** at 1024 and 2048, and the total is the reset total plus the
sprinkled sand exactly (`out/replay.txt`).

### The hand's silhouette

`hand.ts`: a pose (gesture, contact point, width, direction of the fingers, thumb side, down or lifted) becomes up
to 10 capsules on the plate; the lightbox shader draws their smooth union (smooth-min, 6 mm) before the tone curve.
Seen from above, the hand is between the light and the viewer: its back gets only the room light (dark brown,
lighter where thicker), and where it is thin, light scattering through the flesh gives a red rim. Touching: a 0.6 mm
edge; lifted: 1.6 mm (out of focus). The arm comes from a shoulder below the plate, right of centre (a right hand),
so the fingers point away from it; for the side of the hand the hand lies along the blade, pointing away from the
shoulder, the thumb on the side it pushes toward. Poses: fingertip (index finger down, a loose fist), palm (flat,
scaled to the width), side (a narrow shape along the blade), sprinkle (a fist over the spot). The CSS cursor is
hidden over the canvas. `__lab.setHand(pose)` poses it from a script (the performance will do the same).

Weak points: the shapes are simple (the side pose reads like a bottle from some angles), there is no wrist bend,
and there is no shadow cast on the sand by the room light.

### Cost

`node scripts/bench.mjs --gestures` after a 7-minute rest, all options interleaved, two rounds that agreed within
a few per cent (`out/bench-gestures.txt`). Same method as stage 1: throughput = 600 stroke steps at 250 mm/s
submitted back to back; frame = 1/60 s of simulation with a stroke, the lightbox drawn, a 1-pixel read-back.
Default widths: fingertip 9, palm 80, side 80, sprinkle 16 mm.

| gesture | stroke step, 1024 | stroke step, 2048 | frame at DPR 2, 1024 (median / p95) | frame at DPR 2, 2048 |
| --- | --- | --- | --- | --- |
| fingertip | 0.33 ms | 0.94 ms | 4.0 / 4.4 ms | 5.5 / 6.3 ms |
| palm 80 mm | 0.16 ms | 0.68 ms | 3.6 / 3.8 ms | 5.5 / 6.2 ms |
| side 80 mm | 0.25 ms | 0.90 ms | 3.8 / 4.1 ms | 5.5 / 5.9 ms |
| sprinkle | 0.15 ms | 0.65 ms | 3.6 / 4.5 ms | 5.6 / 7.0 ms |

The 80 mm palm costs less per step than the 9 mm fingertip (it stamps every 5 mm, not every 1.1 mm, and its
cleared cells skip), so big contacts are no longer a cost problem. The fingertip at 2048 is where stage 1 left it
(0.94 ms): the rebuilt stamp passes did not make it faster.

A lead on the stage 1 "unexplained" cost: a sprinkle step at 2048 does almost no stamp work (83 points) yet costs
0.65 ms against 0.19 ms for an idle step. What it adds is a window load (a 512 x 512 pass), a points pass and the
store into the full-size field. If every render pass into the full-size field costs about the whole attachment
(tile memory loaded and stored, whatever the scissor), the store alone is a third slump pass. Not verified; to test,
try a step with stamps but no store (or the store merged into the first slump pass, which was slower in stage 1 for
another reason: a branch per fetch).

The hand's silhouette (palm pose, 120 mm, the largest; with its forearm it covers a good part of the view): a
draw-only frame at DPR 2 goes from 3.0 to 4.4 ms median. Ten capsules with a smooth minimum per pixel in its
bounding box; cheaper ways if it matters: a bounding box per capsule, or the silhouette drawn at half resolution
(it has soft edges anyway).

## Pitfalls

- three.js does not throw when a shader fails to compile: it logs `console.error` and draws nothing. A slump shader
  missing a function made a "0.02 ms" step that looked like a speed-up. `scripts/cdp.mjs` now prints the page's
  errors and warnings as they happen.
- `EXT_float_blend` must be enabled explicitly (`gl.getExtension`) to blend into float32 targets; three.js does not
  enable it. `EXT_color_buffer_float` is enabled by three.js but asked for again, to fail early.
- A `BufferGeometry` with no attributes draws `drawRange.count` vertices (three.js 0.187), enough for a
  `gl_VertexID`-driven point scatter. Set `frustumCulled = false`.
- three.js uniforms for `ivec2` accept a `Vector2`; `uint` accepts a number (the program's type decides).
- A render target's `scissor` / `scissorTest` are used by `setRenderTarget` (in target pixels, not CSS pixels).
- `ls` in this shell is aliased to something that hung in one pipeline; `/bin/ls` is safe in scripts.
- Headless Chrome reports `ANGLE Metal Renderer: Apple M2` with `--use-angle=metal`: the GPU, not SwiftShader.
- `half` is a reserved word in GLSL ES (so are `fixed`, `input`, `output` and others): a variable named so does not
  compile, and three.js only logs it.
- A program must not sample the texture it renders into, even through a uniform it never reads in that program's
  path: the deposit used to share a GLSL block declaring `uH`; it is declared only where it is read now.
- A scripted pose drawn once is overwritten by the next animation frame (the frame loop draws the pointer's hand):
  `Stage.handPose` holds a pose from outside.
- The dev panel covers the plate's top-right corner: scripted mouse input there hits the panel, not the canvas.
- Events may lie off the plate (scripts now, the stroke planner later); the simulation clamps them as it consumes
  them (see "Walls, the frame and fixed point").

## Open questions for stage 3

Answered in stage 2: palm and side push (above), sprinkle and its conservation check, two-finger touch (one palm
gesture), the hand's silhouette, the stray fixed-point steps at 2048.

- Touch `width` from `PointerEvent.width` (contact size) is not used; widths come from the panel, the wheel or the
  finger spread. A pen's pressure is used (fingertip depth, sprinkle rate).
- The slump runs over the whole grid every step even when nothing moves (0.19 ms a step at 2048). Restricting it to
  recently touched regions would make idle free, but needs a conservative boundary.
- Replay across machines: the log replays exactly here; another GPU may round differently in the float parts
  (hashes are integer, amounts fixed point, but positions and weights are float).
- A wall pushed fast along the frame still stands 30 mm or more for a moment; slumping (2 iterations a step) is slow
  to spread a tall heap. More iterations where heights exceed the repose by much, or a cap per stamp?
- The hand's pose for the replay and the performance: the log has position, gesture and width; the hand's direction
  can be derived like the blade's. Whether the planner drives `HandPose` directly or the hand follows its events is
  for stage 3.
- Gestures not built: the fingernail (a thin line), dragging two separate fingers (now always a palm), tapping
  sand off the fingertip.
