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

## Film, stage 1: post-processing and the sky's light

Asked for after closing: camera work, light and post-processing so that it plays like a short film, as a "film mode"
next to the current controls ("free mode"). Rules kept from the start: camera, focus, light and every post value are
functions of the year (and the growth time), with no state from frame to frame; the loop has no seam; the video export
renders the film. Three stages; this one builds the post-processing chain and the environment light. Both apply in
free mode too; `?post=0` gives the pipeline as it was, for comparing.

### The chain (`scene/post.ts`)

- The scene → its own 4× MSAA target in HDR → copied (`TexturePass`) into the composer's plain buffer → three.js's
  `UnrealBloomPass` → one closing pass: ACES (moved from `renderer.toneMapping`), vignette, sRGB, a fixed dither.
  Rendering into a render target, three.js skips each material's tone mapping and colour space chunks, so the target
  holds linear light and no shader needed changing.
- Fog was wrong before, and the fix came free: three.js applies `fog_fragment` after `tonemapping_fragment` and
  `colorspace_fragment`, so on the canvas the linear fog colour was mixed into display values. That was the bright
  stripe along the horizon. In the HDR target fog mixes in linear light; the stripe is gone.
- `UnrealBloomPass` sets the high-pass `smoothWidth` to 0.01: a hard edge, anything just over the threshold blooms at
  full strength. Set to 1 here: bloom starts at 1.0 and is full at 2.0.
- What exceeds 1, read back from a half-float render of the scene alone (`Stage.hdr`, 1400 × 900): spring, summer and
  autumn peak at 0.72 to 1.0 (one pixel of 1.1 in spring); winter snow just under 1. Only these are brighter:
  - the glow of the growing tips, now 3 × its colour (luminance about 2): 0.4 % of the pixels while it grows;
  - a sun disc added to the sky (radius 0.009 rad, 12 × the sunlight) with a glow around it (`AUREOLE`), peak 14.7.
    The default camera never faces the sun: when it is low (winter), the turning camera has its back to it. Seen by
    dragging the view round in winter.
  - snowflakes, see below.
- Snowflakes were drawn without tone mapping on the canvas: pure white. Through ACES, white 1.0 becomes 226 of 255
  against a winter sky of about 205, and the flakes all but vanished. At 1.25 they read again (ACES 231) and bloom only
  a little (a tenth, by the soft knee). Still fainter than before; at 1.4 every flake had a halo.
- Growth glow at 4 × turned white under ACES; at 3 × it stays green-yellow.

### The environment light (`scene/environment.ts`)

- The sky's own shader (`createSkyMaterial` in `landscape.ts`, now with the disc, the glow, a colour below the
  horizon and a scale) is rendered by a `CubeCamera` into a cube target and turned into a PMREM, set as
  `scene.environment`. It replaces the hemisphere light for the wood and the ground. The foliage keeps its own light
  model (crown grid, bounce, transmission), which reads sky and ground colours from uniforms as before.
- Brightness and colour: the displayed sky is far bluer than the pale sky-light colour the hemisphere light needs (see
  KNOWLEDGE: zenith blue times green grass is black). So the environment's sky is scaled per channel until its
  cosine-weighted average over the upper half (integrated on the CPU, 24 × 48 directions, same formula as the shader)
  equals the hemisphere's sky light × intensity / π; below the horizon it is the ground colour × intensity / π. It adds
  direction (brighter horizon, warmer toward the sun), not a new overall level. Measured on screen: lit grass within a
  few levels (the vignette accounts for most of it); summer grass in the crown's shade about +9, +7, +14 (RGB),
  slightly brighter and cooler, from the environment's specular term and the wide roughness-1 lobe.
