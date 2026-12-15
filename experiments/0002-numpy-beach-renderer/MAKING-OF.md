# How this was made

A one-minute loop of a beach hut's veranda from morning to night, in which every pixel and every sound
sample is computed by Python and NumPy. This page explains how the picture is produced, how the project
was built, and which AI models did which part. `README.md` says how to run it; `NOTES.md` is the full
working record.

## How the picture is computed

The renderer is about 4,000 lines of Python. It has no GPU code and no 3D library: only NumPy arrays.

1. **The camera never moves.** So what each of the 320x180 pixels looks at never changes either. At
   start-up one ray per pixel is cast into the scene, and the result is stored per pixel: the position
   in space, the surface direction, the material. This is a G-buffer.
2. **Each frame only the light is recomputed.** With the geometry already known, a frame is a few array
   operations over those buffers: sunlight and its shadows, light from the sky, light bounced off the
   sand, the lantern at night. That is why plain Python manages a frame in about 0.16 s.
3. **Things that move are re-cast in a small region.** Palm fronds, the lantern, the thatch fringe and the
   straw are a few hundred small shapes, each cast again only inside the rectangle of screen it covers.
4. **Small motion is painted, not modelled.** Waves, foam, clouds, the ice and bubbles in the drink, the
   ship: each object repaints its own pixels every frame, using the positions stored in the G-buffer.
5. **One clock drives everything.** A position in the loop gives the scene's hour, and the hour gives the
   sun, the moon, the sky's colours, the wind and the events (the sailboat, the ship, the lantern). The
   sound is synthesised from the same clock, so a wave is heard when it is seen.
6. **The loop closes.** Everything that moves makes a whole number of cycles in 60 s. The last frame is
   followed by the first without a jump, which was checked by comparing every neighbouring pair of the
   1,800 frames.

Some of it is not physics, and says so in the code: the moon is placed by hand (a real one would cross
the view in a second of the compressed night), the dappled shade on the deck is a pattern rather than a
tree's shadow, and the orange glow under the glass at sunset is painted where the picture wants it.

## What it runs on

| | Version | Used for |
|---|---|---|
| Python | 3.13 (built and run on 3.13.13) | everything |
| NumPy | 2.5.5 | all of the rendering and all of the sound |
| Pillow | 13.0.0 | reading and writing images, the text of the exported video |
| uv | 0.12 | the interpreter, the environment and the lockfile (`uv.lock` pins the versions above) |
| ffmpeg | 7.1 | only `tools.export`: encoding the frames and the sound into a video |

The Python standard library does the rest: `wave` writes the sound files, `http.server` and `ssl` serve the
viewer. Built on a MacBook Air M2; nothing in it is specific to that machine except the system font the
exported video uses for its code panel.

## How it was built

The idea comes from a public creative-coding post: a pixel-art room over one day, rendered by about a
thousand lines of Python, with its own code scrolling underneath. Only the method was taken from it. The
scene, the script and the three reference images are this project's own.

- **Reference images first.** Three pictures of the scene (afternoon, sunset, night) were generated and
  became the target. Everything was then measured against them: positions in per cent of the image,
  colours sampled at the same points in the reference and in the render.
- **A plan with a contract.** One file per object (sky, veranda, palm, shore, table, lantern, boats), all
  implementing the same four methods, on top of a shared core. This let the work be done in six phases,
  one object at a time, each looked at before the next began.
- **Six phases.** The core and the sky; the veranda; the palm and the shrubs; the sand and the sea; the
  table, the drink, the lantern and the boats; reflections on the sea and the dot-matrix look. After
  that: the ship redrawn, the sound, the drink's motion, and the export to video.
- **What went wrong on the way** is kept in `NOTES.md`, because it is the useful part: clouds described
  instead of measured (rejected and redone), wood that glowed neon in the morning (the light was wrong,
  not the wood), a real tree's shadow racing across the floor (replaced by a slow pattern), a veranda that
  turned pink at night (cold light under warm light).

## Who did what

**The person** chose the idea, the scene and the script, made the reference images, set the plan's
limits, and judged every result: rejected the first clouds, asked for the ship to be recognisable and to
smoke, for the drink to move, for the music to be lighter and for its lead instrument to be changed. The
sound was judged entirely by ear, which no model here could do.

**AI models wrote all of the code and the notes**, working in Claude Code (Anthropic's coding tool):

| Role | Model | Did |
|---|---|---|
| Coordinator, first part | Claude Opus 5.5 | The environment, the plan's briefs, the first review loop, and a first rewrite of the clouds |
| Coordinator, from the clouds on | Claude Fable 5.2 | The clouds as they are now, every later change to the core's lighting, the ship, the sound, the drink's motion, the export, and all briefs and reviews of the workers' results |
| Workers, one per phase | Claude Fable 5.2 | The core and the sky's first version, the veranda, the palm and shrubs, the shore and sea, the table, drink, lantern and boats, the reflections and the dot matrix |
| Checker, three reviews | not recorded | Read-only reviews after phases 1 and 5; found, among others, two jumps in the animation |

The checker's model was not set when it was dispatched and was not written down, so it is not claimed
here. The six worker runs used roughly 1.5 million tokens between them; the coordinator's own use was not
measured.

**The reference images** were generated with ChatGPT's image tool. They are the target the renderer aims
at and are not part of the output: no pixel of the loop comes from them.

## What to keep in mind when reading the result

- The code panel in the exported video shows real source, the function most at work at each hour of the
  scene, but the bar moving down the lines is staging: every frame runs all of it.
- The picture is judged at about nine tenths of the way to the references; each phase's section in
  `NOTES.md` lists what is still off.
- The last phase, the sound and the export were not reviewed by the checker.
