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

- Camera: the near right corner, looking diagonally at the far left corner. Window in the far wall, bed along
  the left wall, bookshelf on the right, the desk's corner in the foreground. The left wall above the bed stays
  mostly empty: it is the stage for the light. Ground floor, so headlights come in slightly from below.
- Desk: steaming hot chocolate, a small cake with one candle, lamp, coloured pencils, a sketchbook open on a
  half-finished drawing of the toy rabbit. Bed: quilt, cushions, the toy rabbit in a small party hat. Also a
  sheer curtain on one side of the window, a plant, a cardigan on the chair, a round rug, slippers.
- Colours: cream, pale wood, dusty pink, sage green; blue morning light against warm lamp light.
- **The leading light is the headlights**: they push the shadow of the window bars across the left wall, then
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

- Start with step 1 of "Order of work" (the blockout) and stop for the user's judgement. Nothing is built yet;
  there is no `pyproject.toml` either (Python conventions: the repo's `CLAUDE.md`; model: experiment 0002).
- Experiment 0002 has a working ray caster, G-buffer, shot tool and viewer. No imports between experiments, but
  its files may be copied in and trimmed; say here which ones. Read its code and the "Rendering" part of
  `KNOWLEDGE.md`, not its 1,800 lines of notes.
- The user is careful with tokens: one agent at a time if any, at most two render-look-change rounds before
  showing a result, small crops instead of full frames. In 0002 the user preferred Claude Fable 5.2 for objects.
- Always look at a rendered image before saying that something looks right.

## Not decided

- Picture size: portrait 4:5 proposed (270x338, so 1080 wide at 4x). The user has not answered; ask before the
  blockout.
- Books: the user asked for books of the deep-conversation kind. Proposed: a small stack on the floor by the bed
  and one left open face down on the quilt, a ribbon marking the page; invented plain covers, no real titles.
- Sound: not discussed.
