# NOTES — 0002 numpy-beach-renderer

For whoever resumes this experiment. Process details: what was studied, decisions and why, open questions.

## What was studied

A public Instagram post (pixel-art, creative coding, Python):
https://www.instagram.com/p/Dgpy4mHB_lf/ — a country station waiting room in Japan over one day. Its
caption: every pixel is computed by a tiny 3D renderer of about 1000 lines of Python, the code scrolls
underneath while it plays, and it was made by an AI model aiming at a generated reference image.

Only the method is taken from it. The scene, script and reference image here are our own.

## The method, as read from the video (2026-12-12)

Seen directly: a fixed camera; a 24-hour loop with a HUD (`07:31 · sun 8° · motes 44`); sunlight through
window panes moving across the floor; lamps fading in at dusk; a glossy floor reflecting windows and lamps;
a low-resolution image shown through a dot-matrix mask; a code panel (`room.py`, `running · 30 fps`) whose
highlighted line and status bar (`08:43 · morning · sun 16° · through_windows()`) follow what is being drawn.

Read from the code on screen (function names and fragments): `sky(h, el, Lsun)`, `through_windows(P, L)`,
`flames(t, img, fire)`, `breathe(t, img)`, `clock(h, img)`, `outside(t, img, h, el, elm, L, C, zen, hor, amb)`,
and a lamp schedule built from `smooth(16.9, 17.2, hh)`-style ramps.

Inferred, high confidence:

- **Geometry once, light every frame.** `P` is an array of per-pixel world positions (`P[:, a]`, `len(P)`).
  With a fixed camera what each pixel sees never changes, so the scene is ray-cast once into per-pixel
  buffers (position, normal, material: a G-buffer) and every frame is vectorised lighting over those arrays.
  This is why pure Python can reach 30 fps.
- **Analytic light, not general ray tracing.** `through_windows` intersects the ray from each `P` along `L`
  with each window plane (`WIN`: wall, `u0, u1, v0, v1`, pane counts, mullion width) and tests panes and
  mullions. `sky` interpolates zenith and horizon colours between day and dusk from the sun elevation.
- **One clock.** The hour sets the sun direction, elevation, sky colours and lamp ramps; periodic motion uses
  `t / LOOP` so the loop closes.
- **Small animations paint pixels, not geometry.** `clock()` takes the pixels of the clock face
  (`np.flatnonzero(CLOCKF)`), maps them to face coordinates via `P`, and darkens those within a hand's width
  of the hand's segment. `breathe()` blends one row of the cat's back into the next. `flames()` draws tongues
  with sines over the stove window's pixels. This works because the motion stays inside a fixed pixel set.

Inferred, medium confidence: the floor reflection is a second ray from floor pixels (or a flipped copy of
the image above the floor). No code for it was seen.

From the caption: the evening train's headlight is likely the same `through_windows` with a moving point
light instead of the sun direction.

## Scene and script (agreed with the user, 2026-12-12)

- Seen from someone sitting on the wooden veranda of a small beach hut, looking west out to sea. Thatched
  roof edge and beams along the top, a wooden post on each side, a railing with X braces, a small wooden
  table with a fruit cocktail, a glass lantern hanging from the roof edge by the right post, shrubs either
  side beyond the railing, sand, waves, a coconut palm on the right leaning toward the sea, a straight
  horizon about 43 % from the top, clouds.
- Morning to night. Facing west: in the morning the sun is behind the camera and the palm's shadow points
  out to sea; at noon it is shortest; at sunset the sun sinks into the sea in front, with a golden path on
  the water and clouds lit from below; at night a moon, stars, a silver path, the lantern lit.
- A sailboat crosses during the day; a ferry with lights crosses from dusk into night.
- One sea breeze, shown four ways: palm fronds, the thatch fringe, the swinging lantern, drifting clouds.

How the method maps onto it: G-buffer for veranda, hut, table, sand, sea, palm, boats, with the sky where
rays miss; palm-frond shadows on sand and table in the role of the window mullions; the roof's shadow over
the veranda; the sea as the reflecting surface (sun, moon and boat lights); lantern and ferry as the lights
that come on; pixel-level animation for thatch, waves, the drink.

## Plan (agreed with the user, 2026-12-13)

Every agent working on this experiment reads this section first. It is the contract between them.

### Phases

One agent at a time, so the user can look at each result and stop at any point (token budget). All agents
run on Claude Fable 5.2; the coordinator writes the briefs, reads the reports and the rendered images.

| Phase | Agent | Delivers | Done when |
|---|---|---|---|
| 0. Environment | coordinator | `pyproject.toml`, `uv.lock`, `.python-version`; Python conventions in the repo `CLAUDE.md` | `uv run` works |
| 1. Core and sky | 1 | camera, G-buffer, shapes, lighting, shadows, clock with sky colours, clouds, sun, moon and stars (`objects/sky.py`), `tools/shot.py`, the web viewer | a test scene (floor, one post, one card) renders, compares with the reference and shows in the viewer |
| 2. Veranda | 1 | floor, posts, beams, railing, thatched roof edge | lines up with `afternoon.png` at 15:00 |
| 3. Palm and shrubs | 1 | palm (settled method below), shrubs | same |
| 4. Shore and sea | 1 | sand, sea, waves, shoreline | same |
| 5. Table, drink, lantern, boats | 1 | the small things | same |
| 6. Integration | 1 | the day's timeline, sea reflections, dot-matrix post-process | the whole loop plays in the viewer |
| Later | | mp4 export, code panel | not scheduled |
| Review | `lab-checker` | report | at the end of phase 1, after phase 5, after phase 6 |