- Only when the sky has changed: walking the year in 6000 steps, a new key starts wherever any sky colour (gamma
  encoded) or intensity has moved more than 1.5 / 255 from the last key, or the sun more than that in radians. 392
  keys a year, about 6.5 a second while playing, 1.5 to 1.9 ms each (cube 256 + PMREM, GPU waited for). A frame uses
  the last key at or before its year, so a still is still a function of the year alone.
- First version: `PMREMGenerator.fromScene` per key. It allocates a new target every call, and a new texture on
  `scene.environment` sends every standard material through a program change: one frame in 300 took 100 ms while
  playing. Now one cube target and one PMREM target are made once and written again (`fromCubemap(cube, target)`;
  the type declarations ask for a cube target, three.js takes the 2D one it returned). 4800 frames played across four
  seasons at DPR 1 and 2: none above 16.8 ms.

### Cost

Measured as in step 6 (headless Chrome, M2, seed 1, 1400 × 900 CSS pixels, back to back with a 1-pixel `readPixels`),
median / p95 in ms, the old pipeline measured again in the same session:

| moment | before, DPR 1 | after, DPR 1 | before, DPR 2 | after, DPR 2 |
|---|---|---|---|---|
| spring, 0.12 | 4.2 / 5.2 | 4.8 / 7.4 | 6.9 / 7.7 | 11.3 / 17.5 |
| summer, 0.36 | 4.5 / 5.1 | 4.5 / 9.1 | 7.7 / 8.8 | 10.4 / 20.7 |
| autumn, 0.60 | 4.8 / 5.1 | 4.5 / 8.7 | 7.7 / 8.2 | 10.8 / 22.2 |
| winter, 0.86 | 4.0 / 4.3 | 3.7 / 7.7 | 6.5 / 7.3 | 9.4 / 16.8 |

- The p95 is the environment: the bench steps 0.0002 years a frame and crosses about ten keys in 120 frames.
- Draw calls 11 → 26 (the chain's full-screen passes and bloom mips are counted too: `renderer.info.autoReset` is off
  and reset once per frame). Pacing while playing: 16.7 ms median, nothing above 16.8 ms in 4800 frames. The first
  frame after a `bench` call is always late (100 to 130 ms): the bench blocks the main thread for over a second.
- How the chain got there (summer, one run each, median ms):

  | chain | DPR 1 | DPR 2 |
  |---|---|---|
  | before (`post=0`: canvas MSAA, tone mapped in each material) | 5.7 | 9.0 |
  | half float, no MSAA, no bloom | 5.0 | 7.3 |
  | half float, 4× MSAA, no bloom | 6.8 | 16.8 |
  | half float, no MSAA, bloom | 6.5 | 11.5 |
  | half float, 4× MSAA, bloom into the composer's MSAA buffer | 10.8 | 29.7 |
  | R11F_G11F_B10F, 4× MSAA, no bloom | 5.3 | 8.9 |
  | R11F_G11F_B10F, 4× MSAA scene target, copy, bloom on a plain buffer (kept) | 5.2 | 11.3 |

  Two costs: an MSAA buffer of 8 bytes a sample is stored and resolved every frame (R11F_G11F_B10F is 4 bytes and
  still holds values above 1), and `UnrealBloomPass` adds its result back onto its input, which on an MSAA buffer is
  one more full-screen pass and resolve. A bloom of its own could read the resolved scene and leave the adding to the
  closing pass (saving the copy and that pass); not needed at 11 ms.
- R11F_G11F_B10F in three.js 0.187: `format: RGBFormat, type: UnsignedInt101111Type`. Asking for it through
  `internalFormat` with the default RGBA format gave a black picture. It keeps 6 bits of mantissa (5 in blue), hence
  the dither.

### Checked

- The seam and jumps: 500 moments across the year, panel hidden (`clean=1`), camera not turning. Largest ratio of a
  neighbour pair to the pairs around it: 1.16 (the old pipeline: 1.18); the seam pair 0.998 → 0: 0.97 (old: 0.92).
  The 392 environment keys make no jump. A first sweep without `clean=1` showed a jump at the seam: the slider's thumb
  and the season name in the panel.
