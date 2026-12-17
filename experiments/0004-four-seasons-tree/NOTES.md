# NOTES: 0004 four-seasons-tree

For whoever resumes this experiment: the source and the plan (written before any code), then what each step found.
Later steps supersede earlier ones; the current files are listed at the end.

## Source studied

"Code Sakura" by Arpita Tech AI: one HTML file of about 275 lines with three.js 0.170, published as a PDF. A cherry tree
grows as a green skeleton, turns to wood, blossoms and sheds its petals, in 18 s.

The PDF states no licence; it asks people who make their own version to name the author. So: learn the method, copy no
code, credit it in the README when there is something to show. The PDF itself does not belong in this repository. It was
read, not run.

## The method, as read from the code

### No models, no images

Every shape is computed when the page loads:

| Seen | Is |
|---|---|
| green skeleton | line segments between the points of every branch |
| trunk and main limbs | tubes along those points, the radius shrinking toward the end |
| bark, blossom, petal | small pictures drawn on a canvas and used as textures |
| blossoms | point sprites: one point each, always facing the camera |
| falling petals | one small plane drawn 1,400 times (`InstancedMesh`) |
| rocks | dodecahedra, flattened and turned at random |

### A tree is a recursive function

`grow(position, direction, length, radius, depth, distance)` walks a few steps, bending a little at each, then calls
itself two or three times with a shorter length (about 0.7 to 0.8) and a thinner radius (about 0.6 to 0.7). It stops at a
maximum depth or a minimum radius. About 12,000 branches come out of some thirty lines.

The character of the tree sits in how the direction bends at each depth: the trunk twists, the limbs spread outward and
a little up, the twigs droop. The random numbers are seeded, so one seed is one tree.

### Growth is a reveal

This is the idea worth taking. Nothing grows: the finished tree is uploaded to the GPU once. Every point carries its
**distance from the root along the branches**, divided by the largest one, so 0 to 1. Each frame changes one uniform, the
front, and the fragment shader discards what lies beyond it.

- Distance along the path, not height: a drooping twig would otherwise appear before the limb that carries it.
- A narrow band behind the front is drawn brighter, which reads as a growing tip.
- Wood and blossoms use the same distance with fronts that start later. A blossom adds a random delay of its own, so
  they do not open in rings.

### Cost

- A vertex attribute says what is different about each thing (distance, random number, colour), a uniform says what
  time it is. The shader works out the rest, so 34,000 blossoms cost the CPU nothing per frame.
- The falling petals are the exception: the CPU builds 1,400 matrices and uploads them in every frame.
- Every limb is a mesh of its own, so a draw call of its own. Merging the tubes into one geometry avoids that.

### What can be done better

- Falling petals and petals on the ground are two separate sets; none of those that fall stays where it lands.
- The end of the loop jumps back to the beginning.
- All random numbers come from one stream, so a change to one part changes everything built after it. Give the tree,
  the leaves and the ground a seeded stream each.

## What is different here

A landscape with sky and ground instead of black, and a year instead of one spring. The tree grows once as an
opening; after that the year repeats.

| Season | Tree | Ground and air |
|---|---|---|
| Spring | pink blossoms, then petals fall | petals lie and fade; soft light |
| Summer | full of green leaves that move in the wind | the tree's shadow; fireflies at dusk |
| Autumn | yellow, orange, red, then leaves fall | leaves gather; low warm light |
| Winter | bare wood with snow on it | snowfall; the snow melts and buds come |

A cherry tree's leaves do turn red in autumn, so one tree can carry all four.

## Plan

### One clock

`year`, from 0 to 1, decides the state of everything: no state is kept from frame to frame. Then the time slider can go
to any moment, and a still can be made of any second. Late winter runs into early spring.

Experience from 0002 and 0003 that applies: wind and every other periodic motion make a whole number of cycles per
loop; a value that a season switches must be equal on both sides of the switch; compare the last frame with the first.

### One leaf, one timetable

Each leaf or petal gets its numbers once: where it hangs, when it opens, turns and lets go, how it drifts, where it
lands. The vertex shader works out its state from `year`:

