# NOTES: 0003 rainy-room

For whoever resumes this experiment.

## Sources studied

- "waiting room", https://awesomeslop.terrydjony.com/art/028-waiting-room
- "christmas eve", https://awesomeslop.terrydjony.com/art/030-christmas-eve
- Source of both: https://github.com/terryds/awesomeslop (`arts/028-*`, `arts/030-*`). The repo states no
  licence (checked 2026-12-16): learn the method from it, copy no code. Scene and composition here are our own.

## What is new compared with 0002

- **Corner occlusion.** From every visible point, about 24 short random rays (about half a metre); the share
  that hits nothing is how open the point is. Nothing static moves, so it is worked out once and multiplied
  into the ambient light of every frame.
- **Bounce light that follows the lit patch.** Each frame: find the pixels the moving light hits directly, take
  their mean position and mean colour, and put one invisible lamp there. One lamp stands for the whole patch;
  with two separate patches it sits between them, which is wrong but hard to see.
- **Mirror reflections.** Floor and table pixels cast their mirror ray at the window and the lamps.

0002 looked flat mainly for lack of the first two.

## Order of work

1. Blockout: walls, window, bed, desk as plain boxes, with occlusion and one passing car. Stills only.
   **Stop here to judge the camera.**
2. A reference image is made from that render: same camera, with the detail filled in.
3. Enrich the scene toward it, then the animation, then the viewer.

In 0002 the images came first and the camera had to be solved back from them.

## Scene and script (settled 2026-12-16)

A rainy morning, about half past five, not yet light. The room of a young woman who draws; nobody is in it,
only traces: the quilt folded back, the desk lamp still on.