- The video export renders the new chain unchanged (canvas screenshots); a 1 s stretch of the growth checked.

## Film, stage 2: film mode and its shots

- `scene/film.ts`: a list of shots. Each is a move from one pose to another (azimuth around the trunk, distance,
  height, the point looked at, field of view) over a window of the year, or of the growth in seconds; between shots a
  hard cut. `placeFilmCamera` sets the camera from the clock alone, so the slider, `?year=` and a video frame land on
  the same picture. Poses are set for seed 1 (7 m) and scaled by the tree's height.
- Free mode is unchanged. Film mode (`?mode=film`, a checkbox in the panel) turns the mouse off and keeps the free
  camera to give back. The panel names the current shot. `pnpm export --mode film` renders it.
- Shots, by what the tree does: the growth (from the foot of the trunk, out as the twigs come), thaw (across the
  seam), blossom (close, in the crown), petals (low, looking up), leaves, into the light (under the crown toward the
  summer sun: leaves lit through, the sun's disc in the gaps), turning (wide), leaves fall (at the ground, the autumn sun
  in the frame), first snow, winter sun (into the low sun, the shadow toward the camera).
- The seam is inside a shot: "thaw" runs from 0.93 across year 0 to 0.07, one move. The growth ends on that shot's pose
  at year 0, so the opening runs into the year without a cut; at seconds 9 the camera does not jump.
- A move eases half way: half linear, half smoothstep. Fully eased moves stop dead at every cut.
- Growth: the first pose followed the clock evenly and was a wide shot by 4.5 s. It now holds close until a fifth of
  the growth, then pulls out (`smoothstep(0.2, 1, t)`).
- The first "into the light" from 9 m showed the crown as a strip along the bottom and the sun alone in the sky; from
  6 m under the crown, the leaves are between camera and sun.

### Checked

- 500 moments across the year in film mode, panel hidden. Pairs that straddle a cut are left out of the jump test
  (`filmCuts`). Outside the cuts the largest ratio of a pair to its neighbours is 1.56, at 0.364: the summer sun
  going behind leaves, its bloom gone in a third of a second, which is the shot doing what it should. Next 1.34, then
  1.14. The seam pair 0.998 → 0: 0.97 × its neighbours; year 0 and year 1 identical.
- Video: `pnpm export --mode film`, 2070 frames in 20 min (the free camera's took 7.4 min: close shots fill the frame
  with leaves and petals), 249 MB at CRF 18. The first full run stopped; see "The export that stopped" below.
- A trap in that test: `setYear(0.42)` stores `((0.42 % 1) + 1) % 1` = 0.41999…, which is still the shot before the cut
  at 0.42. Cuts at round years land one sample late; the pair after the cut looked like a jump of 46 ×.

## Film, stage 2, continued: depth of field, checking the camera, the failed export

### Depth of field and focus pulls

- Focus is computed every frame: each pose has an `aperture` (the blur of a point at infinity, as a share of the frame's
  height) and a subject (the point looked at, moved `focusNear` metres toward the camera); the focus distance is the
  camera's distance to it (4.7 to 22.2 m over the film). Moving `focusNear` within a shot pulls focus: petals (from 7 m
  in front of the tree back to the tree) and leaves fall (from the leaves lying near the camera to the trunk).
- three.js's `BokehPass` was not usable: it renders depth again with `scene.overrideMaterial = MeshDepthMaterial`,
  which drops what the foliage's vertex shader does (falling petals would have their depth on the twig, hidden leaves
  at scale 0 would be in it at full size). Its `BokehShader` also blurs in proportion to |depth − focus| in metres,
  and does not keep a sharp subject from being washed over by the background.