1. before it opens: size zero;
2. on the twig: moves with the wind;
3. falling: position from the time since it let go, with a sideways swing that starts at zero;
4. on the ground: from the landing time on, the position at which the fall ended, lying flat;
5. gone: shrinks and fades before the next year needs it.

Landing time follows from the height and the speed, so the leaf on the ground is the one that fell.

### Snow from the direction of the surface

Snow lies where the surface faces up: mix the bark's colour toward white by `smoothstep` on the upward part of the
normal, times the amount of snow at that time of year. No extra geometry. Twigs drawn as lines have no normal and need
a rule of their own.

### Light and colour

- The sky, the sun's colour and height and the fog come from one table with a row per season, blended in between.
  Blend colours gamma-encoded (see `KNOWLEDGE.md`).
- **Summer is the hard part**: tens of thousands of leaves in one green become a flat blob. To try: normals that point
  outward from the crown instead of the leaf's own, darker toward the inside of the crown, light shining through at the
  rim, colour varying by cluster.
- Leaves as cut-outs (`alphaTest`) that write depth, not as blended sprites: blending is only right from back to front,
  and sorting them every frame is expensive.

### Order of work

1. Scaffold; the bare tree with sky and ground. **Stop here to judge the tree's shape.**
2. One still of summer. **Stop here to judge it**: if summer works, the rest is easier.
3. Stills of the other three seasons.
4. The year in motion: timetable of the leaves, wind, snow.
5. The opening growth, the time slider, turning the camera.
6. Check the seam of the loop; measure frame time and draw calls.

No sound for now.

## Step 1: the bare tree

Vite 8, React 19, three 0.187, all scene code outside React (`src/stage.ts`); React only holds the canvas and a small
panel with the seed and counts.

- `scene/tree.ts` holds the tree as data (points, radii, path distance per point); `scene/tree-geometry.ts` turns it
  into one merged tube mesh plus one `LineSegments` for every branch that starts thinner than 12 mm. The tree is two
  draw calls whatever its size.
- Shape: a trunk of about 1.9 m splits into 3 to 5 limbs over its top 30 %. Every later branch has one leader that
  carries on (turned 0.15 to 0.4 rad) and one or two side branches from its outer half. Limbs (depth 1 to 3) are pulled
  toward a direction pointing away from the trunk at about 30° up; from depth 4 on the twigs droop, more with depth.
- The first parameters gave only 470 branches and a sparse, acacia-like tree: the radius fell by 0.72 × 0.8 per level and
  reached the minimum radius after a few levels. Taper 0.84 and a leader radius of 0.86, a second side branch in 60 %
  of cases and a maximum depth of 9 give about 5,500 branches, 7 m high and 13 to 15 m wide.
- The first tubes were black: the triangles were wound inward, so the faces seen were the inside walls. With the ring
  going counter-clockwise seen from the tip, a quad is `a, a+1, c` and `a+1, c+1, c` (`c` = the next ring).
- Seen from Chrome: a browser driven through an extension may run on another machine where `localhost` is not this dev
  server. Headless Chrome on this machine (`--headless=new --use-angle=metal --screenshot`) renders the WebGL scene.
- Every point already carries `aPath` (0 to 1) for the growth reveal; nothing reads it yet.

## Step 2: one still of summer

- `scene/looks.ts`: one row per still (sky, ground, sun, sky light, fog). Step 4 blends rows on the year clock.
- `scene/leaves.ts`: every branch from depth 4 on carries leaves, about 44 per metre (half on depth 4), plus a cluster
  of 4 to 7 at the end of every branch nothing grows on from its end point. Each leaf hangs out to one side of its twig;
  its blade is turned toward the sky and out of the crown. About 53,000 leaves.
- `scene/leaf-material.ts`: one `InstancedMesh` of a quad with a canvas-drawn leaf (veins in RGB, outline in alpha);
  colour per leaf from its depth-4 branch (one mix of four greens, blended gamma-encoded) and ±10 % per leaf. Shadows
  through a `MeshDepthMaterial` with the same map and `alphaTest`, so the ground shadow has the leaves' shape.