Keeping the cost down (agreed with the user):
- Each brief allows at most two render-look-change rounds; what is still off goes in the report.
- Agents look at crops of their own object and one side-by-side image, not full-size frames.
- The coordinator looks at one side-by-side image per object.
- A palm demo by one agent used about 78k tokens in 10 tool calls; real objects will cost more.

### Fixed decisions

- Python 3.13 with `uv`. Dependencies: `numpy`, `pillow`. Nothing else without asking.
- Internal resolution 320x180 (6x = 1920x1080, so every pixel becomes an even 6x6 dot).
- The video loops seamlessly: 60 s at 30 fps = 1800 frames, one scene day. Most of the time goes to morning,
  afternoon and sunset; late night and dawn are compressed so the end joins the start.
- Offline rendering; budget about 0.5 s per frame for the whole scene. Real time is not a goal.
- Results are shown in a web page first, not as a video file: see "Viewer".
- Instagram layout is decided by the user at upload time and does not shape the scene.

### Layout

```
experiments/0002-numpy-beach-renderer/
  pyproject.toml  uv.lock  .python-version
  reference/                afternoon.png  sunset.png  night.png
  beach/                    the renderer (a Python package)
    config.py               resolution, loop length, constants
    camera.py               camera and one ray per pixel
    shapes.py               Plane, Box, Cylinder, Sphere, Card (plane + mask)
    gbuffer.py              the precomputed G-buffer
    clock.py                time -> sun, moon, sky colours, wind, events
    lighting.py             per-frame light and shadows
    scene.py                the list of objects (coordinator only)
    render.py               frame(t) -> image
    post.py                 tone map, dot matrix
    objects/                one file per object, each owned by one agent
      sky.py  veranda.py  palm.py  shore.py  table.py  lantern.py  boats.py
  tools/
    shot.py                 render chosen times; compare with a reference; one object only; debug views
    frames.py               render the whole loop (or a range) into out/frames/
    serve.py                the web viewer over HTTPS on port 30002
  viewer/                   the viewer page (static HTML + JS)
  out/                      rendered images (git-ignored)
```

Ownership, so that parallel agents never collide:
- Everything in `beach/` except `objects/`, and `tools/`, `viewer/`, belong to the core agent. Object agents do
  not edit them; a missing core feature goes in the report and the coordinator decides.
- `beach/objects/<name>.py` belongs to the one agent building that object.
- `beach/scene.py` is edited only by the coordinator, who registers an object once it is accepted.

### The object contract

```python
class SceneObject(Protocol):
    name: str

    def static_shapes(self) -> list[Shape]:
        """Geometry that never moves. Ray-cast once at start-up into the G-buffer."""

    def moving_shapes(self, s: State) -> list[Shape]:
        """Geometry that moves (palm fronds, lantern, boats). Re-cast every frame, only inside its screen bounds."""

    def lights(self, s: State) -> list[PointLight]:
        """Light this object gives off (lantern, boat lights)."""

    def paint(self, s: State, frame: Frame) -> None:
        """Small animations that change the object's own pixels (thatch fringe, foam): the clock-hand trick."""
```

An object implements only what it needs. Shapes come from the core; objects only combine them:

```python
Plane(point, normal, material)
Box(min, max, material)                    # may be rotated
Cylinder(a, b, radius, material)
Sphere(center, radius, material)
Card(origin, a, b, mask, material)         # plane + mask; mask(u, v) -> bool array
```

Every shape has one method, `intersect(origins, dirs) -> Hit` (distance, normal, uv), vectorised over a batch
of rays. Primary rays and shadow rays both use it, so a shadow always has the shape of what casts it.

Materials:

```python
Material(albedo, kind="diffuse")           # wood, sand, leaves
Material(albedo, kind="glass")             # the cocktail glass, the lantern glass
Material(albedo, kind="water")             # the sea; reflections come in phase 3
Material(albedo, kind="emissive")          # flame, boat lights
```

`albedo` is a colour or a function `albedo(P, uv)` for wood grain, thatch stripes and the like.

`State` is computed once per frame by `clock.py` and passed to every object, read-only:

```
t               position in the loop, 0..1
hour            scene clock, e.g. 15.25 = 3:15 pm
sun_dir, sun_color, sun_elevation
moon_dir, moon_color
wind(x, y, z, t) -> strength and direction: one breeze for everything that moves
events          sailboat progress, ferry progress, lantern brightness, ...
```

Sun, wind and events all come from one place, so every object is in step.

### Lighting (core)