- Camera: the near right corner, looking diagonally at the far left corner. Window in the left wall with the
  desk and its chair under it; the bed along the far wall, head toward the corner, its foot cut by the right edge;
  a low bookcase in the corner between them. The far wall above the bed stays mostly empty: it is the stage for
  the light. (Rearranged after seeing the blockout. First plan: window in the far wall, bed along the
  left wall, a tall bookshelf on the right and the desk's corner in the foreground.) Ground floor, so headlights come in slightly from below.
- Desk: steaming hot chocolate, a small cake with one candle, lamp. Rug in the foreground: a sketchbook open on a
  half-finished drawing of the toy rabbit, coloured pencils. Bed: quilt, cushions, the toy rabbit in a small party hat. Also a
  sheer curtain on one side of the window, a plant, a cardigan on the chair, slippers.
- Colours: cream, pale wood, dusty pink, sage green; blue morning light against warm lamp light.
- **The leading light is the headlights**: they push the shadow of the window bars across the far wall, then
  the room goes quiet again.
- Loop of 30 s; the hour does not advance, so the end meets the start. Three cars, unevenly spaced and not all
  from the same side: (1) only the window's shadow, (2) writing on the fogged glass lights up, (3) the
  rabbit's shadow on the wall waves, while the rabbit itself does not move.

How:
- Window bars: real shadow rays. Raindrop shadows: a mask that flows down, multiplied into the light (real
  refraction per drop would be too slow).
- The waving shadow: shadow rays test a second rabbit with a raised arm; camera rays keep the first. Small and
  under a second, or it turns from sweet to eerie.

## Private data

The writing on the glass and the date on the wall calendar are personal. They live in `private/` (git-ignored):
read `private/README.md` first, it says what they are and where they go. Do not describe them in any committed
file. The renderer must run without that folder and simply leave them out.

## Resuming

- The experiment is closed. The result is the second room, see "Second room" and "A day in a minute"; "Blockout",
  "Furnished room" and "Animation" describe the first one, which is in the git history. The viewer (HTTPS, port 30003)
  was not built: the result is a video.
- Experiment 0002 has a working ray caster, G-buffer, shot tool and viewer. No imports between experiments, but
  its files may be copied in and trimmed; say here which ones. Read its code and the "Rendering" part of
  `KNOWLEDGE.md`, not its 1,800 lines of notes.
- Always look at a rendered image before saying that something looks right.

## Blockout (2026-12-16)

Picture size: portrait 4:5, 270x338, so 1080x1352 at 4x (a 1080x1350 export crops 2 rows).

- From 0002, trimmed: `camera.py`, the slab test of `shapes.py`, `tone_map` and `enlarge` of `post.py`,
  `.python-version`. The light is new.
- Camera: (2.95, 1.45, 0.15), yaw -36, 56 degrees wide, eye level at 37 % by lens shift. Higher values give the
  ceiling too much of the picture.
- Window (the first, a plain cross in the far wall, was ugly): now in the left wall, two casements of
  three panes, a casing, a sill. The street runs along the left wall, 5.2 m out.
- 3x3 rays per pixel, averaged before the tone map; one ray left the window's thin edges as broken bright dashes.
- Static light (occlusion, sky through the window as 25 small lamps) takes about 55 s once at 3x3 rays (5 s at
  one ray: `--samples 1` for a quick look); a frame with a car about 0.7 s.
  Both have random rays per pixel, then an average over neighbours on the same flat surface.
- The lamps of the car are 0.14 m apart, not a real 1.4: wider, each window bar casts two separate shadows and
  the pattern is hard to read. They are 0.80 m up, below the sill. As the car drives
  away from the camera (street z rising) the patch grows and moves right along the far wall and touches the
  ceiling by z = -2.
- The bounce lamp near the ceiling made a hot spot there; a larger softening term (`r2 + 0.9`) calmed it.
- Camera and arrangement are final since 2026-12-16: do not move them any more, the reference image is made
  from this render.
- The open sketchbook and the pencils lie on the round rug in the foreground on purpose: on the desk,
  2.5 to 3 m away, a pixel is about 1 cm and the drawing would have been 25 pixels wide; here it is about 65.
  Cake and cup stay on the desk.

## Furnished room (2026-12-16)

- The reference kept the blockout's layout to within a few pixels, so positions were read off it by sending rays
  through its pixels onto a plane of the room (desk top, floor, wall). This is what "scene first" bought.
- `room/shapes.py`: every shape is a box in a frame of its own, with a box, disc, ellipsoid or distance function
  (Sdf) inside. Soft things (rabbit, quilt, cushions, cardigan, slippers, mug) are Sdf. Shapes come in groups with a
  common bounding box, and rays run in chunks on threads (NumPy releases the GIL): the furnished room traces
  in 27 s at 3x3 rays, the blockout took 76 s (part of the gain is fewer rays per point: 8 for occlusion, not 24).
- `room/light.py`: the light that does not move is traced once and cached in `out/cache/` under a hash of the
  geometry files **only**. Tracing code in `light.py` is not in the hash: after changing it, delete `out/cache/`.
  Colours live in `palette.py` and `Look`; changing them costs under a second. A frame with a car: about 0.3 s.
- Lamps: desk lamp in a cone; the lit desk top as a wide lamp of its own; the window; the candle (kept apart, to
  flicker); an invisible fill in the middle of the room without shadows, for faces turned to the camera.
- The car's lamp is now one wide lamp: each of a pixel's 9 rays looks at its own spot of it, the same in every
  pixel. Random spots gave a ragged edge.
- Mirror light so far: the window and the desk lamp on floor and desk top, as a soft gloss.
- The street behind the glass, the curtain and the steam are painted in image coordinates (`room/outside.py`);
  they already take the loop position t.
- A sheet's slanted edge must be continuous: a step in an Sdf's outline shows as a black hole.
- Against the reference (`--compare`): most places within about 30 % in linear light. Still darker than it: the
  chair seat (a third of it), the cream pillow (half), the middle of the floor (0.6). The far wall is a little too bright.

## Animation (2026-12-16)

- `room/traffic.py` is the script: where each car is at each second. Picture and sound both read it. A car still
  leaving at second 30 goes on at second 0.
- Car 1 (5.2 s) leaves along the far wall. Car 2 (12.4 s) comes toward the camera: its beam shines through the
  glass at us, and mist and water scatter light mostly onward, so only this car makes the glass glow. Its patch falls on
  the wall behind the camera, where no pixel can find it; `Renderer.behind` works that bounce out from the window.
- Car 3 (23 s) is a van with lamps at 1.5 m. An ordinary car's beam (0.8 m) rises from below the sill and passes
  over the rabbit's head. It slows to 0.7 m/s by the window; at 6 m/s the light is on that spot for a third of a second.
- The waving shadow is a flat cut-out (`bed.puppet`) that only the van's light meets, and only on the far wall; a
  ray's crossing with its plane is one test, cheaper than a second rabbit in the scene. It stands nearer the wall than
  the toy, or the shadow would fall outside the picture. First try, 1.75x with the toy's hanging ears: the ears
  read as shoulders, a headless giant. Now 1.4x with the ears held out.
- Rays only start for points whose line to the lamp crosses the window opening.
- Rain on the glass is one function of the place on the glass (`outside.drops`): seen directly and as shadows on
  the wall. The shadows use the middle of the lamp, not its width, which would blur them away.
- Everything that moves makes a whole number of periods in the loop; noise tables are read modulo that period.
- The private pictures are `private/glass.png`, `wall.png`, `frame.png` and `card.png`, read by `room/extras.py`; each may be
  missing. The frame and the card on the desk are part of the room; without
  their pictures they show a plain evening sky and blank paper. The frame is about
  14x18 pixels: a face reads by its large shapes (hair, scarf), handwriting on it does not.
- Sound (`tools/audio.py`): noise shaped on the whole loop, so it has no seam; tyre hiss, spray and engine follow
  each car's distance and speed. Checked by numbers only; the ear decides.

## Second room (2026-12-17)

The room was redone inside this experiment: new camera, new layout, all objects new. Until the camera
is accepted the first version stays untouched in `room/`; the new one is `tools/blockout.py`, which uses only its
tools (shapes, camera, tone map).

- The first try followed the reference picture only loosely and was rejected. The second reads every place off
  it: the camera from the rim of a round table and the window sill, then `on(u, v, y)` and `deep(u, v, d)` turn a
  point of the picture into a place in the room. The picture itself is private (`private/room-ref.png`).
- 9:16 (270x480). Window opposite the camera, upstairs, dusk over a city. Desk and instant photos on the left, bed
  under the window, sofa on the right, round table in the middle, a second desk with a sketchbook as foreground.
- Camera (1.64, 1.40, 0.10), yaw -6, 58.5 degrees wide, eye level at 39 %; ceiling at 3.4 m.
- Many small lamps: six with shadow rays, the string lights as lamps without shadows. About 50 s at 3x3 rays.
- No writing in the picture (on purpose), a heart as the neon sign; but the book in front has a real title
  on a cover of our own design. Its two fonts are those of macOS.
- Camera and layout are final since 2026-12-17: do not move them any more.
- A white cat lies on the floor beside the round table, after a photo. Pink bedding with a rabbit and
  a round white bird: the model was a product with licensed characters, the ones here are our own drawings in that mood.
  The drawings on top of the bed are 2.6 times as long as wide, because the camera sees it at 14 degrees.
- A handwritten letter on the sketchbook and its envelope: the writing is made of strokes that say nothing.
- Neatly folded clothes on the bed.
- It is `room/` since the camera was accepted; the first room is in the git history (up to commit 57a33ea).

## A day in a minute (2026-12-17)

The course of a day replaced the passing cars as leading light: dusk, blue hour, a rainy night, sunrise,
day, and dusk again, in 60 s. The cat falls asleep at night and wakes when the sun reaches it.

- `room/day.py` is the script: looks of the sky, course of the sun, when each lamp burns, rain, poses of the cat.
- `room/light.py` traces once, without colour, how open each point is to the window, to the room and to each of seven
  lamps; an hour of the day is five colours for these (`HOURS`), a lamp is switched by a factor. Only the sun needs new
  shadow rays in every frame, and only where its line crosses the window opening: a frame takes about 0.1 to 0.3 s.
- The sun stands low all day. It rises on the left, so its light starts on the right wall and reaches the cat on the
  floor toward noon (second 43 to 51).
- The cat (`room/cat.py`) has joints: a pose is a vector of points, and between two poses it is their blend. It sits on the
  sill at dusk, comes down after dark, sleeps on the floor, is woken by the sun and goes back up by way of the bed.
  Walking adds a step cycle whose length is fitted to the way, so it starts and ends on its feet. On the sill
  it is 20 % larger than on the floor, or it would be lost; it grows during the leap.
- Every pose is traced again in a rectangle round the cat, and only the rays that differ from the empty room are kept.
  Random numbers belong to the camera's rays, not to the layer, so the grain does not change between poses.
- The cache key covers the files that shape the room, not `cat.py`: after changing `cat.shape`, delete `out/cache/`.
  Rendering with another `--samples` deletes the cache too.
- The steam over the hot chocolate stays all day although nobody is there to make it: on purpose.
- Marks pressed into the sketchbook (`Renderer.marks`, optional, from `private/`): light and shade of a groove, 5 % strong,
  24 % for the few seconds in which everybody watches the cat wake up.
- A small toy owl beside the laptop, our own design, chosen out of three: round, brown, asleep, a pink ribbon.
- The city needs walls, edges and panes of its own by day (`City._walls`): at night the lit windows alone carry it, and
  without them the houses were flat patches of colour.
- One of the instant prints on the wall is optional too (`private/print.png`); without it the print is drawn like the rest.
- The room's rays for corner light are too few for the contact shadow of the cup; it is painted into the desk's colour.
- Sound: levels were set by numbers only; the ear decides.
- Music: two tunes synthesised here were not liked, and a folk band was too busy for the room. `tools/music.py` fits a
  recorded lo-fi track (`private/music.mp3`, not in the repository) to the loop. At 72 beats a minute
  18 bars are exactly 60 s, so nothing is stretched. Its chords go round in four bars and 18 is not a multiple of four: the
  two bars that do not fit are hidden where the track's own ending dies away in the rainy night. Tempo, bar lines and
  like bars were found from onsets and chroma with NumPy.

## The cat's motion, revised (2026-12-17)

Watched again after the experiment was closed: the paws slid while walking, and the leaps stopped dead at every key
and fell in slow motion. Only `room/cat.py` changed, in two stages: first the leaps, the size and the heading of a
walk; then the paws, planned in the room.

What was wrong, measured by a script that samples `state()` (numbers before → after):

| | Before | After |
|---|---|---|
| Paw on the ground, largest speed in the room, walk at 14.0 s / 46.6 s | 0.51 / 0.65 m/s | 0.001 / 0.001 m/s (first stage: 0.51 / 0.42) |
| Same, turning on the spot at 10.5 s (sill) / 15.8 s | 1.07 / 0.54 m/s | 0.04 / 0 m/s (per frame; on the sill it shrinks meanwhile) |
| Body moving sideways to its heading, same walks | 0.03 / 0.28 m/s | 0 / 0 |
| Vertical acceleration in the four leaps | -4.6, -5.2, -8.0, -7.8 | -9.8 each |
| Time in the air | 0.35, 0.35, 0.40, 0.32 s | 0.32, 0.34, 0.39, 0.36 s |
| Speed at take-off, before → after the key (sill, bed, floor, bed) | 0.02 → 1.36, 0.02 → 1.46, 0.03 → 1.48 (+2.65 up), 0.02 → 1.10 (+2.36 up) | continuous: 1.47, 1.50, 1.51 (+2.94 up), 0.98 (+2.72 up) |
| Speed at landing, before → after the key | 1.36 → 0, 1.46 → 0, 1.48 → 0.02, 1.10 → 0.01 | continuous: 1.47, 1.50, 1.51, 0.98, and the downward speed too |
| Largest acceleration of the place near the leaps | 327 m/s2 (speed jumping at keys) | 69 m/s2 (the landing on the floor) |
| Change of size while the cat moves | up to 0.01 per 1/300 s, 20 % over a leap | none |

The loop seam is unchanged: `state(0)` and `state(60)` are the same pose.

How:

- **Leaps are parabolas under g = 9.8.** The number in a leap's key is now how high the top of the leap lies above the
  key before; the second of the landing is worked out from it (`FLIGHTS`), so `KEYS` holds slightly different landing
  times than its source text (12.074, 13.491, 49.493, 50.659). `tools/audio.py` reads them from `KEYS`.
- **The body lies along the path** in the air: turned nose up or down about its middle so that the spine follows the
  tangent. Where that would push a paw into the sill, bed or floor at take-off or landing, the leap starts or ends that
  much higher (up to 8 cm).
- **Push-off and landing join the flight with the same velocity** (cubic Hermite curves). Before take-off the cat
  waits, then speeds up into the leap; after landing it slows to a stop in about 0.1 s. While a paw is on the surface
  the body turns only as far as it has risen (`_fit`): it lifts its head as it pushes off, and levels out as it comes
  down on its fore paws.
- **Walking follows a curve** that leaves along the heading of the key before and arrives along the heading of the
  key after; the heading is the direction of the curve, so the cat no longer crabs. (The second walk first started at
  40 degrees, turned while the cat got up; since the stretch below it starts at 6, which the curve allows: it passes the
  round table at 0.57 m from its middle.)
- **Size changes only while the cat stays in one place**: it shrinks while it stands up and turns on the sill (10.0 to
  11.6 s) and grows while it sits down there (50.8 to 51.6 s), by time, not by height. So it is already small for a
  moment on the sill before it jumps. Scaling is about its place, so its paws shift up to 2 cm meanwhile.

Second stage, the paws (`_paws`):

- The first version reckoned a paw's step in the cat's own frame, so it stood still in the room only while the body
  went straight at a steady speed. It slid where the steps were scaled down for the first and last 10 % of a walk, and
  wherever the body turned.
- Now every print is a place in the room: where the paw would stand under the body half way through its time on the
  ground, with the body's place and heading at that moment of the path. The paw stays on it until it lifts, then swings
  to the next one. The leg joins the body as before (two bones whose knee gives way by the distance), which is enough
  as inverse kinematics here.
- At the ends: a print whose time on the ground began before the walk is where the paw stood, one that ends after it is
  where it will stand. So the first and last steps are short, and a step still in the air when the body stops is
  hurried to its end. Some paw is always in the air in a walk; the round starts 0.2 into its cycle (`START`) so that no
  paw stands much longer than in the middle of a walk. At 0 one hind paw would trail 15 cm and the leg would be
  stretched past its length.
- A turn on the spot uses the same prints, with the angle turned standing in for the distance walked.
- Checked: the longest leg is 0.211 m, both bones together 0.210 (standing: 0.175); the fastest paw in the air is
  2.4 m/s against 1.8 before, in the hurried first and last steps; no paw jumps where a walk or turn begins or ends
  (before: 2.2 cm at 15.8 s, from the old small steps of the turn).

The ambience (`out/audio/day.wav`) and the whole videos must be made again to follow the new landing times.

The stretch, redone:

- It read as leaning forward: the chest 11 cm up, fore legs propped at a slant, the head as high as the chest, and the
  fore paws sliding 13 cm forward along the floor while the body went down.
- Now the chest is 7 cm up, the fore legs lie flat along the floor (0.208 m from shoulder to paw, both bones 0.210),
  the rump is higher, the head is down between the paws and the eyes half shut. The fore paws step out one after the
  other, then the body pulls back; held for 0.8 s with the rump pushing back and trembling; on getting up the paws
  step back. No paw slides (up to 0.02 m/s, the hind paws as the body shifts).
- Times: up from lying 44.5 to 45.0, down to 45.7, held to 46.5, up to 46.9; the walk to the bed takes 1.7 s instead
  of 1.9 (up to 0.57 m/s) and ends at 48.6.
- Not possible without changing `shape`: a sagging back. The body is one capsule from pelvis to chest, so the back
  stays straight; a joint in the middle of it would change every pose of the cat and empty the cache.
- Left as it was: getting up from lying, the fore paws slide back about 10 cm (up to 0.2 m/s).