- What keeps summer from becoming a flat blob, in order of effect:
  1. Light inside the crown, computed on the CPU: leaves counted into a 0.35 m grid; from every leaf, the optical depth
     toward the sun and toward 11 sky directions; transmission = `exp(-depth)`. Stored per leaf (`aLight`).
  2. Normals 65 % from an ellipsoid fitted to the crown, 35 % the leaf's own: the crown shades as one mass.
  3. Colour by cluster.
  Light through the leaf (sun behind it, seen from the camera) is in the shader but cannot be seen from the default
  view; not yet judged.
- The first light was far too dark: median sun share 0.06, sky share 0.16. Leaves sit in clusters, so a leaf's own
  cell is dense and shaded it. Fixed by marching from one cell out and a third of the extinction: median 0.55 and
  0.50; the shader also keeps a floor of 0.3 on the sky share for light bounced inside the crown.
- The hemisphere light first used the zenith colour: in linear RGB that saturated blue times the green ground is close
  to zero, so every shadow was black. The sky light needs its own paler colour (`skyLight`).
- Alpha to coverage (with the alpha sharpened by `fwidth`) drew a pale rim around every dark leaf in Chrome on ANGLE
  Metal. A hard `discard` below alpha 0.5 has no rim and a little aliasing at the edges; kept.
- The quad is 1.7 × a real leaf (0.065 × 0.12 m): with real sizes, 53,000 leaves left the crown full of holes.
- Cost: the light computation runs once per tree and sun direction. The panel shows its time; headless Chrome with
  `--virtual-time-budget` shows 0 ms, so read it in a real browser.

## Step 3: stills of spring, autumn and winter

- One row per season in `scene/looks.ts`, now also saying what hangs on the tree (`crown`: none, leaves, blossom),
  its palette, the share still on the tree, what lies under it (`litter`), snow on the wood and snowfall.
- Code split by job: `foliage.ts` places anything on the twigs (leaves and blossoms share it, with a `Placement`
  each), `litter.ts` what has let go, `crown-light.ts` the light grid, `foliage-material.ts` one shader for all of
  them, `textures.ts` the canvas pictures, `bark.ts` the wood with snow.
- Blossoms and leaves are two sets of instances (an open question before): each has its own placement, picture and
  quad. A blossom quad is a bunch of three five-petalled flowers.
- Colour by cluster through `hash01(seed, cluster, …)` instead of the random stream: the same branch keeps its place
  in the palette when the palette changes (summer green → autumn red), which step 4 needs.
- Autumn: 65 % of the leaves stay, chosen by each leaf's fixed random number; the light grid is built from those, so
  the thinner crown lets more light through. Fallen leaves start at a random leaf of the full set and drift sideways
  (σ 1.2 m on the ground), so they lie under the crown.
- Litter is lit through the crown's grid as well: the grid march now continues through cells outside the grid
  instead of stopping, so a point on the ground under the crown is shaded.
- Winter: snow on the tubes by the upward part of the view-space normal against view-space up (`onBeforeCompile` on
  `MeshStandardMaterial`). Twigs drawn as lines (an open question before) take snow by how level each segment lies,
  written as vertex colours.
- Shaded blossoms turned olive: the light from below was the green lawn times the hemisphere light. The foliage shader
  now takes the light from below half way to the sky light.
- Petals and leaves in the air with their own normal: half of them faced away from the sun and showed as dark specks.
  They are shaded as if facing up, like those on the ground.
- Cost: building the foliage and its light takes about 300 ms (autumn: 35,000 on the tree and 16,400 fallen, 12
  marches each). Fine for a still; too slow to redo per frame when the sun moves in step 4.
- More snow, after a first look: with the edge fixed at `smoothstep(0.25, 0.65, up)` the amount only made a thin line
  whiter. The edge now moves down the flanks as the amount grows. Most limbs are above the camera, so their tops are
  hardly seen: thicker snow would need geometry that stands out in the silhouette.
