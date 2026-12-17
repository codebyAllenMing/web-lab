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
   **Stop here for the user to judge the camera.**
2. The user gives that render to an image model: same camera, fill in the detail. That image is the reference.
3. Enrich the scene toward it, then the animation, then the viewer.

In 0002 the images came first and the camera had to be solved back from them.

## Scene and script (agreed with the user, 2026-12-16)

A rainy morning, about half past five, not yet light. The room of a young woman who draws; nobody is in it,
only traces: the quilt folded back, the desk lamp still on.

- Camera: the near right corner, looking diagonally at the far left corner. Window in the left wall with the
  desk and its chair under it; the bed along the far wall, head toward the corner, its foot cut by the right edge;
  a low bookcase in the corner between them. The far wall above the bed stays mostly empty: it is the stage for
  the light. (Rearranged by the user on seeing the blockout. First agreed: window in the far wall, bed along the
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

## For the session that builds it

- Steps 1 and 2 of "Order of work" are done (blockout; `reference/car.png`). Step 3: the furnished still is built,
  see "Furnished room", and so is the animation with its sound, see "Animation". Next: the viewer (HTTPS, port 30003).
- Experiment 0002 has a working ray caster, G-buffer, shot tool and viewer. No imports between experiments, but
  its files may be copied in and trimmed; say here which ones. Read its code and the "Rendering" part of
  `KNOWLEDGE.md`, not its 1,800 lines of notes.
- The user is careful with tokens: one agent at a time if any, at most two render-look-change rounds before
  showing a result, small crops instead of full frames. In 0002 the user preferred Claude Fable 5.2 for objects.
- Always look at a rendered image before saying that something looks right.

## Blockout (2026-12-16)

Picture size decided by the user: portrait 4:5, 270x338, so 1080x1352 at 4x (a 1080x1350 export crops 2 rows).

- From 0002, trimmed: `camera.py`, the slab test of `shapes.py`, `tone_map` and `enlarge` of `post.py`,
  `.python-version`. The light is new.
- Camera: (2.95, 1.45, 0.15), yaw -36, 56 degrees wide, eye level at 37 % by lens shift. Higher values give the
  ceiling too much of the picture.
- Window (the user found the first, a plain cross in the far wall, ugly): now in the left wall, two casements of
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
- Camera and arrangement accepted by the user on 2026-12-16: do not move them any more, the reference image is made
  from this render.
- The open sketchbook and the pencils lie on the round rug in the foreground (the user's decision): on the desk,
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
  each car's distance and speed. Checked by numbers only; the user's ear decides.

## Second room (2026-12-17)

The user decided to redo the room inside this experiment: new camera, new layout, all objects new. Until the camera
is accepted the first version stays untouched in `room/`; the new one is `tools/blockout.py`, which uses only its
tools (shapes, camera, tone map).

- The first try followed the user's reference picture only loosely and was rejected. The second reads every place off
  it: the camera from the rim of a round table and the window sill, then `on(u, v, y)` and `deep(u, v, d)` turn a
  point of the picture into a place in the room. The picture itself is private (`private/room-ref.png`).
- 9:16 (270x480). Window opposite the camera, upstairs, dusk over a city. Desk and instant photos on the left, bed
  under the window, sofa on the right, round table in the middle, a second desk with a sketchbook as foreground.
- Camera (1.64, 1.40, 0.10), yaw -6, 58.5 degrees wide, eye level at 39 %; ceiling at 3.4 m.
- Many small lamps: six with shadow rays, the string lights as lamps without shadows. About 50 s at 3x3 rays.
- No writing in the picture (the user's decision), a heart as the neon sign; but the book in front has a real title,
  chosen by the user, on a cover of our own design. Its two fonts are those of macOS.
- Camera and layout accepted by the user on 2026-12-17: do not move them any more.
- A white cat lies on the floor beside the round table, after a photo given by the user. Pink bedding with a rabbit and
  a round white bird: the user showed a product with licensed characters, the ones here are drawn by us in that mood.
  The drawings on top of the bed are 2.6 times as long as wide, because the camera sees it at 14 degrees.
- A handwritten letter on the sketchbook and its envelope: the writing is made of strokes that say nothing.
- Neatly folded clothes on the bed (the user's wish).
- It is `room/` since the camera was accepted; the first room is in the git history (up to commit 57a33ea).

## A day in a minute (2026-12-17)

The user replaced the passing cars as leading light by the course of a day: dusk, blue hour, a rainy night, sunrise,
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
- The steam over the hot chocolate stays all day although nobody is there to make it: the user wants it.
- Marks pressed into the sketchbook (`Renderer.marks`, optional, from `private/`): light and shade of a groove, 5 % strong,
  24 % for the few seconds in which everybody watches the cat wake up.
- A small toy owl beside the laptop, our own design, chosen by the user out of three: round, brown, asleep, a pink ribbon.
- The city needs walls, edges and panes of its own by day (`City._walls`): at night the lit windows alone carry it, and
  without them the houses were flat patches of colour.
- One of the instant prints on the wall is optional too (`private/print.png`); without it the print is drawn like the rest.
- The room's rays for corner light are too few for the contact shadow of the cup; it is painted into the desk's colour.
- Sound: levels were set by numbers only; the user's ear decides.
- Music: two tunes synthesised here were not liked, and a folk band was too busy for the room. `tools/music.py` fits a
  recorded lo-fi track of the user's own choice (`private/music.mp3`, not in the repository) to the loop. At 72 beats a minute
  18 bars are exactly 60 s, so nothing is stretched. Its chords go round in four bars and 18 is not a multiple of four: the
  two bars that do not fit are hidden where the track's own ending dies away in the rainy night. Tempo, bar lines and
  like bars were found from onsets and chroma with NumPy.

## Not decided

- Books: the user asked for books of the deep-conversation kind. Proposed: a small stack on the floor by the bed
  and one left open face down on the quilt, a ribbon marking the page; invented plain covers, no real titles.
