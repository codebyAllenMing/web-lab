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

- Step 1 of "Order of work" (the blockout) is done and accepted, see "Blockout" below. Next is step 2, which is
  the user's: a reference image made from `car_-3.5.png`.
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
  Cake and cup stay on the desk as stand-ins. Not in yet: desk lamp, slippers, toy rabbit, curtain.

## Not decided

- Books: the user asked for books of the deep-conversation kind. Proposed: a small stack on the floor by the bed
  and one left open face down on the quilt, a ribbon marking the page; invented plain covers, no real titles.
- Sound: not discussed.