- Spring read grey: in the shade, the grey-blue sky light times a pale pink is grey. Two terms in the foliage shader,
  for every season:
  - Light bounced between neighbours: where the sky is hidden (`1 - aLight.y`), skylight arrives tinted by albedo
    squared (two bounces), scaled to a fixed brightness `bounce` (leaves 0.3, blossoms 0.45, petals 0.35). It
    replaces the grey floor of 0.3: about the same brightness, but the colour of the crown. Shaded blossoms turned
    rose, the inside of the summer crown deep green instead of grey-black, shaded autumn reds deeper.
  - Diffuse transmission: the sun on the far side of the blade comes through from any angle,
    `diffuseTransmission` × `dot(-own normal, sun)` (leaves 0.2, blossoms 0.5, petals 0.4).
  Not tried yet: a more saturated palette.
- Then 30 % more blossoms (60 bunches per metre instead of 46, 5 to 9 at a tip instead of 4 to 7): about 71,000
  bunches, fewer holes, the limbs hidden more. Spring is now the heaviest still: 404k triangles, and about 600 ms to
  place the blossoms and petals and compute their light.

## Step 4: the year in motion

- `scene/calendar.ts`: the clock (60 s a year, 0 = start of spring), when snow lies and falls, and the windows from
  which every item draws its times. `scene/seasons.ts`: one row of light and colour per season, placed at the middle
  of it; any moment blends the two rows around it (smoothstep, colours gamma-encoded) and lays snow over the ground.
- `scene/timetable.ts`: per item, once: open, turn, let go, gone; falling speed, swing, a random number; light on the
  tree (two crowns) and where it lands. The landing point uses the same formula as the shader, so the light on the
  ground is taken where the item really lands, and the leaf on the ground is the one that fell.
- `foliage-material.ts`: one GLSL function `animate()` for the state at `uYear`: size 0 before it opens; on the twig,
  swaying with the wind; falling (down at its speed, drifting with the wind, swinging from side to side starting at
  zero, tumbling, turned flat in the last half second); on the ground; shrinking when gone. The shadow uses a
  `ShaderMaterial` with the same function as `customDepthMaterial`: three.js 0.187 keeps the shadow map in a depth
  texture, so only position and the cut-out matter, and the shadow falls with the leaf.
- Petals are a set of their own (30,000), each tied to a blossom bunch and letting go when that bunch shrinks. Leaves
  fall themselves; the separate fallen sets of step 3 are gone.
- Light while the sun moves: the grid march takes 0.3 to 0.6 s per set, too slow per frame. Computed at load for the
  crowns that matter (blossoms with the spring sun; leaves with the summer sun and full crown, and with the autumn
  sun and the leaves still on at 0.7; where each item lands) and blended in the shader. About 1.8 s at load, on the
  main thread.
- Twig snow moved from vertex colours to the shader (`aLevel` per segment, the amount a uniform), since the amount
  now changes every frame.
- Seamless loop: everything an item does happens within one year (open from 0.02, gone by 0.97); periodic motion
  (wind sway, snowflakes falling and swaying) makes whole cycles per year; snow melts by 0.995. Checked by diffing
  neighbouring frames around the seam: 0.9995 → 0 differs as much as any other pair (mean 0.10 to 0.13 of 255,
  0.25 % of pixels above 16).
- Time-lapse again: at real speeds (1 to 1.6 m/s for a leaf, 4 s from the crown) a third of the 15 s autumn was
  spent falling, and the crown became a wall of leaves in the air; petals the same. Falling now 3 to 4.5 m/s for
  leaves, 1.6 to 2.4 for petals, with the drift raised so they land as far out as before.
- Leaves lay on top of the snow: they now vanish (0.81 to 0.86) as the snow on the ground rises (0.8 to 0.88).
- Snowflakes next to the camera grew into white discs: point size capped at 6 px (× pixel ratio).
- A leaf that let go switched its shading normal from the crown's to up at once and blinked: blended over 0.5 s.
- Not done: fireflies at dusk (summer, in the season table), wind on the branches themselves.