- Instead (`post.ts`): the scene target carries a `DepthTexture` (resolved from the 4× MSAA buffer with the colour),
  and one gather pass along a spiral (after Dennis Gustafsson, "Bokeh depth of field in a single pass") with a
  thin-lens blur, radius = ½ × aperture × |1 − focus / depth|, at most 14 px of a 1080-high frame. A sample behind the
  pixel may blur onto it at most twice the pixel's own blur.
- Snowflakes (`Points`) did not write depth (`depthWrite: false`): the depth under a flake was whatever lay behind it,
  so a flake would have been blurred as the background. They now write depth where their sprite is not faint
  (`discard` below alpha 0.35).
- Snow bokeh was invisible at first: the flakes were capped at 6 px (against white discs next to the camera, step 4),
  and a 3 px flake spread over a 15 px disc keeps 4 % of its light: nothing against a bright winter sky. With depth of
  field on, the cap is 4 % of the frame's height, so flakes near the camera keep their size and the blur makes discs of
  them. First snow has aperture 0.016.
- Cost: full size, 82 samples a pixel, it added 3.5 ms at DPR 1 and 25 to 35 ms at DPR 2. The blur now runs at no
  more than 1080 rows (a half-float target with how far blur reaches in alpha) and a composite at full size takes the
  sharp picture where blur reaches less than about a pixel. Playing film mode, 600 frames from each of 0.17, 0.33,
  0.74: DPR 1 none over 16.8 ms; DPR 2 median 16.7 ms, 7 to 11 % of frames at 33 ms. A 1080p export gets the blur at
  full size.
- The back-to-back bench was not reliable here: in film mode at 0.76 its median (3.7 ms at DPR 1, 4.1 at DPR 2) was
  below free mode, with a p95 of 23 to 41 ms. Some frames' `readPixels` returned before the GPU had finished, and the
  work landed on later frames. Not explained; pacing while playing was measured instead.

### Checking the camera (film.ts through `Stage.filmTrack`)

Film mode's camera sampled 60 times a second over the whole timeline (4140 moments), without drawing:

| shot | speed max m/s | acceleration max m/s² | turning max °/s |
|---|---|---|---|
| growth | 3.86 | 2.19 | 8.1 |
| thaw | 1.40 | 0.42 | 3.3 |
| blossom | 1.27 | 0.74 | 8.4 |
| petals | 1.20 | 0.49 | 5.7 |
| leaves | 2.30 | 1.33 | 8.9 |
| into the light | 0.39 | 0.14 | 2.8 |
| turning | 2.07 | 0.66 | 6.1 |
| leaves fall | 0.42 | 0.11 | 2.2 |
| first snow | 1.22 | 0.49 | 5.4 |
| winter sun | 0.97 | 0.31 | 2.9 |

- Continuity within a shot: the largest change of velocity between neighbouring samples is 1.6 to 2.1 × the median
  change in every shot (no step). Without a cut: the growth hands over to the year at 9 s with velocity (1.12, 0.13,
  −0.72) before and (1.15, 0.12, −0.77) m/s after; the seam, inside the thaw shot, (1.15, 0.12, −0.76) and (1.15,
  0.12, −0.77).
- What the check found and what changed:
  - A frame at 13.2 s showed the thaw shot's first pose for one frame (553 m/s). The year there is 0.0699…, and
    0.0699… + 1 rounds to 1.07, so it was in no shot's window and fell through to a default. A shot is now found by
    starts alone (the last start at or before the year, else the one across the seam): no gap is possible.
  - The growth arrived at the year at rest while the thaw shot was moving at 1.15 m/s: a jolt at 9 s. The growth now
    heads for the thaw shot as it would be before year 0 (run backwards), and arrives with the weight flat, so with the
    thaw shot's position and velocity.
  - Holding the thaw shot's first pose before its start, then letting it move, kicked the growth at 4.8 s (8.9 m/s²);
    the move now runs on backwards at its starting slope: 2.2 m/s².