- Sun: direction and colour from the clock; shadow rays against every shape.
- Sky light: zenith colour from above, sand bounce from below, so shade is never black.
- Moon at night in place of the sun.
- Point lights (lantern, boat lights) with distance falloff.
- Shadows: one ray per pixel per light; each shape first culls the pixels it cannot block by its screen
  rectangle or bounding box (the palm demo showed this keeps 240 cards at about 0.12 s per frame).

### Tools (the core agent delivers these first)

```sh
uv run python -m tools.shot --at 15:00                     # whole scene
uv run python -m tools.shot --at 15:00 --compare afternoon  # side by side with reference/afternoon.png
uv run python -m tools.shot --at 15:00 --only palm          # one object
uv run python -m tools.shot --at 15:00 --debug material     # material / normal / depth views
uv run python -m tools.shot --at 15:00 --grid               # overlay a grid for lining things up
uv run python -m tools.frames [--from 0 --to 1 --step 1]    # frames into out/frames/
uv run python -m tools.serve                                 # https://localhost:30002/
```

Camera calibration is part of phase 1: eye height, direction and field of view chosen so that the horizon
sits at 44 % and the two posts where they are in `afternoon.png`. Every object depends on this.

### Viewer

A static page in `viewer/`, served by `tools/serve.py` with Python's standard library over HTTPS on port
30002 with the shared certificate (`infra/certs/localhost.pem`, `localhost-key.pem`), as the repo requires for
frontends. No framework, no build step. It shows the frames in `out/frames/`:
- play and pause at 30 fps, a time slider labelled with the scene clock;
- a side-by-side or toggle comparison with a chosen reference image;
- frames shown at 6x with nearest-neighbour scaling (`image-rendering: pixelated`).

### Briefs and acceptance (every object agent)

A brief names the files the agent owns and the files it must not touch, the region of the reference image the
object occupies, the wind, clock and events it uses, and any method already settled (the palm: see below).

Acceptance:
1. At 15:00, side by side with `afternoon.png`, position and size line up.
2. At 07:00, 18:30 and 22:00, light and shadow are plausible.
3. Moving parts loop without a visible seam (short frame range in the viewer).
4. The object adds no more than 0.1 s per frame.
5. The report includes rendered images, what the agent changed after looking at them, and what is still off.

### Settled methods

- **Palm** (from a demo by a Fable 5.2 agent, 2026-12-13, which the user accepted; the demo itself was
  deleted): each frond is an arched rib cut into segments; each segment is two cards tilted down either side of
  the rib like a roof, so the leaflets hang. One mask per frond side: leaflets slanting toward the tip and
  tapering, plus the rib. Wind changes only the card geometry: the whole frond swings from its base sideways and
  up and down, droop breathes a little, the tip bends and twists more, neighbouring fronds out of step, all
  frequencies whole multiples of the loop. The shadow queries the same cards and masks. Cull each card to its
  screen rectangle and shadow rays by a box around the card. Known weak points, to solve in the scene rather
  than in the demo: trunk too dark in the crown's shade (sky light fixes it), the shadow's middle a solid mass
  where fronds overlap (consider light through single-layer leaves), leaflets near one pixel on fronds seen
  edge-on flicker (supersample the palm's pixels only), hard shadow edges (decide with the whole scene).
- A first single-frond demo looked eerie to the user: a lone frond floating, bent within its own plane like a
  swimming snake, with one-pixel leaflets crawling. Do not repeat those.

## Phase 0 (done, 2026-12-13)

- `uv` 0.12, CPython 3.13.13, `numpy` 2.5.5, `pillow` 13.0.0, locked in `uv.lock`.
- `[tool.uv] package = false`: `beach/` and `tools/` are run with `uv run python -m ...` from this folder, not
  installed, so no build backend.
- `out/` is ignored by this folder's `.gitignore`.
- Pitfall: a global gitignore may list `.python-version`; the repo `.gitignore` now re-includes it.
- Not decided yet: indentation for Python code (tabs as in the user's other languages, or PEP 8 spaces).
  Settle before the phase 1 brief.

## Open questions

- None blocking phase 0 and 1.

## Reference images

- `reference/afternoon.png`: main reference, made by the user with ChatGPT. Differs from the prompt in three
  accepted ways: the candle is lit (the renderer decides when it is), shrubs either side (kept: more things
  for the wind), no broad roof shadow on the veranda (the renderer computes it).
- `reference/sunset.png`, `reference/night.png`: made in the same conversation. All three are about
  1672x941 with the horizon at about 44 %. Sunset and night share one composition almost exactly; against the
  afternoon image the table is a little smaller and further back. Geometry follows `afternoon.png`; the other
  two are colour targets.
  - Sunset: sun just above the horizon right of centre, a golden path toward the camera, clouds lit pink from
    below, a violet upper sky, the ferry on the left. The railing's shadows run toward the camera, as they must
    with the sun in front (facing west): a check for the renderer. The candle is lit (not asked for).
  - Night: moon at the centre, a silver path, the ferry's lights reflected as a streak, the lantern lit, the
    veranda and table in warm light against a cold blue sea.