## Step 5: the opening growth, a time slider, turning the camera

- Growth is a reveal (`bark.ts`): tubes and twigs carry `aPath`, the path distance from the root over the largest one.
  A front `uGrow` moves from 0 to 1 in 9 s, eased; nothing beyond it is drawn (`discard`); behind it the tube narrows
  to a point (vertices pulled toward `aCenter`, the centre of their ring, a new attribute) instead of showing an open
  cut; a band behind the front glows green-yellow (`totalEmissiveRadiance`), fading out 1.5 s after the tree is grown.
  The trunk's `customDepthMaterial` applies the same rule, so the shadow grows with the tree. While it grows the
  year stays at 0, where nothing has opened yet; the year starts when it is grown.
- The timetables moved to a worker (`timetable.worker.ts`, `new Worker(new URL(...), { type: "module" })`, nothing to
  configure in Vite 8). The worker grows the same tree again from the seed; results come back as transferred typed
  arrays, and a result for a seed no longer shown is dropped. They arrive after about 1.8 s, while the trunk grows.
- Turning the camera: its angle around the tree follows the year, one turn per year, applied as a change each frame
  (the shortest way round, across the seam too). The loop keeps its seam, a still of any moment includes the camera,
  and a drag by hand adds to it. It showed the back-lit side for the first time: leaves and autumn reds glow.
- Slider: sets the year (and ends a growth in progress). `?year=` and `?grow=0` skip the opening.
- three.js 0.187 removed `PCFSoftShadowMap` (falls back to `PCFShadowMap` with a console warning): now `PCFShadowMap`.
- Seen from headless Chrome: `--virtual-time-budget` does not run the worker and the growth never advanced, and
  `--timeout` did not wait. A small script over the DevTools protocol (Node 24 has `WebSocket` and `fetch` built in,
  no package) with real waiting renders both.
- Seasons retimed after a first look ("summer is long, spring and winter short"). The sky changed by quarters, but
  a season is seen by what the tree shows, and the windows had been placed by feel: blossoms about 9 s, the green
  crown 18 s (summer has no event of its own; it is the gap between leaves out and turning), autumn 17 s, full snow
  6 s (snow first settles, then melts, and 0.95 to 0.02 was a bare tree with nothing happening). Now
  `seasonStart` = 0, 0.25, 0.47, 0.73, the rows of the season table at their middles, and the windows inside them:
  blossoms open from 0.01 and let go from 0.14 to 0.23, leaves open 0.18 to 0.27, turn from 0.47, fall by 0.70 and
  vanish by 0.795 under the snow, snow falls 0.72 to 0.95 and lies on the wood 0.74 to 0.995. Seen: about 12 s of
  blossom, 15 s of green, 13 s of autumn colour, 13 s of snow. The windows of step 4 above are superseded.
- The seam checked again with the camera turning: 0.9995 → 0 differs as much as its neighbours (mean 2.6 of 255; the
  whole picture turns 0.18° a frame).

## Step 6: the seam, frame time, draw calls

Measured on the MacBook Air M2 in headless Chrome (ANGLE on Metal), seed 1, 1400 × 900 CSS pixels, over the DevTools
protocol with real time. `window.__lab` (development builds only) exposes the stage; `Stage.bench` renders frames
back to back.

- Draw calls: 11 a frame in every season, the shadow pass included (sky, ground, tube mesh, twig lines, leaves,
  blossoms, petals, snowflakes; tubes, leaves and blossoms again into the shadow map). Triangles: 615,794, constant:
  every item is drawn all year, at size 0 when it is not there.