- Framing: each shot names the points of the tree it keeps (`keep`: the foot of the trunk, the top), projected to the
  screen and checked against the 90 % safe area (|x|, |y| ≤ 0.9 in normalised device coordinates). The subject in focus
  is the point looked at or on the line to it, so it is always at the centre; checking it says nothing. Found: the
  foot of the trunk left the frame in the petals shot from 18.3 to 23.4 s (to 1.03): looking up less (3.3 and 3.2 m
  instead of 3.6 and 3.8). Now nothing leaves the safe area; the tightest are the petals shot (0.86) and leaves fall
  (0.85). Blossom and into the light keep nothing: they are inside the crown by design.

### The export that stopped

- The first full film export stopped with only "Node.js v24.19.0" left in its output (`tail -2` cut off the rest).
  Its Chrome was still running an hour later (the script threw before it killed Chrome), with the page still open:
  attached to it over the DevTools protocol, the page had no canvas and no `window.__lab`, and its log held one error,
  `Failed to load resource: net::ERR_FAILED` for `/node_modules/.vite/deps/three_addons_postprocessing_TexturePass__js.js`.
  One module request failed, the app never started, the script waited 30 s and threw "the page did not get ready".
  The version in that URL was the current one and the file loads fine; why the request failed once was not found, and
  it has not happened again (a 1 s export and a full one right after went through).
- Three Chrome processes left by failed scripts (this export and two screenshot scripts) had been rendering the scene
  in the background for an hour. They doubled every measurement taken meanwhile (free mode 11 to 24 ms instead of 3 to
  10); those numbers were thrown away and measured again.
- `scripts/export-video.mjs` now: collects the page's errors and exceptions and prints them with any failure; loads the
  page a second time if it does not get ready; stops if the page navigates (a dev server reload), crashes, or loses its
  WebGL context during the export; and on any exit kills Chrome and ffmpeg and removes the profile.
- Run again in full with the output kept: 2070 frames in 23 min, 210 MB, no error, nothing left running. The frames
  around 13.2 s go from the thaw shot straight to the blossom shot.

## Current files (frontend/src)

Steps 2 and 3 name files that later steps replaced: `looks.ts` became `scene/seasons.ts` (light and colour per
season) and `scene/calendar.ts` (the clock and every timing); `leaves.ts`, `leaf-material.ts` and `litter.ts` became
`scene/foliage.ts` (placement), `scene/timetable.ts` (times, fall, light per item), `scene/foliage-material.ts` (one
shader for leaves, blossoms and petals) and `scene/timetable.worker.ts`.

- `stage.ts`: renderer, camera, the clock, growth, turning, the render loop, `bench`.
- `scene/tree.ts`, `scene/tree-geometry.ts`: the tree as data, then tubes (with `aPath`, `aCenter`) and twig lines.
- `scene/bark.ts`: wood, snow on it, the opening growth. `scene/landscape.ts`: sky (its shader also lights the
  scene) and ground. `scene/environment.ts`: the sky as `scene.environment`, redone at fixed keys.
- `scene/post.ts`: HDR target, bloom, tone mapping, vignette.
- `scene/film.ts`: film mode, the shot list and the camera at any moment.
- `scene/crown-light.ts`: the light grid. `scene/textures.ts`: canvas pictures. `scene/snowfall.ts`: flakes.
- `scene/sizes.ts`: quad sizes and blocking areas shared with the worker. `scene/random.ts`: seeded streams, `hash01`.
- `../scripts/export-video.mjs`: the video export (`pnpm export`).

## Open questions

- How many leaves are needed for a full crown: about 53,000 quads at 1.7 × leaf size look full. Cost on an M2 is
  small (step 6): a whole frame of 616k triangles takes 4 to 8 ms.
- Hidden items are still drawn (winter costs 80 % of spring). Splitting instances by season, or `count` per season,
  would save GPU time if it is ever needed; at 4 to 8 ms a frame it is not.