- Frame cost, back to back with a 1-pixel `readPixels` after each frame (so the GPU has finished), median / p95:

  | moment | DPR 1 (1400 × 900) | DPR 2 (2800 × 1800) |
  |---|---|---|
  | spring, 0.12 (blossoms, petals falling) | 4.5 / 5.3 ms | 7.7 / 8.0 ms |
  | summer, 0.36 | 3.8 / 4.0 ms | 7.4 / 8.6 ms |
  | autumn, 0.60 (leaves falling) | 4.6 / 5.1 ms | 7.4 / 8.0 ms |
  | winter, 0.86 (snowfall) | 3.9 / 4.7 ms | 6.2 / 6.6 ms |

  Setting the uniforms and handing a frame to WebGL takes about 0.1 ms: the CPU does nothing per item. Winter, with
  every leaf and blossom at size 0, still costs 80 % of spring: the vertices of hidden items are not free.
- Pacing while playing (autumn, 300 frames): median 16.7 ms, the longest 16.8 ms, none above 20 ms, at DPR 1 and 2.
- The seam and every other moment: 500 screenshots across the year (every 0.002 year = 0.12 s, camera not turning),
  the 501st at year 1 = 0. No pair of neighbours differs more than 1.22 × the pairs around it, so there is no jump
  anywhere; the seam pair (0.998 → 0) differs less than its neighbours (0.55 ×). The picture changes most while the
  autumn leaves fall (34 to 40 s), then while petals fall (12 s), snow arrives (46 s) and melts (58 s, the fastest:
  about 2 s from snow-covered to bare).
- `EXT_disjoint_timer_query_webgl2` is available in this Chrome; not needed, since the `readPixels` bench measures
  the whole frame.
- Not measured: a real (not headless) browser window with compositing, other machines.

## After closing: a video

Asked for after the experiment was closed: a video like the one of the beach renderer, but landscape 1920×1080, the
growth and then one year, no sound.

- Frame by frame, not recorded: `Stage.setTimeline(seconds)` sets the growth and the year for any second of a
  timeline (0 to 9 growth, then the year) and pauses the clock; `?clean=1` hides the panel. `scripts/export-video.mjs`
  (Node, no packages) drives headless Chrome over the DevTools protocol, sets each moment, waits two animation frames
  and pipes the PNG into `ffmpeg -f image2pipe` (libx264, CRF 18, yuv420p). No frame is dropped and none depends on
  how fast the machine draws.
- The glow after the growth advanced even while paused, so a paused frame was not fully decided by the clock: it now
  advances only while playing, like the year.
- 2070 frames in 7.4 min (0.13 s a frame early on, slower once leaves and snow fill the picture). 164 MB at CRF 18:
  falling leaves, petals and snow compress badly.
- Seen in the video: for a second or two around 0.78 the fallen leaves still show while the snow covers the ground.

## Current files (frontend/src)

Steps 2 and 3 name files that later steps replaced: `looks.ts` became `scene/seasons.ts` (light and colour per
season) and `scene/calendar.ts` (the clock and every timing); `leaves.ts`, `leaf-material.ts` and `litter.ts` became
`scene/foliage.ts` (placement), `scene/timetable.ts` (times, fall, light per item), `scene/foliage-material.ts` (one
shader for leaves, blossoms and petals) and `scene/timetable.worker.ts`.

- `stage.ts`: renderer, camera, the clock, growth, turning, the render loop, `bench`.
- `scene/tree.ts`, `scene/tree-geometry.ts`: the tree as data, then tubes (with `aPath`, `aCenter`) and twig lines.
- `scene/bark.ts`: wood, snow on it, the opening growth. `scene/landscape.ts`: sky and ground.
- `scene/crown-light.ts`: the light grid. `scene/textures.ts`: canvas pictures. `scene/snowfall.ts`: flakes.
- `scene/sizes.ts`: quad sizes and blocking areas shared with the worker. `scene/random.ts`: seeded streams, `hash01`.
- `../scripts/export-video.mjs`: the video export (`pnpm export`).

## Open questions

- How many leaves are needed for a full crown: about 53,000 quads at 1.7 × leaf size look full. Cost on an M2 is
  small (step 6): a whole frame of 616k triangles takes 4 to 8 ms.
- Hidden items are still drawn (winter costs 80 % of spring). Splitting instances by season, or `count` per season,
  would save GPU time if it is ever needed; at 4 to 8 ms a frame it is not.
