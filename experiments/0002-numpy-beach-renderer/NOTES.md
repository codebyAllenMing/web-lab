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
Material(albedo, kind="water")             # the sea; reflections come in phase 6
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
- frames shown with nearest-neighbour scaling (`image-rendering: pixelated`); 6x is the target size, the
  viewer's default is "fit" (see Phase 1).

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
- Indentation: PEP 8, 4 spaces (decided by the user, 2026-12-13).

## Phase 1 (done, 2026-12-13): the core and the sky

### Where things are

- `beach/types.py`: `Material`, `PointLight`, `State`, `Frame`, the `SceneObject` protocol, `BaseObject`
  (no-op defaults: subclass it and override what the object needs), `rgb()` (sRGB hex or 0..255 → linear).
- `beach/shapes.py`: `Hit`, `Plane`, `Box`, `Cylinder`, `Sphere`, `Card`, `rot_x/rot_y/rot_z/rot_axis`.
- `beach/noise.py` (not in the Plan's layout, added): `value_noise`, `fbm`, `smoothstep`. `fbm` lost its caller
  when the clouds were redone and has several again (the dapple, the veranda, the shore, the table).
- `beach/objects/testbed.py`: the phase 1 test scene (floor, right post, swinging leaf card, a small lamp
  with a point light, an emissive and a glass sphere). Remove it from `scene.py` when real objects arrive.
- `tools/calibrate.py` (added): solves and checks the camera calibration.

### Conventions every object agent needs

- **Axes**: `+x` = north = screen right, `+y` = up, `+z` = west = away from the camera, out to sea. Metres.
  Left-handed (x right, y up, z forward). The veranda floor is `y = 0`, the camera is at `(0, 1.101, 0)`.
- **Colours are linear RGB** everywhere. Take a colour from the reference with `rgb("#b07a4c")`. The tone map
  is the identity up to 0.6 linear, so under light 1.0 a colour comes out as it went in; above that it
  rolls off (tanh) instead of clipping.
- **Light levels**: the sun is about 1.15 at day, orange and about 1.1 near sunset, 0 below -1°; the moon is
  0.32 × silver; `ambient_sky` is about (0.2, 0.3, 0.5) by day. A lantern-sized `PointLight` is about
  `color = 2.5 × warm, radius = 1.2`.
- **Paint order**: light → every object's `paint()` in `scene.py` order → glass composited on top → tone map.
  The plain sky gradient is already in `frame.color` on sky pixels before any `paint()`.
- **`Frame`** arrays are flat, row-major (`index = y * width + x`); `frame.mask("name")` gives an object's
  pixels this frame (nearest opaque surface only); `frame.P`, `N`, `uv`, `depth`, `dirs`, `kind`, `part`.
- **Parts**: `frame.part` is each pixel's shape index **within its own object**: the shapes of
  `static_shapes()` in the order returned (0, 1, ...), then those of `moving_shapes()` continuing the count.
  `frame.mask("lantern", part=2)` gives the pixels of the lantern's third shape. So keep the order of the
  returned lists stable, and return the same number of moving shapes every frame (or put the ones that come
  and go last). Glass shapes take a number too, but never appear in `frame.part`: the frame describes the
  opaque layer only. `frame.shape` is the renderer's global index; objects should not use it.
- **Loop-safe motion**: `s.phase(k)` = `2π·k·t` for a whole number `k` of cycles per loop; `s.wind(x, y, z)`
  returns `(strength, direction)`, strength about 0.15..1.05 (0.6 mean), direction constant
  `(0.8, 0, -0.6)`: along the shore to the right and a little onshore. Gusts are three sines with 7, 19 and
  43 cycles per loop (8.6 s, 3.2 s, 1.4 s) that travel downwind.
- **Events** (`s.events`): `sailboat` and `ferry` are progress 0..1 inside their windows (12:30–16:30,
  17:45–22:45) and `None` outside; `lantern` is brightness 0..1 (up 17:30–18:18, down 05:30–06:18). The
  windows are constants in `config.py`; ask the coordinator to change them.

### Decisions and why

- **Level camera with a lens shift, not a pitched camera.** First version pitched the camera 2.2° down to
  put the horizon at 44 %; a vertical post then leaned 4 px over the frame height, while the reference's
  posts are parallel. Now pitch = 0 and the principal point is shifted (`CAM_SHIFT_Y = 0.12` half-heights).
  Vertical edges stay vertical, and the horizon is exactly row 79.2 of 180.
- **Two G-buffer layers**: opaque (diffuse, water, emissive) and glass. Glass is composited after lighting
  and painting, so what is behind it stays visible. Only the nearest glass surface is kept. Glass casts no
  shadow and is not shadowed.
- **Shadows**: any-hit; rays that are already shadowed are dropped before the next shape. Culling for sun and
  moon: a rectangle in light space (project the shape's bounding box on two axes across the light). For
  point lights: a cone from the light around the shape's bounding sphere. The first try for point lights, a
  slab test per shape, cost 430 ms with 240 cards; the cone costs 160 ms.
- **`translucency`** on diffuse materials: the share of light on the back face that comes through. Asked for
  by the palm notes ("light through single-layer leaves"). The shadow ray starts on the lit side.
- **`GRAZING_POWER = 0.6`**: sun and moon light goes as `(N·L)^0.6`. With plain `N·L` a floor under a sun
  3.5° high gets 6 % of the light and shadows on it vanish; the reference sunset shows clear long shadows.
- **Sky gradient belongs to the core** (`lighting.sky_gradient`), because water and glass reflect it and
  `--only` needs a background. `objects/sky.py` paints sun, moon, stars and clouds over it.
- **Clouds, redone by the coordinator at the user's request ("make it look like the pictures").** The
  worker's version (two layers of thresholded fbm noise) read as soft blobs: no cumulus shape, spread evenly
  over the sky, ring-shaped holes, purple mornings. What worked, in the order it was found:
  - *Lay the clouds out from the references*, which agree with each other: positions and sizes measured on
    `afternoon.png` and written as a table (`CLOUDS`: azimuth, base elevation, width, height). A big cumulus
    and a medium one on the left, small puffs and thin streaks low down, the right half nearly clear. A
    physical cloud layer was rejected: the reference clouds are far larger near the horizon than it gives.
  - *Shape = an envelope filled with blobs.* The reference cumulus is a wedge: tall near one end, stepping
    down in mounds to a thin tail. `_envelope` gives that profile; medium blobs fill the body under it, small
    ones line its upper edge and dot its face. Outline = metaball field threshold, cut by a flat base.
    Two things that failed first: growing blobs upward from a base row (never fills the envelope: a box, or
    a mound with holes) and stretching the result upward (the blobs come apart into floating balls).
  - *Shade bumps one by one.* A pixel under a bump is shaded as that bump's sphere (the smallest covering
    bump wins, so small ones sit in front); the body between them is smooth and darkens toward the base.
    This gives the cauliflower look; a single smooth normal over the whole cloud gave a flat pale shape.
    Clouds are always lit partly from above, as painted, whatever the sun's true direction.
  - *Take colours from the references by number, not by eye.* Sample the reference and the render at the
    same points, and put the reference's colours back through the tone map (`KNEE` compresses above 0.6, so
    a near-white target needs a linear value well over 1). Sky tables in `clock.py`, cloud lit and shade
    colours in `sky._CLOUD`, both keyed on the sun's elevation. After this the plain sky matches within a
    few levels: day (99,170,249) against (88,170,249); night (8,34,69) against (5,32,68).
  - The light goes from sun to moon as a blend while the sun is 5° to 7° down (review fix: a hard switch
    at -6° changed 1879 pixels by more than 10/255 in one frame).
  - A cloud that looks the wrong colour may be the right colour in the wrong place: the sunset clouds read
    grey-purple until they were as tall as in the reference and stood against the violet upper sky.
- **Interpolate colour tables gamma-encoded.** Interpolating linear RGB toward a night colour near zero put
  9,000 pixels more than 10/255 apart in one frame (the red channel fell 9 levels a frame in the last three
  frames of dusk). Encoding with 1/2.2 before `np.interp` and decoding after removed it.
- **Seamless clouds by life cycles.** Every cloud lives a whole number of lives per loop: it grows, drifts
  right a few degrees, dissolves. Clouds with `cycles=1` (the two large ones, one small one, two streaks)
  do it in the darkest part of the night, as the moon sets (`sky.NIGHT_GAP_HOURS`): they dissolve from 01:00
  to 04:00 and grow again from 04:00 to 05:45, before dawn. The others live two or three times. Shapes depend
  on the life number modulo the lives per loop. Measured over all 1800 frames: frame 1799 to frame 0 changes
  64 pixels by more than 10/255, the median step 39, the largest step 1899 (dawn; 468 outside it).
- **Morning and evening skies differ** (`clock._SKY_MORNING`, `_SKY_EVENING`): facing west, the evening sky
  is warm at the horizon and violet above; the morning sky is pale and cool. The tables differ only below 20°
  of sun elevation, and the switch is at noon, so it never shows. Around an evening sunset the gradient
  (`lighting.sky_gradient`) keeps an orange band at the horizon and turns violet between 1.5° and 11° up,
  as measured on `sunset.png`.
- **Stars are fixed pixels** (the camera never moves), twinkling with whole cycles per loop. They do not
  rotate with the sky.

### Camera calibration

Measured on `reference/afternoon.png` (1672x941); details in `beach/config.py`, solver in
`tools/calibrate.py` (`uv run python -m tools.calibrate` prints solved values and a check).

| Measured | Value |
|---|---|
| Horizon (strongest vertical gradient, columns 25–40 %) | 43.6 % from the top; the agreed 44 % is used |
| Left post (brown run on rows 30–60 %) | x = 2.48 % .. 6.88 % |
| Right post | x = 93.15 % .. 97.50 % (symmetric with the left about 50.0 % → yaw 0) |
| Post bases (darkest row where post meets floor) | 84.3 % left, 84.9 % right → 84.6 % |

Free choices: horizontal field of view 60° and a post 0.14 m square (a single image cannot fix scale).
Solved: `EYE_HEIGHT = 1.101`, `POST_X = ±2.220`, `POST_Z = 4.246`, `CAM_SHIFT_Y = 0.12`, pitch 0, yaw 0.
A 0.20 m post would give the same picture with the eye at 1.57 m (standing); 0.14 m was chosen because the
viewer is sitting. Check after solving: silhouette 93.14 % .. 97.49 %, base 84.59 %, horizon 44.00 %.
Vertical field of view is about 36°: the top row looks 17.6° above the horizon at the centre.

### hour(t)

A periodic monotone cubic (Fritsch–Butland tangents, the last knot wrapping onto the first) through
`config.HOUR_KEYS`. `clock.hour_at(t)`, inverse `clock.t_at_hour(hour)`. The loop starts at 07:00.

| t | 0 | 0.10 | 0.22 | 0.34 | 0.50 | 0.56 | 0.70 | 0.78 | 0.85 | 0.90 | 0.93 | 0.975 | 0.99 | 1 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| clock | 07:00 | 08:52 | 10:30 | 12:30 | 15:35 | 16:30 | 17:49 | 18:36 | 19:36 | 21:15 | 23:00 | 06:00 | 06:42 | 07:00 |

Seconds of the 60: 07:00–10:30 13.2 · 10:30–12:30 7.2 · 12:30–16:30 13.2 · 16:30–18:36 13.2 ·
18:36–19:36 4.2 · 19:36–23:00 4.8 · 23:00–06:00 2.7 · 06:00–07:00 1.5. The rate runs from 8.2 to 201 scene
hours per loop and is continuous at the seam (25.7 on both sides). Dawn was 0.7 s at first (04:30–07:00 in
1.5 s): the scene brightened by a fifth per frame, like a light switched on (up to 23,600 pixels changing by
more than 10/255 in one frame). The user asked for 1.5 s; the largest step is now 1899 pixels.

Sun: latitude 12°, declination 5°, solar noon 12:40 → rises about 06:36 behind the camera, 78° high at noon,
3.5° high at 18:30 at 57 % of the width (4.6° right of centre), sets about 18:44.

Moon: placed by hand (`config.MOON_KEYS`: hour, azimuth, elevation), not by astronomy. It first followed the
sun's formula 58.5° behind, which put it at the centre at 22:00 as in `night.png`, but at 15° an hour in a
compressed night it crossed the view in about a second and set at 22:36, leaving the rest of the night
without a key light. The user asked for it to stay. Now it fades in near the top of the view at dusk (about
19:00, 14° up), is 8.8° high at the centre at 22:00, sinks slowly and sets about 04:25 (its light is gone by 05:08): on screen for about
9 s. By day it is not drawn, so its way back up is never seen. Moon shadows therefore move slowly.

### Timings (MacBook Air M2, 320x180)

- Static G-buffer build: 8–10 ms (2 static shapes).
- Test scene: 27–37 ms per frame (mean 30 over the day): G-buffer copy and moving shapes 1–2, light 9–16
  (16 when the point light is on), sky paint 14–22, glass 0.2, tone map 2.7.
- Headroom check with 240 extra moving masked cards (a palm-sized load): 110–116 ms per frame by day
  (cast 36, light 61–66), 210 ms when a shadow-casting point light is also on (light 160).
- `tools.frames`: 29 ms per frame with PNG writing; the whole loop takes about a minute.

### Looked at, and changed (two rounds, as agreed)

1. Round 1 → switched to the lens-shift camera (the post leaned); added `GRAZING_POWER` (no shadows on the
   floor at sunset and under the moon).
2. Round 2 → the post lines up with the reference's right post (edges and base within a pixel at 320x180).
   No further changes to the image; the point-light culling was changed for speed only.

### Still off

- Clouds: the small ones all have the same pointed-hat shape; day clouds have less blue-grey shading than
  the reference; the sunset layout follows `afternoon.png`, not the lower, longer clouds of `sunset.png`.
- At 17:30 the sun is just above the frame and its glow shows as a pale patch at the top edge.
- At 18:30 the testbed shows no shadow on screen: the post's and the leaf's shadows fall toward the camera
  and leave the frame (checked numerically: floor points from the post toward the camera are shadowed, those
  toward the sea are not). The railing will show it in phase 2.
- Water is a placeholder: flat mirror of the plain sky gradient by Fresnel, plus a small sun / moon glint.
  No clouds, sun disc or boats in it. Phase 6.
- Shadows are hard-edged; no ambient occlusion: under the roof the sky light is not blocked, so the veranda
  will be brighter than it should unless the roof agent or phase 6 adds a factor.
- The viewer: the user has played the loop in a browser. Its scale defaults to "fit" (asked for by the user:
  6x did not fit a laptop screen): the largest whole multiple that fits the window, counting both images
  when side by side, recomputed on resize; below 1x it shrinks smoothly. The changes made after the second
  review (reference image reloaded only when it changes, layout before the manifest loads, room for the key
  hints) were syntax-checked only.

### Pitfalls

- `Camera.project()` returns fractional pixel coordinates with y down; points with depth ≤ 0 are behind
  the camera. `screen_rect()` falls back to the whole screen when a box straddles the camera plane.
- A `Plane` has no bounds, so it is cast over the whole screen and tested by every shadow ray. One or two
  are fine; do not build things from many planes: use `Box` or `Card`.
- A static shape's `albedo(P, uv)` is evaluated once at start-up. For a colour that changes with time, return
  the shape from `moving_shapes()` with a material built that frame (the testbed lamp does this), or use
  `paint()`.
- `Material.casts_shadow` defaults by kind: diffuse casts, glass / water / emissive do not.
- A shadow-casting `PointLight` roughly doubles the light cost when there are hundreds of shapes. Pass
  `shadows=False` for small lights (boat lights).
- `uv run` prints nothing about syncing unless the lockfile changed; all commands are run from this folder.

### After phase 6 (2026-12-15): the ship, and sound

Done by the coordinator in the main session, at the user's request; not reviewed by `lab-checker`.

### The ferry became a cruise ship at anchor

The user could not tell what the ferry was: 13 x 5 pixels, and at 22:00 at the far left. It is now a small
cruise ship in `boats.py` (the names still say "ferry"): 46 m long and nearer (420 m), so 30 x 10 pixels, with
a raked bow, three stepped decks with a row of lit windows each, portholes, a funnel, a mast and a string of
lights from bow to mast to stern. Its course no longer crosses: it comes in from the left edge at 17:45, is
at anchor at 30 % of the width by 18:30, lies there lit all night (where both `sunset.png` and `night.png`
have it) and sails out to the right from 05:30, gone by 09:30. The place is eased in loop time, not scene
time, so it moves evenly on screen through the compressed night. `config.FERRY_HOURS` is (17.75, 33.5) and
`clock._progress` accepts a window that runs past midnight; `s.events["ferry"]` still exists but the ship's
place comes from `Boats.ferry(s)`. `shore.FERRY_HALF` (the width of its reflection) went from 1.6 to 3.6.
`frame(1.0) == frame(0.0)` still holds.

Smoke (the user noticed the ship had none; the references show none either, so it was never asked for): seven
puffs alive at a time, each living 1/24 of the loop, rising 13 m, spreading and thinning. At anchor it is
thin and leans downwind, toward the bow; under way it is thicker and trails astern (how far depends on the
ship's speed on screen, `_ferry_speed`). It is drawn in the ship's own picture, behind the ship, and takes
the light of the hour like everything else, so it is nearly invisible at night.

### The drink moves (2026-12-15)

The user found the glass too still (only a glint slid along it) and chose four of six ideas. All in
`table.py`, all loop-safe (`s.phase`, `s.wind`, whole lives per loop):

- **Ice**: five cubes under the surface, each bobbing 8 mm, drifting 4 mm and turning 12 degrees at its own
  whole number of cycles. The ice used to be noise in the liquid's static albedo; that albedo is now plain
  liquid and `paint()` turns the lit colour into liquid-with-ice by the ratio of the two albedos.
- **Bubbles**: nine specks about a pixel across, each rising from the bottom of the bowl to the surface in
  one of 14 to 23 lives per loop, wavering, hidden behind the ice.
- **Straw**: two cylinders moved from `static_shapes()` to `moving_shapes()`; it rests on the bottom of the
  bowl and leans 5 degrees per unit of wind above the mean, with a small swing of its own. A fifth sign of
  the breeze. (Static part numbers before it are unchanged: only glass came after it.)
- **Light through the drink on the table**: where the drink is between the sun and the table top, the light
  that arrives is orange and gathered into moving streaks brighter than the light around (`_caustic`,
  `THROUGH_*`), instead of a plain 35 % shadow. That only happens with the sun high: the bowl stands 10 cm
  above the table, so with the sun or the moon low, or by the lantern, the true patch falls beyond the
  table (0 pixels of the top were behind the drink at 18:30 and at 22:00). `sunset.png` has a glow on the
  table all the same, so one is painted on the side away from a sun lower than 32 degrees and away from the
  lit lantern (`_glow`, `GLOW*`). It is a picture of the effect, not the effect.
- Checked: `frame(1.0) == frame(0.0)`; looked at the glass enlarged at 15:00 (twice, 0.7 s apart), 16:30,
  17:30, 18:30 and 22:00.

### Sound

- **Ambience is synthesised** (`tools/audio.py`, NumPy and the standard library's `wave`): 60 s, 44.1 kHz,
  stereo, written to `out/audio/ambience.wav` (generated, git-ignored) in about 2.5 s. Driven by the scene's
  own clock: the surf's two envelopes (crash, hiss) come from the shore's wave tables (`shore._TAU`,
  `_FRONT`: where the front reaches the waterline, where it is furthest up the sand), so a wave is heard when
  it is seen, 12 a loop; wind and palm rustle follow `clock.wind`; crickets follow `State.stars`; one horn
  blast at 18:12 as the ship slows to anchor.
- **Seamless by construction**: every noise is filtered on the whole loop in the frequency domain (`rfft`,
  shape the spectrum, `irfft`), which makes it periodic, and every tone has a whole number of cycles in 60 s.
  The step across the seam is 0.015 of full scale, the largest step anywhere 0.55.
- **Levels were set by numbers, not by ear** (the coordinator cannot listen): RMS per quarter second swings
  between 0.04 and 0.18 with the 5 s rhythm of the surf. Whoever listens should expect to retune the mix
  constants at the top of `tools/audio.py`.
- **Music is the user's**: files in `audio/` (served at `/music/`). Their licence decides whether they are
  committed; nothing is there yet.
- **Viewer**: `/tracks.json` (built by `tools/serve.py` from what is in `out/audio/` and `audio/`) lists the
  tracks; each is decoded once and looped by a Web Audio `AudioBufferSourceNode` (gapless; an `<audio loop>`
  leaves a gap at the seam of an mp3). Sound starts on Play (a user's gesture is required). While it runs the
  sound's clock drives the picture (`currentTime - startedAt - outputLatency`), as the removed
  audio-clock-sync experiment recommends; without sound, or when the frames do not cover the whole loop, the
  picture keeps its own timer. Music of another length loops at its own length.
- **Heard by the user in a browser (2026-12-15) and accepted as it is**: the sound plays and the mix needed
  no change. The coordinator could not check it itself: the automation browser showed an error page for the
  local HTTPS address, so only `node --check` and the server's answers (`/tracks.json`, the WAV, 404 for a
  `..` path) were verified by machine.

### Music: a synthesised ukulele and marimba (2026-12-15)

The user wanted the mood of a well-known ukulele song from a film. That song is under copyright (playing it
oneself frees the recording, not the tune and the words), so it is not in the repo and not mixed into
anything; a copy the user put in `audio/` to hear the mood is git-ignored. Instead `tools/music.py` writes
`out/audio/music.wav`: an original tune in C that fills exactly one loop, so the last bar runs into the
first (notes that ring past the end are added round to the beginning).

- **The string is modal synthesis**, the closed form of what a Karplus-Strong delay line computes: up to 24
  harmonics, weights from the plucking point (a fifth of the way along), slight stiffness, two body
  resonances (about 520 Hz and 1150 Hz), each harmonic with its own decay, the high ones dying first, and a
  4 ms thump for the finger. Exactly in tune (a delay line of a whole number of samples is not: up to 10
  cents off at the top of a ukulele), able to slide and waver in pitch (phase from the running sum of the
  bent frequency), and one NumPy expression per note. The whole loop takes about 3 s.
- **Three arrangements, judged by the user's ear** (the coordinator cannot listen):
  1. 96 bpm, 24 bars, a plain island strum and a tune of "short, short, long" in every bar. The user:
     "no lightness in it". (The coordinator had already started on the second, in the wrong direction.)
  2. 80 bpm in 12/8, 20 bars, rolling picked chords and a long-breathed tune with slides, vibrato and a
     third below. Slower and more lyrical: the opposite of what was asked. Never heard; replaced.
  3. **Current**: 120 bpm, 30 bars, quavers swung to 0.62; the island strum with a muted "chuck" on beats
     two and four (the same pluck with its decay 14 times faster and a louder thump), a shaker on every
     quaver leaning on the off-beats, a tap on the body on beats one and three; the tune is short hopping
     figures with clipped notes, repeated in thirds from the afternoon on, a higher bridge at sunset, and
     four quiet picked bars at night with no percussion.
- **Room**: the loop convolved with 0.28 s of decaying noise in the frequency domain, which is periodic and
  so keeps the seam clean (step across the seam 0.0009).
- **"One sound is too electronic"** (the user, after the third arrangement; which one was not said). The two
  most synthetic were changed: the tap on the body was a sine falling in pitch, which is how a drum machine
  makes a kick, and is now a short knock of noise ringing at two body pitches (190 and 410 Hz), 40 % quieter;
  held notes of the tune had a regular 5 Hz vibrato and a slow decay, and now have neither.
- **The tune moved from the ukulele to a marimba.** After the fix above the user was precise: the tune itself
  is fine, the lead's sound is too electronic. A sum of exact harmonics, clean, in the octave above middle C
  is what a synthesiser's plucked patch is. A marimba bar is easier to make convincing: its partials are not
  harmonics (1 : 3.98 : 9.9), the upper two are gone in a few hundredths of a second, the mallet's knock is a
  few milliseconds of smoothed noise, and nothing is damped. `--lead steelpan` (fundamental swelling in,
  octave and twelfth a shade out of tune) and `--lead ukulele` remain to compare. The strum is still the
  ukulele.
- Checked by numbers only: 60.0 s, 30 bars, RMS per bar 0.06 (first light), 0.10-0.16 (day and sunset), 0.08
  (night); the harmony voice lands on chord tones. Whether it sounds light, and like a ukulele, is for the
  user's ears.

### Export for Instagram (2026-12-15)

`tools/export.py` writes `out/export/beach.mp4`: 1080x1350 (4:5, the tallest a feed shows; the user posts to
the feed), 60 s, 1800 frames, H.264 and AAC, 18.3 MB, about 8 minutes to make. Frames are piped to `ffmpeg`
(a system tool, not a Python dependency); a GIF was ruled out (no sound, 256 colours, not accepted as a post).

- **Layout**: the scene 3 times enlarged (960x540, a whole number so every pixel is the same size, 60 px of
  margin either side), a line with the scene clock, the part of the day, the sun's or the moon's elevation
  and the wind, then a code panel, then a status bar. No dot matrix: at 3x a dot is under 3 px and would
  turn to mush on a phone.
- **The code panel is a tour, not a trace.** It shows the real source of 15 functions (`inspect.getsource`,
  coloured by a small regex highlighter), each during the hours when what it computes is most on screen
  (`dapple` in the afternoon, `_sources` at sunset, `moon_position` at night), cut to as many lines as its
  time allows at 2.3 lines a second, laid end to end so that the last line runs into the first. The bar that
  moves down line by line is staging: every frame runs all of it. The user asked whether code and picture
  were really in step, was told this, and chose to keep it as it is.
- **Sound**: ambience at 0.4 of the music, the whole at 0.7 of full scale (the user turns the surf down
  every time; the viewer's default for it went from 80 to 35 as well).
- Verified by `ffprobe` only (size, frame count, duration, codecs) and by looking at two composed stills
  (15:00, 18:30). The user watched the file and accepted it.

## Open questions for the object agents and the coordinator

- No supersampling yet. The palm notes ask for it on the palm's pixels only (one-pixel leaflets flicker).
  It would be a core change: cast k sub-rays for the pixels inside a shape's screen rectangle.
- No per-object shadow switch: every diffuse shape shadows every pixel. If the roof's shadow should be
  softer or lighter than physics gives, it needs a core feature (shadow strength per material).
- The sand is lower than the veranda floor (`y < 0`); `ambient_ground` assumes sand colour everywhere, also
  under the roof where the bounce is really wood-coloured.
- Event windows (sailboat 12:30-16:30, ferry 17:45-22:45, lantern on from 17:30) accepted by the user.
- `Card` is a flat parallelogram. A bent frond is several cards (as in the settled palm method).

## Phase 2 (2026-12-13): the veranda

All of it is `beach/objects/veranda.py`; nothing else changed. 25 static shapes and one moving card.

### Core changes made for it (coordinator)

- **Warmer, stronger bounce light** (`clock.state_at`): `ambient_ground` takes 0.7 (was 0.35) of the sun on
  the ground, `ambient_sky` is 0.4 colour + 0.6 luma (was 0.6 + 0.4). The first veranda matched the
  reference's warm shaded wood only with albedos half again as red as the sunlit floor's (and above 1.0 under
  the roof), which glowed neon orange in the morning sun. The fix belongs in the light, not in the albedo.
- **The morning sun is not the evening sun**: low in the morning it is a soft warm white
  (`_SUN_LOW_MORNING`) and comes up slowly (full at 12° instead of 4°). The veranda faces east, so with the
  evening's ramp its upright faces went from dark to full sun in half a second of dawn: 10,000 pixels changing
  by more than 10/255 per frame for eight frames. Now the largest dawn step is 470. At 07:00 the sun is at
  about 0.6 of its strength.
- `beach/scene.py`: `Veranda` registered, `Testbed` removed from the scene (the file stays as an example).
- Whole loop with sky and veranda: frame 1799 to 0 changes 9 pixels by more than 10/255; about 24 ms a frame.
- Review by `lab-checker` is not scheduled after this phase (Plan: after phases 1, 5 and 6).

### What is in it

| Part (order in `PARTS`) | Shape | From the reference |
|---|---|---|
| floor | `Box`, top at `y = 0`, far edge `z = POST_Z + 0.03` | sand turns to wood at 84.2 % of the height; plank gaps at 92.7, 96.0, 99.9 % → planks 0.22 m wide, running left to right |
| post_l, post_r | `Box`, 0.14 m square at `x = ±POST_X` | the calibration |
| beam | `Box` between and past the posts, flush with their front, 0.08 m deep | front face 3.0–6.6 % |
| roof | `Box` 0.15 m thick, pitched 16.7° down toward the sea (`rot_x`), from 6 m up the slope behind the pivot (over and behind the camera) to the eave 0.26 m past the beam | rafter edges converge at about 90 % of the height → pitch about 17° |
| rafter_0..6 | `Box` under the roof, same pitch, ending just in front of the beam | centres where they cross the beam: 3.0, 16.9, 33.1, 49.4, 65.6, 83.0, 97.6 % of the width |
| rail | one `Box` through both posts and past the frame | 67.4 % (back top edge) to 70.65 % (front bottom edge); world height 0.37–0.45 m |
| upright_0..7 | `Box` 0.055 m deep, from the floor to the rail | front faces 7.66–9.52, 23.42–25.57, 37.6–39.8, 60.08–62.56, 75.21–77.48, 90.72–92.5 %; one more outside each post, cut by the frame |
| brace_0..3 | `Box` rotated about z (`rot_z`), corner to corner, 0.07 m thick | outer panels only: 10.05–23.42 % and 77.48–90.19 % |
| fringe (moving) | one masked `Card` at the eave | lower edge: median 10.3 %, 5th–95th percentile 8.4–12.4 %, longest 14 % |

Checked on crops of `afternoon.png`: there is **no bottom rail**, and the rail stubs outside the posts **do**
have an upright at the frame's edge. The reference is not symmetric (upright centres 24.65 % and 76.2 %), so
each upright keeps its own measured edges.

(Since moved to `beach/camera.py` as `x_at`, `y_at`, `z_on_floor`.) `_x_at(percent, z)`, `_y_at(percent, z)` and `_z_on_floor(percent)` in the file turn a position measured on
the reference into metres through the calibrated camera. Later objects can copy them (they are three lines
each); they would be better in `beach/camera.py`.

### The fringe

- One `Card` returned by `moving_shapes()`: its mask and its albedo are closures built each frame. A point
  on the card is traced back to where it hangs in still air (`x_rest = x − sway × wind strength × free`,
  `free` growing from 0 at the tied part to 1 at a full-length tip), and the shape is looked up there:
  `_fringe_length(x_rest)` for the ragged edge, a noise in `x_rest` for the strands' tones. So clumps lean
  downwind and swing with the gusts of `s.wind`, the edge and the colours move together, and the shadow
  follows because shadow rays ask the same mask. The loop closes because `s.wind` does.
- Shape of the edge: two rows of pointed clumps (0.052 and 0.067 m wide, 3 to 4 pixels), each with its own
  length, the longer wins; points are blunt, about a pixel and a half, so no tip is a single crawling pixel.
  Two tries before it: plain value noise (read as a strip with a few steps in it), then the same with more
  contrast (blocky drips with flat bottoms). Pointed clumps are what reads as thatch at 320x180.
- Translucency 0.25: at 15:00 the sun is behind the fringe, and a share of it comes through.
- `paint()` was not used: the ragged edge has to uncover what is behind it, which only geometry can do.
  The card costs under 1 ms (cast over 320 × about 25 pixels).

### Colours: albedo against the light the pixel really gets

An albedo taken from the reference with `rgb()` is wrong wherever the light is not 1. Each albedo is solved
as *target ÷ light*: the colour sampled on the reference, in linear RGB, divided by the light that kind of
surface gets at 15:00. The sun is then ahead and high, `(-0.08, 0.82, 0.57)`, so:

| Surface | Light at 15:00 (linear) | Albedo |
|---|---|---|
| faces toward the camera (posts, rail, uprights, braces, beam) | ambient only, about (0.40, 0.39, 0.43) | `WOOD = (0.52, 0.165, 0.040)`; rail × 0.97, braces × 1.03, beam × 1.15 |
| deck, in the sun | sun + sky, about (1.25, 1.28, 1.41) | `DECK = (0.47, 0.172, 0.058)` |
| roof underside | bounce from below, about (0.57, 0.47, 0.33) | `ROOF_WOOD = (0.61, 0.203, 0.051)` |
| rafters | the same | `RAFTER_WOOD = (0.86, 0.29, 0.078)` (paler timber in the reference) |
| thatch | ambient + a quarter of the sun through it, about (0.60, 0.59, 0.61) | `THATCH = (0.37, 0.105, 0.020)` |

History: with the first core light (vertical faces got a blue (0.25, 0.30, 0.44), the roof underside a weak
sand bounce) the same method gave `WOOD = (0.80, 0.215, 0.040)` and rafters above 1 in red, and at 07:00 the
low orange sun made the wood neon orange, (245, 115, 35). The coordinator then changed `clock.py` (stronger
bounce from sunlit ground, less blue sky light, a warm white morning sun) and the albedos were solved again:
the values above, none over 1. One wood albedo does not fit everything: the deck is less red than the posts
and the rafters paler, as sampled.

Sampled at the same windows, sRGB, reference → render (medians, 15:00):

| Where | Reference | Render |
|---|---|---|
| floor, sunlit | (206, 135, 85) | (208, 133, 83) |
| floor, shaded | (102, 71, 63) palm shade | (127, 84, 55) rail and post shadows; no palm yet |
| post, face toward the camera | (122, 75, 50) left, (149, 78, 32) right | (128, 73, 36) |
| post, inner side face | left (222, 155, 107) lit, right (152, 100, 74) | left (131, 75, 37), right (170, 99, 49) lit |
| rail, front | (120, 68, 37) left, (132, 70, 30) right | (126, 72, 36), (123, 70, 34) |
| uprights, front | (123, 71, 38), (136, 73, 32) | (120, 69, 34), (124, 71, 35) |
| beam | (138, 74, 32) | (130, 74, 37) |
| roof underside | (154, 84, 34) | (154, 84, 34) |
| rafter | (175, 99, 46) | (174, 99, 47) |
| thatch, 7–9 % | (133, 73, 30) | (134, 73, 30) |

The reference's thatch is this dark orange-brown, not straw-gold; only the tips are paler.

Other times, medians of the render (no reference for the geometry at these times):

| Where | 07:00 | 18:30 | 22:00 |
|---|---|---|---|
| deck | (138, 84, 52) | (132, 63, 35) | (62, 41, 28) |
| post / rail / upright, face toward the camera | (223, 122, 56) / (219, 120, 55) / (215, 117, 54) | (99, 45, 20) | (40, 22, 10) |
| rail, top face | (137, 78, 40) | (134, 60, 27) | (63, 38, 21) |
| beam | (224, 123, 57) | (100, 45, 20) | (40, 22, 10) |
| roof underside | (156, 84, 36) | (84, 33, 10) | (29, 14, 4) |
| thatch, 7–9 % | (80, 43, 17) in the beam's shadow | (124, 49, 14) sun through it | (48, 27, 10) |

### Numbers

- Line-up at 15:00, render against reference, per cent of the frame: posts 2.5–6.9 and 93.1–97.5 (2.48–6.88,
  93.15–97.50); rail 67.2–70.6 (67.4–70.65); uprights within 0.2; floor edge 83.9 (84.2); beam with its
  underside 2.8–7.2 (front 3.0–6.6); fringe edge 5th/50th/95th percentile 8.3 / 10.6 / 12.2 (8.4 / 10.3 /
  12.4), longest 12.8 (14.0). One pixel is 0.31 % of the width and 0.56 % of the height.
- Loop: veranda alone, frame 1799 → 0 changes 6 pixels by more than 10/255; 0 → 1 changes 8, 1798 → 1799
  changes 15.
- Flicker, 40 consecutive frames at 15:00, 18:30, 22:00: 6 to 10 pixels of the fringe rows change per frame
  (of about 1600); pixels that change and are back two frames later: 0.08 per frame at most.
- Cost: sky alone 19.6 ms per frame, sky and veranda 23.9 ms (mean of 24 times round the clock; light 3.3 →
  9.1 ms, G-buffer 0.4 → 2.3 ms). Static G-buffer build 28 ms.
- Loop, flicker and cost were measured again after the albedos were re-solved: unchanged.

### Still off

- **The sun is on the other side.** In the reference the posts' right-hand faces are lit (left post's inner
  face (222, 155, 107)); the renderer's 15:00 sun is slightly to the left, so the right post's inner face is
  the lit one. A matter for the clock, not for this object.
- **07:00**: the low sun shines straight under the roof onto the faces toward the camera: sunlit wood, about
  (220, 121, 55), brighter than the deck (138, 84, 52), which the sun only grazes. Nothing behind the camera
  blocks it (no wall). The top of the fringe is in the beam's shadow. The post and railing shadows fall beyond
  the floor's edge, where there is no sand yet, so they cannot be seen until phase 4.
- **18:30**: the railing's and posts' shadows run toward the camera across the deck, long and clear, the wood
  in silhouette against the sky, as in `sunset.png`. **22:00**: the same shadows by moonlight; the veranda is
  a very dark brown, (40, 22, 10), not dark blue: the moon is weak and the wood is red. The lantern (phase 5)
  is what lights it in `night.png`.
- **No ambient occlusion under the roof** (known core limit): the deck and the faces under the roof get the
  whole sky. It no longer forces the albedos (see the history above).
- The roof's shadow at 15:00 ends at about z = 2.9, just nearer than the nearest floor the camera sees
  (z = 3.03), so the deck in view is in full sun, as in the reference. Around noon it will cover the deck.
- The deck has no dappled shade (phase 3) and less grain than the reference; the rail's top face is one
  pixel; the reference's posts are round logs, a little fatter at the base; rafters and braces have stair-step
  edges (no supersampling).
- Hard shadow edges that lie along pixel rows (the rail's shadow on the deck) move a whole row at once: up to
  314 pixels change in one frame at 15:00. Not flicker (it does not come back), but it is a visible step.

### Pitfalls

- `value_noise` at whole-number coordinates returns the table's own values: a cheap random number per
  plank / clump (`value_noise(k, 0 * k, seed)`).
- A plank gap narrower than a pixel row can fall between two rows and vanish. `_deck` widens the gap to one
  row and lightens it by its share of the row (analytic antialiasing of a line).
- A `Box` that crosses the camera plane (the floor, the roof) is cast over the whole screen. Fine for static
  shapes; the rafters stop at 3 m up the slope so that they stay in front of the camera.
- The rail's screen band is its front face plus its top face (the eye is above it), the beam's is front plus
  underside (the eye is below). Derive the world height from the right edges: back top to front bottom.

## Phase 3 (2026-12-13): the palm and the shrubs

`beach/objects/palm.py` and `beach/objects/shrubs.py`; nothing else changed. Palm: 16 static shapes (15
trunk cylinders, the crown knot), 148 moving cards for the palm in view (15 fronds, 74 segments, two cards
each) and 104 for the unseen canopy (13 fronds, 4 segments each; see "The unseen canopy"). Shrubs: 36 moving
cards (one per leaf, five plants). A follow-up after the first review made the leaves brighter and more
contrasted, the crown denser and added the canopy; the sections below describe the result.

**The canopy was then removed by the coordinator** (see "The dapple on the deck" below): the palm now has
15 fronds and 148 cards and nothing else; wherever a line below speaks of the canopy, its cards, its cost or
its travelling shade, it describes what was tried, not what is in the code.

### Depth, and why

A single image does not fix the palm's depth. Foot at z = 8.0 m, crown at z = 9.0 m: the trunk leans left and
a little out to sea. The measured widths (4.8 % of the frame at the foot, 4.2 % at 54 % of the height, 2.4 %
under the crown) are then 0.42, 0.37 and 0.20 m across, a coconut palm with a swollen foot; the trunk is
2.7 m long and the longest frond 3.3 m. It is a young, short palm: that is what the picture shows, and no
depth makes it a tall one (nearer, the trunk is a sapling's; further, the foot sinks far below the deck).
The foot, seen at 67.6 %, is at y = -0.13 m; the shrubs' feet (75 to 79 % at z = 5.0 to 5.2) are at
y = -0.03 to -0.10 m. So the picture puts the sand about 0.1 m below the deck near the railing (a number for
phase 4). The trunk goes on down to y = -1.6 m, and the edges were measured across a leaning trunk, so the
radius is the half-width times the cosine of the lean.

### Measured on the reference (refined from the brief)

- Trunk edges by row (brown against the sea, per cent of the width): y 30 %: 82.2-84.6; 36: 84.0-86.7;
  42: 85.7-88.9; 48: 87.3-90.8; 54: 88.6-92.8; at 60 % the left edge is 89.7 (the brief had 88.5) and the
  right edge is behind the post; the foot's left edge is 90.4 at 67.6 %. The trunk is curved: nearly upright
  at the foot, 30 degrees off upright under the crown.
- Fronds: each rib is a base, a point half-way and a tip read off a crop, plus a depth for the last two
  (`FRONDS` in the file). The named ones, tip of the rib: long left (52.7, 31.5); under the thatch
  (53.5, 14.5); low left (64.3, 39.0), its leaflets hang to 42; down (77.6, 35.0); over to the right
  (97.8, 13.0); behind the right post (98.8, 36.0). Three go up behind the fringe and one back to the left.
- Leaflets hang 8 to 9 % of the height below the long frond's rib (0.5 m) and stand 3 % above it.

### How a frond is built (the settled method)

- The rib is a quadratic curve through the three measured points, cut at equal steps of arc length. On
  each segment two cards share the rib as one edge and tilt down from it, each side by its own angle. Seen
  from below, the side toward the camera shows above the rib and the far side hangs below it: a tilt of 15
  degrees near and 70 far gives the long frond its comb of hanging leaflets; 25 and 30 gives the low frond,
  which comes toward the camera, its broad underside.
- One mask per card, in coordinates that run along the whole frond, so leaflets continue across segments:
  leaflets 0.12 m apart (3.6 px), slanting toward the tip, solid by the rib and narrowing to 45 % of the
  spacing (1.6 px) at their ends, each with its own length; none on the stalk; the rib 3 px wide at the
  base and 1 px at the tip. Each card runs 6 % past its segment at both ends so that no wedge opens on the
  outside of the arch.
- Wind moves only the rib's nodes: every node is pushed the same way at the same moment, by
  `reach x (1 + s) x angle` (reach = distance from the base, s = 0..1 along the rib): a swing about the
  base, with the tip pushed twice as far. Sideways 0.032 rad and up and down 0.018 rad at full drive, from
  the shared gusts and two motions of the frond's own (5 to 9 and 13 to 19 cycles per loop, each frond its
  own pair and phase). The roof is twisted about the rib, up to 6 degrees at the tip. No wave runs along the
  rib, so it cannot swim.
- The gusts are averaged over 0.8 s (`s.wind` takes a time: seven samples around `s.t`). The quickest gust
  (43 cycles per loop, 1.4 s) made the leaflet tips flicker and a frond is too heavy to follow it. Slower
  own motions and this average halved the pixels changing per frame (244 to 122) and the flicker (10 to 4).

### Colours

Albedo = the reference's colour (linear) / the light the surface really gets at 15:00, checked by sampling
the reference and the render in the same windows. The sun is ahead and high, (-0.08, 0.82, 0.57), so nearly
every leaf seen from the veranda is lit through the blade (`translucency` 0.55 for the palm, 0.5 for the
shrubs): light about 1.0 to 1.1 where the sun comes through, about 0.43 in another leaf's shadow.

- The reference's leaves span more than that: lit (224, 197, 84), shaded (83, 81, 23), a ratio of 8.6 in
  linear light against the renderer's 2.5. The renderer has no ambient occlusion, so a leaf deep in the
  crown gets the whole sky. So a leaflet's albedo lies between two colours: `SUN_LEAF = (0.93, 0.80, 0.16)`,
  a leaflet with the sun through it (the brightest quarter of the right-hand fronds, kept under 1.0), and
  `DEEP_LEAF = (0.085, 0.115, 0.022)`, a leaflet in the crown's shade (the reference's darkest quarter is
  0.09 linear, and such a leaflet still gets 0.45 to 1.0 of light here). Each frond side has a `shade`
  (0.22 to 0.86): where it sits between the two, read off the reference window by window; the left-hand
  fronds lose part of it toward their tips. Each leaflet then gets its own offset, up to +-0.5 on the
  sunlit sides and a third of that on the shaded ones, which are even in the reference. It is baked
  occlusion, the same at every hour.
- First version: one albedo `(0.56, 0.52, 0.07)` times a shade of 0.4 to 1.0 and +-28 % between leaflets.
  Side by side it read as flat grey-olive; the bright quarter stopped at (192, 190, 82).
- **The bright end is not reached**: (245, 231, 156) by the post against (219, 201, 94); (234, 209, 106)
  over the lantern against (226, 208, 98); (224, 197, 84) on the long frond against (203, 196, 98). A
  leaflet lit through the blade gets about 0.85 of light, so 245 would need an albedo of 1.2 in red.
- Ribs and stalks `(0.95, 0.82, 0.16)`, 3.5 px across at the knot (0.058 m half-width), 1 px at the tip.
- The reference's fronds are yellow-olive by number (red about equal to green), not the green they seem.
- Bark `(0.42, 0.215, 0.115)`: (112, 80, 63) on the shaded middle; up to 1.6 times that toward the left
  limb, (142, 102, 81) in the reference. Rings every 0.11 m (3.5 px) along the trunk's own axis.
- Shrubs: the left plants `(0.33, 0.35, 0.010)` with a pale sheen, the right ones `(0.80, 0.74, 0.12)`.
- **Moonlight**: the first version turned leaf pixels blue-green at night in `paint()` (`moonlit()`). The
  core now has a night grade for everything (`config.NIGHT_TINT`, in `lighting.shade`), so that code and
  both `paint()` methods were removed by the coordinator. Do not add a per-object night tint back.

Sampled at 15:00, sRGB, darkest quarter / middle half / brightest quarter of the leaf pixels in each window:

| Where | Reference | Render |
|---|---|---|
| long frond, top | (83, 81, 23) / (117, 112, 42) / (224, 197, 84) | (76, 77, 32) / (120, 123, 58) / (203, 196, 98) |
| long frond, hanging leaflets | (91, 92, 51) / (103, 103, 56) / (117, 117, 71) | (54, 61, 24) / (92, 91, 38) / (177, 172, 85) |
| long frond, tip | (91, 97, 58) / (98, 107, 72) / (111, 123, 104) | (93, 90, 39) / (131, 128, 58) / (185, 179, 88) |
| low frond, middle | (83, 81, 18) / (96, 94, 35) / (122, 116, 81) | (75, 83, 40) / (127, 115, 54) / (164, 161, 79) |
| low frond, tip | (94, 95, 49) / (105, 109, 73) / (127, 137, 123) | (55, 61, 27) / (99, 101, 49) / (159, 155, 76) |
| frond under the thatch | (91, 93, 45) / (102, 105, 69) / (118, 122, 103) | (56, 63, 27) / (105, 104, 48) / (173, 156, 71) |
| frond going down | (102, 107, 50) / (139, 127, 39) / (193, 174, 138) | (119, 115, 58) / (155, 146, 77) / (165, 152, 74) |
| right, over the lantern | (129, 122, 20) / (173, 155, 62) / (234, 209, 106) | (138, 125, 55) / (138, 139, 76) / (226, 208, 98) |
| right, by the post | (130, 122, 31) / (179, 164, 56) / (245, 231, 156) | (129, 119, 54) / (209, 192, 91) / (219, 201, 94) |
| trunk at 45 %: left / middle / right third | (140, 101, 79) / (103, 74, 58) / (147, 106, 84) | (134, 95, 74) / (117, 85, 69) / (103, 79, 67) |
| shrub, left edge | (73, 80, 5) / (114, 116, 18) / (171, 168, 60) | (92, 93, 11) / (103, 104, 15) / (168, 168, 111) |
| shrub, right of the left post | (112, 110, 4) / (154, 146, 14) / (215, 204, 111) | (92, 96, 12) / (124, 126, 20) / (170, 170, 110) |
| shrub, right edge | (188, 176, 48) / (230, 215, 131) / (248, 233, 166) | (142, 136, 63) / (173, 165, 72) / (208, 200, 109) |

The left-hand windows hold both sides of a frond, so their bright quarter is the sunlit near side and stays
well above the reference's; their middle and dark quarters are what the `shade` values were solved on.

Other times, medians in a window (with the core's night grade): 18:30 the long frond (147, 105, 40) against
`sunset.png` (134, 101, 46), the frond by the post (205, 139, 50) against (122, 89, 28), the trunk
(95, 56, 44) against (91, 56, 46). 22:00 the long frond (36, 47, 54) against `night.png` (24, 32, 41), the
trunk (24, 31, 37) against (48, 34, 35); the shrubs' dark / median / bright quarters are (26, 36, 39) /
(38, 50, 55) / (58, 75, 84) on the left and (30, 40, 46) / (45, 58, 64) / (67, 86, 97) on the right: dark
blue-green leaves, the right ones a little lighter, as by day. `night.png` has them warm, (52, 39, 13), in
the lantern's light, which is phase 5.

### Numbers

- Trunk edges at 15:00, reference / render, per cent of the width: y 30: 82.2-84.6 / 82.2-84.7; 36:
  84.0-86.7 / 83.8-86.9; 42: 85.7-88.9 / 85.6-89.1; 48: 87.3-90.8 / 87.2-90.9; 54: 88.6-92.8 / 88.4-93.1;
  60: 89.7 / 89.7-94.4; foot 90.4 / 90.0. One pixel is 0.31 %.
- Rib tips at 15:00 (the wind has moved them a little), reference / render: long left (52.7, 31.5) /
  (52.5, 31.9); under the thatch (53.5, 14.5) / (53.5, 13.9); low left (64.3, 39.0) / (64.5, 39.6); down
  (77.6, 35.0) / (77.5, 34.5); over to the right (97.8, 13.0) / (97.8, 12.9); behind the post (98.8, 36.0) /
  (98.9, 36.2). Crown: the knot at (81.2, 22.6) by construction, frond bases at (80.2-81.6, 20.3-21.8).
- Cost, mean of 24 frames round the clock: sky and veranda 23.5 ms, with the palm and its canopy 97.0 ms,
  with the shrubs too 107.9 ms (slowest frame 125 ms). So the three add 84 ms; the limit is 150. (Before the
  follow-up: 55 ms for ten fronds and the shrubs.)
- Loop: frame 1799 to 0 changes 184 pixels by more than 10/255 on the palm's and shrubs' pixels, frame 0 to
  1 changes 179 and 1798 to 1799 changes 144; on the deck's pixels the seam changes 0.
- Flicker on the leaves, 40 consecutive frames: pixels changing per frame 144 at 15:00, 115 at 18:30, 88 at
  22:00; changed and back two frames later: 5.7, 1.8, 1.7 per frame.
- The dapple on the deck (9,209 deck pixels), 40 consecutive frames: 347 pixels change per frame at 14:30,
  494 at 15:00, 395 at 15:30 (15 at 18:30, 30 at 22:00); changed and back two frames later: 13, 22, 35 per
  frame. This is the shadow travelling, not the wind: with the canopy's sway set to 0 the numbers are the
  same. See the next section.

### The dapple on the deck: an unseen canopy, tried and replaced (coordinator)

`afternoon.png` shows broken palm shade all over the deck and the table. The palm on the right cannot cast
it (see the next section), so the worker was asked for a second crown of real fronds above the top of the
frame, casting shadows only. It was built (two crowns, 13 fronds, 104 cards, always at least 14 px above the
frame, about 18 ms a frame) and removed again, for reasons worth keeping:

- **The shade raced.** An afternoon hour is 3.3 s of film and the canopy had to be at least 2.5 m up to stay
  out of view, so its shadow crossed the visible deck in about 1.5 s, toward the camera; 5 % of the deck's
  pixels changed every frame. Setting the wind's swing to zero changed nothing: it was the sun.
- **It looked wrong.** Cast shadows are hard-edged and the fronds were coarse: big dark jagged blots, where
  the reference has soft shade with small patches of light. It shaded the sand as well, and 30 % of the
  visible palm when the far crown stood on the sea side of it.

What replaced it is in the core: `lighting.dapple` (constants `DAPPLE_*` in `config.py`). Sunlight and
moonlight pass through a pattern on a virtual plane 0.9 m above the deck before reaching anything near the
veranda; each lit point looks up along the light to that plane. The pattern is two crossing layers of
stretched noise with soft-edged gaps; the share that is leaf is set by a quantile, so `DAPPLE_SHADE` means
what it says. Because the plane is low the shade creeps with the sun instead of racing, it falls properly
on deck, table and posts, it fades out over the sand and when the light is lower than 14°. Measured on the
same window of the deck at 15:00, luminance at the 10/25/50/75/90th percentiles: reference 64/71/78/91/115,
render 64/81/86/92/133; brightest patches (204,132,82) against (199,125,82); 88 % of the reference's deck is
in shade, the pattern is 80 % leaf. Over the loop: deck pixels that change and change back two frames later
0.4 a frame; the largest frame step with the dapple moving is 1087 pixels (low morning sun).

Also in the core since this phase: the **night grade** (`lighting.shade`, `config.NIGHT_TINT`,
`NIGHT_SHARE`): what the sky and the moon light loses 80 % of its own colour at night and turns blue, in the
ratio of the palm leaves in `night.png`; what lamps light keeps its colour. It replaced a tint the palm and
the shrubs first applied to their own pixels in `paint()`, which left blue leaves beside brown wood.

Whole scene after these changes: about 97 ms a frame; frame 1799 to 0 changes 199 pixels by more than
10/255, the median step 214.

### Where the palm's shadow falls

Shadow rays from a grid on the deck (y = 0) and on a sand plane at y = -0.13 m, against the palm's shapes:

| Hour | On the sand | On the deck |
|---|---|---|
| 13:00 | 4.4 m2, x 0.5..5.1, z 7.3..9.5 | none |
| 15:00 | 4.1 m2, x 0.4..5.0, z 6.2..8.2 | none |
| 16:30 | 6.1 m2, x 0.4..4.8, z 4.3..8.2 | 0.7 m2 at the far right, x 1.7..4.8, z 3.4..4.2 |
| 18:30 | a strip x 3.5..4.1 | a strip x 2.8..3.8, the whole depth of the deck: the trunk's shadow |
| 07:00 | x 3.2..4.1, z 7.8..15.9: away from the veranda | none |

At 15:00 the shadow is on the sand beyond the railing, right of centre, 2 to 4 m short of the deck (the deck
ends at z = 4.28). The dapple all over the reference's deck and table cannot come from this palm with this
sun: the sun is ahead and 55 degrees up, and the crown is 4.7 m beyond the deck's edge and 2.3 m above it.
The geometry was not bent for it. Ways to get it, for the coordinator: a second palm behind or above the
camera that is never seen (only its shadow), or a dappled light pattern on the deck in phase 6.

### Looked at, and changed (three rounds)

1. First render: the silhouette already read as the reference's. Changed: leaves had one flat khaki
   (shade per frond side, a yellower sunlit albedo, more tone between leaflets); ribs thicker and paler; the
   low and the down frond broader; the trunk 5 % thinner (rendered edges fall on whole pixels), its left limb
   lighter, rings stronger; the shrubs were a few thin blades behind the post: more and broader leaves, the
   left plant's foot moved right so its fan clears the post, deeper green with a sheen.
2. Second: leaves a little greener; the long frond's top and the frond under the thatch darker; the low
   frond's leaflets longer; the plant in front of the trunk smaller and darker; the right plants less grey.
   07:00, 18:30 and 22:00 looked at together: the night fronds were olive, hence `moonlit()`. Motion slowed
   and the gusts averaged (numbers above), before this look.
3. Third: the side by side reads as the reference. No change.

### Still off

- The crown now has 15 fronds, with the five added ones measured on a crop (between the long frond and the
  one under the thatch, two on the right, one more up the middle, one leafless spear). The sheaf of stalks
  is 3.5 px at the knot; the reference's stalks are about as thick but stand out more, bright yellow against
  dark green.
- Leaf colour: the bright end is short of the reference's (see Colours); the long frond's hanging leaflets
  and the tips of the left-hand fronds have a brighter bright quarter than the reference, (177, 172, 85)
  against (117, 117, 71), because the sunlit near side shows among them; the reference is duller and bluer
  there, partly sky seen through thin leaflets.
- (Superseded: the canopy is gone and the dapple is the core's, soft-edged and slow; see "The dapple on the
  deck".) The dapple: hard-edged, coarser than the reference's, and it travels. After 15:30 the right of the
  deck has none.
- The trunk has no sunlit patches on its right side (the reference: (216, 166, 130) low on the right) and
  its rings are faint at this size; it is a stack of 15 cylinders, the taper's steps are under a pixel.
- 18:30: the fronds are lit through the blade by the sun straight ahead, and the brighter albedo makes the
  right-hand ones glow: (205, 139, 50) by the post against `sunset.png`'s (122, 89, 28). The long frond,
  (147, 105, 40), is close to the reference's (134, 101, 46). Not a silhouette.
- 07:00: front-lit by the weak morning sun, dark olive with the trunk's left side lit; no reference.
- The right-hand shrubs are paler in the reference, (230, 215, 131), than an albedo under 1 can give with
  the light they get from behind; the plant at the trunk's foot is a few thin blades.
- The shrubs' feet show where the sand will be; until phase 4 they stand in the air under the rail.
- Leaflet edges are stair-stepped and the combs' teeth are 1 to 2 px: without supersampling every tooth
  that moves changes whole pixels, which is the flicker counted above.

### Pitfalls

- A frond in the picture plane hides its sideways swing (it is in depth); what shows is the up and down
  motion. Fronds toward or away from the camera show the sideways swing.
- Leaflets on the camera's side of a rib show *above* the rib when seen from below, the far side below it.
- `x_at` / `y_at` with a per cent outside 0..100 are fine: tips beyond the frame keep a frond's direction.
- `Card` needs `a` and `b` not parallel: a leaf's width vector comes from `cross(b, facing)`, so `facing`
  must not point along the leaf.
- An object's `paint()` sees only the nearest opaque surface per pixel: `frame.mask(name) & (frame.part >=
  number of static shapes)` gives the moving cards' pixels.
- A card that is never in view costs nothing to cast (its screen rectangle is empty) and little to shadow:
  the canopy's 104 cards add about 18 ms (the five added fronds of the palm in view, 34 cards, add 14).
- Anything above and out to sea of an object shades it at some hour of the afternoon. Check with shadow
  rays from the object's own points, not only from the ground.
- `Renderer()` without arguments uses the objects made when `beach.scene` was imported; to try other
  constants in a script, build the objects again and pass them in.

### Core features missed

- Supersampling of chosen pixels (the leaflet combs, the leaf edges).
- Ambient occlusion, or a per-material ambient factor: the `shade` table stands in for it.
- A night grade for the whole image (since added to the core).
- Soft shadow edges, or a shadow that can be told to stay put: the dapple needs one or the other.
- A tapered cylinder (cone frustum) and a way to give `Card` a bend would make the trunk one shape and a
  frond far fewer cards.
- Light through a leaf is the light's colour times the albedo; a real leaf lets through a yellower green
  than it reflects (`Material` has one albedo for both sides).

## Phase 4 (2026-12-13): the shore and the sea

All of it is `beach/objects/shore.py`; nothing else changed. Three static shapes (parts 0, 1, 2: `berm`,
`face`, `sea`), no moving shapes, no lights; everything that moves is done in `paint()`.


### Decisions taken by the coordinator after it

- **The sea stays a white diffuse plane painted by `shore.paint()`**, not `kind="water"` (the worker's
  reason below: a white surface is a probe for the light on the water, shadows and night grade included).
  The Plan's `Material(kind="water")` and `lighting._water` are therefore unused; phase 6 adds the
  reflections in `shore.py`, where the mirror direction and Fresnel already are.
- **`Material.shadowed`** (new in the core: `types.py`, `gbuffer.py`, `lighting.shade`): how much of a shadow
  cast by the sun or the moon shows on a surface, 1 by default. The sea has 0.2 (`shore.SEA_SHADOW`): at
  07:00 the veranda's and the palm's long shadows lay across the water as dark diagonal bars.
- **`config.SAND_COLOR` is left as it is**, (0.74, 0.60, 0.40), though the sand that matches the reference is
  (1.00, 0.615, 0.385). It only tints the bounce light (`ambient_ground`), and the veranda's albedos were
  solved against that bounce; changing it would mean solving them again for a third time.
- Whole scene: about 119 ms a frame; frame 1799 to 0 changes 332 pixels by more than 10/255, the median step
  235, the largest 1493 (morning, the dapple and long shadows moving).

### Levels, slope and waterline (constants at the top of the file)

| Constant | Value | Why |
|---|---|---|
| `RIDGE_Z`, `RIDGE_Y` | 8.0, -0.13 | the palm's foot (phase 3) is on the sand here |
| `BERM_SLOPE` | 0.02 | deck to ridge: -0.056 m at the deck's edge, -0.07 at z = 5 (the shrubs' roots: -0.03 .. -0.10) |
| `FACE_SLOPE` | 0.08 (4.6°) | the beach face from the ridge into the sea |
| `SEA_LEVEL` | -0.50 | still water |
| `Z_WATER` | 12.625 | derived: where still water meets the face; seen at 63.5 % |

`sand_height(z)` gives the sand's height for other objects. How the numbers were chosen: the reference fixes
only rows (dry sand from 66 %, wet band 64–65.5 %, foam 61–64 %, open sea above 61 %); the sand must pass
through the palm's foot and the shrubs' roots, which a single plane cannot do together with a waterline at a
sensible distance (a plane at -0.1 m reaches 66 % at z = 8.4, right behind the palm). So: a nearly level berm,
then a face. With the sea 0.37 m below the ridge and a 4.6° face, the rows fall where the reference has them:
the wet band's upper edge on the face at z = 10.0 (65.5 %), the still waterline at 63.5 %, 61 % on the water
at z = 14.5. On the face one pixel row is 0.2 to 0.35 m of sand, on the water at the breakers 0.4 to 0.5 m:
the whole wash is five or six rows high.

Both sand shapes are rotated `Box`es whose top faces meet at the ridge (no custom shape was needed); the sea
is a `Plane`, so the horizon is the plane's own edge at exactly 44 % and cannot move.

### The sea is a white diffuse plane, on purpose

`paint()` runs after the light and must build the water's colour from the light that reaches it, shadows
included, and `Frame` has the lit colour but not the light. A white diffuse surface is a light probe: after
`lighting.shade` its pixels hold exactly the light on the water (sun or moon with cast shadows, sky light,
night grade). With `kind="water"` the frame would hold the placeholder's mix of albedo, mirrored sky and glint,
which cannot be divided out near the horizon (Fresnel goes to 1) and will change in phase 6. Cost: `--debug
material` shows the sea as diffuse and `frame.kind` does not say water; use `frame.mask("shore", part=2)`.
The sand's light is recovered the same way, as lit colour ÷ albedo, with the albedo put through the night
grade first (`grade()` in `paint()`): exact by day, and at night as long as the light is near grey.

### What `paint()` does

- **Sea** = body × light × (1 − F) + mirrored sky × F. `BODY` is a table of body colours by row (deep blue at
  the horizon, turquoise, then sand-green in the shallows). F is Fresnel with a floor on the angle
  (`ROUGH`), so it is 0.54 at the horizon and 0.30 at 60 %. The mirrored sky is `lighting.sky_gradient`
  along the reflected ray tilted up, 10 % from just above the horizon and 90 % from about 30° up
  (`MIRROR_*`): a rough sea shows the high sky, which is why it is darker than the sky above the horizon.
  A flat mirror gave a horizon as pale as the sky, (141, 198, 251), against the reference's (50, 139, 217).
- **Fitting `BODY`**: per row, the median along the row of `afternoon.png` (columns 10–46 % and 57–80 %), put
  back through the tone map, minus the mirrored share, divided by (1 − F) × light. One pass converges, since
  the model is linear in the body colour. Rows from 58.6 % down were set by hand: the foam is in the way.
- **Swell streaks** live in screen-like coordinates (`v = sqrt(rows below the horizon)`, azimuth `x / z`), not
  in metres: a real 4 m swell is under a pixel row beyond 24 m and would shimmer. Two sets of crests drift
  toward the shore (12 and 18 spacings per loop) through a fixed patchwork that decides where a crest shows,
  so crests form and fade. A crest is a Gaussian at least 0.75 rows thick and fades where its spacing
  nears two rows, so nothing moves near the horizon. A crest is paler water: it mirrors the low sky, which
  makes it orange at sunset.
- **Sparkles**: a fixed 1.4 % of the sea's pixels blink, each with its own whole number of cycles per loop,
  toward the sun's azimuth, only with the sun in front and more than 8° up. The paths are phase 6.
- **Sand**: albedo with broad patches and dimples; in `paint()` the relief's slopes (cached per pixel) are
  raked by the sun or the moon, so dimples have a lit and a shaded side that turn with the hour.
- **Wet band**: fixed, up to `WET_REACH` (its edge wanders ±0.6 m along the shore); wet sand keeps `WET` of
  the lit sand and mirrors 30 % of the sky: the grey-lilac sheen.
- **Waves**: `WAVES = 12` per loop, 5 s each. A wave lives two periods (`_front`): 6.25 s coming in from
  5.5 m out as a thin crest that whitens and widens, 1.65 s running 2.3 m up the sand, 2.1 s sliding back
  while its foam dissolves. Two are alive at any time, half a life apart: the bore on the beach and the
  thinner line out to sea, as in the reference. The front arrives up to ±0.3 periods early or late along the
  shore (`lag`, fixed) and has scallops (two |sin| lobes, 3.4 and 1.9 m, sliding along the shore 1 and 2
  cycles per loop). Foam is white × the light on the pixel, solid at the front and lacy behind. Behind the
  front on the sand lies a water film (darker, glossier). Every edge is as soft as one pixel row at that
  depth (`_Field.soft`), so the wash glides instead of jumping a row at a time.
- **Night**: the core's grade gives every surface the same tint. On the sea's body it left too much red
  ((23, 44, 65) against `night.png`'s (1, 33, 70)), so the body is graded with `SEA_NIGHT_TINT`, the foam
  with `FOAM_NIGHT_TINT`, and the graded sand is nudged from green-grey to `night.png`'s lilac-grey
  (`NIGHT_SAND`). All three are scaled by `s.stars`, so they come in with the grade.

### Colours at 15:00, reference → render (sRGB, medians of a small window, whole scene)

Column x = 30 % / column x = 68 %. Rows 60–66 % are the wash, where the render is one instant of a 5 s cycle;
the second table gives those rows over a whole wave.

| y % | x = 30 % | x = 68 % |
|---|---|---|
| 44.5 | (44,142,219) → (53,136,218) | (53,146,220) → (50,135,217) |
| 45 | (39,144,220) → (62,143,221) | (52,153,223) → (49,140,219) |
| 47 | (42,156,225) → (67,160,227) | (64,173,235) → (46,156,225) |
| 49 | (58,170,234) → (47,164,228) | (30,154,211) → (47,164,228) |
| 51 | (39,169,225) → (54,174,231) | (66,185,235) → (54,174,231) |
| 53 | (78,184,237) → (61,179,230) | (81,188,236) → (61,179,230) |
| 55 | (62,185,219) → (72,186,227) | (70,184,204) → (70,186,226) |
| 57 | (106,198,233) → (133,199,235) | (111,201,222) → (95,197,224) |
| 59 | (140,199,202) → (143,201,221) | (149,204,209) → (129,201,206) |
| 60 | (154,196,210) → (226,238,247) a crest | (166,202,202) → (145,194,204) |
| 61 | (169,199,219) → (156,195,207) | (179,203,210) → (192,216,235) |
| 62 | (236,229,235) → (166,199,213) | (246,234,225) → (206,224,235) |
| 63 | (244,237,242) → (171,201,216) | (253,252,252) → (184,210,224) |
| 64 | (236,216,217) → (228,232,247) | (252,231,221) → (236,239,249) |
| 65 | (217,205,219) → (250,251,253) foam at the top of its run | (226,213,219) → (248,249,252) |
| 66 | (242,207,177) → (219,207,220) wet edge | (249,210,179) → (250,241,240) |
| 67 | (252,220,187) → (240,202,171) a dimple | (253,223,190) → (252,232,199) |
| 72 | (254,230,200) → (241,204,173) a dimple | (253,228,195) → (252,229,196) |
| 80 | (253,230,196) → (251,227,193) | (246,206,173) → (252,230,196) |

Over one wave at 15:00 (50 frames, columns 12–88 %): share of the time a pixel of the row is foam-white
(all channels above 222) or wet-lilac, and the mean colour.

| Row centre | Foam | Wet | Mean |
|---|---|---|---|
| 59.7 % | 0.02 | 0.15 | (153,195,213) |
| 60.3 % | 0.16 | 0.27 | (175,205,221) |
| 60.8 % | 0.39 | 0.29 | (199,219,231) |
| 61.4 … 63.1 % | 0.50 … 0.33 | 0.14 … 0.59 | (207,223,233) … (201,218,231) |
| 63.6, 64.2 % | 0.43, 0.48 | 0.55, 0.51 | (210,211,234), (218,217,233) |
| 64.7 % | 0.32 | 0.68 | (219,216,229) |
| 65.3 % | 0.14 | 0.58 | (212,206,222) |
| 65.8 % | 0.03 | 0.31 | (203,196,214) |
| 66.4 % | 0 | 0 | (246,217,185) dry |

Boundaries against the reference: horizon 44.0 % (43.6–44); foam 60.5–65 % at its widest, mostly 61–64.5
(61–64); wet band up to 65.8 % with a wandering edge (65.5); dry sand from 66 % (66). All within 1 %.
(These rows were measured with `WET_REACH = 2.75`; it is now 2.6, a quarter of a row less.)

### Other times (whole scene, same windows)

| Where | 18:30: `sunset.png` → render | 22:00: `night.png` → render | 07:00 render |
|---|---|---|---|
| sea, 45–48 % | (80,85,135), (92,85,116), (131,96,116) → (106,104,151) | (1,26,61) → (6,33,56) | (69,118,181) |
| sea, 50–52 % | (83,106,144), (80,102,136) → (91,112,150) | (1,33,70) → (9,42,65) | (60,125,181) |
| sea, 56 % | (45,96,116), (54,97,119), (88,102,102) → (94,117,145) | (0,30,54) → (16,51,73) | (93,140,183) |
| sea, 60 % | (107,107,123), (113,113,132) → (115,115,133) | (16,46,79) → (25,54,75) | (97,132,157) |
| foam, 62 % | (182,147,159) → (184,145,146) | (112,124,161), (80,105,158) → (78,103,146) | (169,169,187) |
| wet band, 64 % | (169,123,136), (163,118,130) → (154,116,134), (168,125,138) | (43,57,91) → (59,66,88) | (120,126,159) |
| sand, 66–72 % | (202,129,106), (218,140,110) → (211,130,99), (201,126,99) | (64,63,82), (79,76,94) → (82,82,101), (81,81,100) | (172,139,123) |
| sand, 80 % | (196,124,96) → (196,123,97) | – | (167,134,119) |

The sea follows the sky and the hour: violet-blue at sunset, dark blue at night, grey-blue in the morning;
nothing in it is a fixed colour except the body albedo, which the light multiplies.

### Numbers (MacBook Air M2, 320x180)

- Cost: the scene without the shore 93.5 ms a frame, with it 117.5 ms: **+24 ms**. Of that `paint()` is
  3.4 ms; the other 21 ms is the core lighting 16,000 more pixels (their shadow rays against the palm's and
  the shrubs' cards). The first frame takes 80 ms more: `_Field`, the per-pixel constants, is built once.
- Loop, sky + shore only, shore pixels beyond the dapple (22,720): frame 1799 → 0 changes **0** pixels by more
  than 10/255. Over all 1800 frames the step is 30 pixels in the median, 155 at the 99th percentile, 203 at
  most (the wash and the sparkles: they are meant to move); pixels that change and are back two frames later:
  0.01 a frame on average, 2 at most. Horizon rows 79–81: the largest step in the loop is 5/255 (dawn),
  1/255 at 07:00, 15:00, 18:30 and 22:00.
- Whole scene, shore pixels in view (15,950), 40 frames: 15:00 step 61 median / 98 max, back-after-two 1 / 2;
  18:30 0 / 3 and 0; 22:00 0 / 26 and 0 / 1; **07:00 247 / 506 and 13 / 27**, and frame 1799 → 0 changes 241.
  The 07:00 numbers are not the shore's: with only sky and shore they are 2 / 15 and 0. They are the hard
  shadows of the palm's and the shrubs' moving cards, which the low sun behind the camera throws 8 m long over
  the sand, the wash and the sea.
- The palm's shadow at 15:00 is on the sand right of centre, between the right-hand uprights, as predicted
  in phase 3 (x 0.4..5.0, z 6.2..8.2); the railing's and posts' shadows show on the sand at 07:00.

### `config.SAND_COLOR` does not agree

The bounce light uses `SAND_COLOR = (0.74, 0.60, 0.40)`. The sand that matches the reference has
`SAND = (1.00, 0.615, 0.385)`: the same green and blue, a third more red. The reference's sand is above the
tone map's knee in red, (253, 233, 201), which under a light of 1.25 needs an albedo of 1. Left alone, as
asked: a redder bounce would make the roof's underside redder.

### Looked at, and changed (three rounds)

1. First look (three instants of a wave above each other, under the reference): sea, horizon, sand and the
   palm's shadow were right at once. Changed: the sparkles covered the sea like stars (5 % of pixels → 1.4 %,
   dimmer, nearer the sun's azimuth); the foam was a thin faint line (wider and more solid, whitening earlier,
   scallops 0.4 → 0.9 m); dimples smaller and deeper; `BODY` refitted and `WET` solved from the reference.
2. Second look (15:00, 18:30, 22:00 against their references, and 07:00): the sunset horizon was too red
   (low-sky share of the mirror 0.22 → 0.1, which also fixed the 15:00 horizon's red); night foam too grey
   and night sand green (the two night tints); the wet band's edge was a ruled line (it wanders now, and the
   run-up follows it); the crest out to sea whitened too early (foam at 60 % a third of the time).
3. Third look: reads as the reference at 15:00. No change.

### Still off

- The foam is smooth and soft-edged: the reference's is lace with a crisp scalloped edge. At 3 rows per
  metre there is no room for lace, and the soft edges are what keep the wash from jumping rows.
- Sunset: the sea is an even violet, (106, 104, 151), where `sunset.png` is darker and teal-blue with dark
  troughs, (45, 96, 116), and orange toward the sun. The orange is the golden path (phase 6); the dark troughs
  would need waves that tilt the mirror. The sand at 72 % is a little darker than the reference.
- Night: the sea at 56–60 % is lighter and greener than `night.png`, (16, 51, 73) against (0, 30, 54).
- No reflections of clouds, sun, moon or boats, and no paths: phase 6. Because the sea is not
  `kind="water"`, phase 6 has to add them in `paint()` order after the shore (or in this file); the mirror
  directions and Fresnel are in `_Field` (`mirror_low`, `mirror_high`, `fresnel`).
- The sparkles are single white pixels; the reference has soft glitter on the right, where its sun is (the
  renderer's 15:00 sun is slightly left, see phase 2).
- (Superseded: the sea now shows a fifth of a cast shadow, `SEA_SHADOW`, see the coordinator's decisions
  above.) Shadows on the sea are as dark as on the sand (the body term loses all its direct light); on real water a
  shadow hardly shows. At 07:00 the palm's shadow lies clearly across the water.
- The waves do not answer the wind, and the swell streaks are not the same crests as the breakers.
- Dimples are static shapes with moving shading; the reference's ripples are finer than a pixel here.

### Pitfalls

- `Renderer` with only sky and shore sees sand where the deck would be, and the core's dapple moves on it
  (400 pixels a frame at 15:00): mask rows below 150 out before counting flicker.
- A snapshot is one instant of the wash. Compare boundaries over a whole wave (150 frames), not on one frame.
- A static albedo is not available in `paint()` (`Frame` has no albedo): `_Field` casts the shore's own
  shapes once and keeps albedo, position and everything else per pixel, indexed by the frame's mask.
- `value_noise(x, 0 * x + c)` along one axis gives a smooth random function of x: used for everything that
  varies along the shore.
- Anything periodic must close: the wave phase is `WAVES * s.t` taken modulo 2 (a life is two periods), so
  `WAVES` must be even; the scallops use `0.5 * s.phase(2)` inside `|sin|`, whose period is π.

### Core features missed

- The light itself in `Frame` (irradiance per pixel, before albedo and grade), or the albedo: either would
  let the sea be `kind="water"` and remove the white-probe trick and the grade arithmetic in `paint()`.
- A shadow strength per material (asked for in phase 1 too): water should take a weak shadow. (Added since:
  `Material.shadowed`.)
- A night tint per material instead of one for all (sea, foam and sand each needed their own).
- Supersampling or soft shadows: the palm's shadow on the shore is where the morning flicker comes from.

## Phase 5 (2026-12-13): the table, the drink, the lantern and the boats

Three files, nothing else changed: `beach/objects/table.py` (`Table`: 52 static shapes, the table and the
drink), `beach/objects/lantern.py` (`Lantern`: 17 moving shapes, the flame an 18th while it is lit, two
lights), `beach/objects/boats.py` (`Boats`: no shapes, both boats are drawn in `paint()`).


### Decisions taken by the coordinator after it

- The worker's four departures from the brief are accepted: the table top's own shadow arithmetic
  (`shadowed=0.0` and `paint()`), the fill light beside the flame, the dusk factor on the lantern's light, and
  the boats painted with coverage instead of being shapes.
- **Night under the lantern** (core, `lighting.shade`): at 22:00 the veranda came out pink-mauve and low in
  contrast, because the blue-graded light of sky and moon lay under the warm lamp light. Now, where the
  lamps' light reaches `config.LAMP_ADAPT`, `LAMP_DROWNS` of that cold light is taken away, as an eye set for
  the lamp would not see it. Sampled at 22:00 against `night.png`: deck right of the table (149,64,21) against
  (167,80,30), right post (151,60,13) against (136,54,11), left post (94,36,14) against (112,47,14).
- **`Material.lamplit`** (new in the core): the share of the point lights' light a surface takes. The sand
  has 0.25 (`shore.SAND_LAMPLIT`), the sea 0: in `night.png` the sand just beyond the railing is cold and dark
  beside the lit deck, which no falloff with distance gives (it is 2 m from the lantern). Sand at 22:00:
  (78,69,83) against (82,75,87).
- Daytime frames are bit-identical before and after these two changes.
- Whole scene: 159 ms a frame on average, 259 ms the slowest (lantern lit, casting shadows); frame 1799 to 0
  changes 406 pixels by more than 10/255, the median step 267, the largest 1543.
- **Objects that read another object's constants**, each for a reason: `lantern.py` takes the roof's pitch
  and the rafter it hangs from out of `veranda.py`; `table.py` takes the flame's place, colour and reach from
  `lantern.py` (the drink scatters the lantern's light) and builds one cached `Veranda` for the roof's shapes;
  `boats.py` takes `SEA_LEVEL` from `shore.py`. They are read-only and one-way; moving them to `config.py` is
  the tidy alternative if more objects need them.
- **Second review (`lab-checker`, phases 2 to 5): no must-fix.** Fixed from it: the morning sun switched on
  at 0.018 instead of 0, because its ramp began at -2° while `directional_lights` only counts the sun above
  about -1.15° (829 pixels changed in that frame; the ramp now begins at -1°); the README's `--only testbed`;
  stale lines in these notes, marked "superseded" where they stand. Not done, noted for whoever wants the
  time: `np.cross` on 3-vectors in `Card.__init__` and the palm costs about 20 ms a frame; the palm's masks
  and materials are rebuilt 148 times a frame; `palm._Frond` still takes `coarse` and `sway`, which only the
  removed canopy used; glass ignores the night grade (alpha 0.07 to 0.16, hardly seen).
- Left as they are: the ferry at 22:00 is at 12 % of the width, not at 29 % as in `night.png`; the table top
  is mostly in shade at 15:00; the lantern's fade-out at dawn takes 0.7 s.

### Measured on the references (refined from the brief)

Per cent of the image, on `afternoon.png` unless said otherwise.

| What | Brief | Measured |
|---|---|---|
| table top, back edge | y 73, x 35.5–64.5 | y 73.2, x 35.6–64.4 |
| table top, front edge | y 83, x 30.5–69.5 | y 82.7, x 30.3–69.7 |
| front face of the top / apron under it | apron to 87 | 82.7–86.9 / 86.9–89.7 |
| front legs | 32–35.5, 64.5–68 | 31.9–35.6, 64.3–68.1, out of the frame |
| back legs | 36–39, 61–64 | 36.5–39.2, 61.0–63.7, feet at 95.8 |
| glass: rim / liquid surface / bowl closes | rim 51.5, stem 71–76 | 51.4 / 53.1 / 71.4, axis at x 48.4 |
| bowl half-width by row (% of the width) | 45–51.5 | 2.9 at the rim, 2.33 at 57 (neck), 3.18 at 66.5 (belly), 1.95 at 70 |
| foot | y 76–78 | x 45.6–51.2, y 75.2–78.4 |
| slice | x 43.5–48, y 47.5–55 | round, centre (45.8, 51.3), 4.8 wide |
| straw | to (52.5, 43.5) | rim (50.1, 52.6) → bend (51.2, 45.0) → tip (52.7, 43.8) |
| lantern: chain | | x 89.3, from the ring up and out of the top of the frame, in front of beam and thatch |
| lantern: ring / cap / glass / base | 10–17 / 17–29 / 29–32 | 11.65–15.6 / 15–19.3 (plate x 86.4–92.3) / 19.3–29.3 (x 86.6–92.0) / 29.3–32 (x 86.2–92.4) |
| candle / flame | x 88–90.5, y 22–29 | x 88.1–90.5, y 24.3–29.3 / 22.6–24.3 |
| sails / hull | x 27.3–29.3, y 40–44.3 | x 27.64–29.07, y 40.4–44.1 / x 27.3–29.3, y 44.0–44.4 |
| ferry, `sunset.png` / `night.png` | on the left | x 27.8–32.9 / 27.3–32.5, y 41.9–45.5 |

### Table: the reference fixes its height

The top's two edges are seen at 82.7 % and 73.2 % of the height, which fixes the ratio of their depths (1.32)
but not the scale. The back legs' feet stand on the deck at 95.8 %, which gives the depth of the back
(about 3.3 m), and so: **top 0.47 m above the deck, front edge at z = 2.51, back at 3.33, 1.12 m wide.** A low
table; with it the drink is 0.5 m tall. The reference is drawn that way (the camera's scale was chosen in
phase 1 from a 0.14 m post, and everything on the veranda is large against it). The two widths ask for a depth
ratio of 1.37 instead of 1.32; the half-width is the mean, each edge within 0.3 %.

Six `Box`es: top (0.069 m thick), a front apron, four legs 0.105 m square. The back legs are darker by
`BACK_LEG_SHADE`: they stand in the table's own shade, which the sky light does not know (no ambient
occlusion in the core).

### The table top takes no cast shadow from the core, and why

The roof's shadow covers the whole table at 15:00: at the top's height the shadow's edge is at z = 3.23, and
the deck in view (z > 3.03, at y = 0) is only just clear of it. `afternoon.png` has sun and dapple on the
table. So the top's material has `shadowed=0.0` and `Table._paint_top()` puts back the two shadows that matter,
by subtracting exactly what the core added (albedo × direct light × dapple, through the night grade):

- **the roof's**, tested with the veranda's own roof and beam shapes (`Veranda().static_shapes()`, read
  only) from a point `SHADOW_SHIFT = 0.85` m beyond the table: as if the table stood where the deck in view
  is. The table then goes into the roof's shade about when the deck around it does (the deck from 11:00 to
  about 13:45; the table already at 09:00, the shift being right for the afternoon sun only), instead of
  glowing alone or being dark all afternoon;
- **the drink's**, tested against the liquid's cylinders; `SHADOW_THROUGH = 0.35` of the sun comes through.

The lantern's light is a `PointLight`, whose shadows `shadowed` does not touch: at night the drink's shadow
on the table comes from the core, cast by three cylinders hidden inside the liquid (30 liquid cylinders would
be asked by every shadow ray of every light; the liquid itself has `casts_shadow=False`).

The dapple falls on the table by itself, as promised. It is sparser than the reference's: on the top at
15:00 the luminance percentiles 10/30/50/70/90 are (107,74,64) (142,89,66) (181,108,65) (218,136,77)
(233,166,102) in the reference and (123,84,57) (133,88,58) (139,92,61) (145,96,63) (241,155,90) in the render:
the same shade and the same sunlit colour, but half of the reference's table is in the sun and about 12 % of
the render's (`DAPPLE_SHADE = 0.80` was fitted to the deck).

### The drink

- **Liquid**: a stack of 33 `Cylinder`s one pixel row high, radii from the measured profile; diffuse,
  `translucency=0.5`, albedo by height (deep orange at the bottom, paler and more yellow under the surface,
  noise for ice). Below the surface **the liquid is the bowl's outline**. A glass shell over it was tried
  first: glass goes opaque edge-on (`composite_glass`), and on a bowl 20 pixels wide that turned both edges
  white and the middle pale, (215,137,79) against the reference's (252,140,2).
- **Glass**: only the rim above the liquid (4 cylinders), the stem, a knuckle and the foot.
- **Slice**: a `Card` with a round mask in front of the rim; rind, pith, ten segments. **Straw**: two dark
  cylinders (lean and bent tip).
- `paint()` adds what a body of liquid does and a surface does not: `SCATTER = 0.55` of the sun or moon
  glows inside it whatever side the light comes from and whatever the dapple does (without it the drink went
  dull whenever a leaf's shade crossed it, and its sides, whose normals look away from the sun, were brown);
  by lantern light `LAMP_SCATTER`, with the blue of the night grade taken back as the lantern comes on.
- **What moves**: a glint down the left of the bowl that slides (2 cycles per loop) and breathes (5).

### The lantern

- **Where**: the chain runs out of the top of the frame in front of the beam and the thatch, so the lantern
  is nearer than the beam, under the roof. It hangs from the rafter that crosses the beam at 83 %; that
  rafter's line and the lantern's place on screen (89.3 %) give its depth: **hook (1.57, 2.30, 3.46)**, on
  the rafter's underside, flame 0.74 m below. This depth is also what lets it light the faces that look
  toward the camera.
- **Shapes**: chain (a cylinder with light and dark links), ring (a card with a ring mask), cap (five
  cylinders), base (two), six bars, the candle, the glass cylinder, the flame (an emissive card with a
  teardrop mask). All are built at rest and turned about the hook by one rotation (`_swing`).
- **Swing**: leans downwind by 5° per unit of wind strength above the mean (so its mean place is the
  measured one), plus its own swing of 0.8° at 34 cycles per loop (1.76 s, the period of a 0.75 m pendulum).
  About 2 px either way.
- **Lit** (`s.events["lantern"]`): the flame grows and stretches as it flickers (three sines with 131, 229
  and 367 cycles per loop, ±10 %); `paint()` makes the candle glow and adds a small halo. The thrown light
  breathes by ±1.5 % only.
- **No part of the lantern casts a shadow**: the candle and the base would shut the light in (the candle
  blocks everything below 60° from the flame). So the lantern has no shadow in sunlight either.

### The lantern's light, fitted to `night.png`

Two lights, both from `Lantern.lights()`:

| | Position | Colour (linear) | Radius | Shadows |
|---|---|---|---|---|
| the flame | the flame, swinging with the lantern | (0.94, 0.42, 0.095) | 1.8 | yes |
| the fill | (0.4, 1.7, 2.0): inside the veranda, on the camera's side | 0.55 × the flame's | 3.5 | no |

Fitted by rendering 22:00 with and without the lantern in linear light and comparing the difference with
what `night.png` needs at 14 windows (deck, table, posts, rail, roof, thatch). One light at the flame cannot
do it: `night.png` is warm on every face, also those turned away from the lantern, and nearly as bright on
the left as on the right. With a single light of radius 2.6 the right post was 1.6 times too bright, the left
post 3.6 times too dark, the table's front black and the roof beyond the first rafters black (the rafters,
0.16 m deep, shadow it). The fill stands for the light thrown back by the deck and the roof: the core has
no bounce light. It softens the lantern's shadows to about 60 % depth.

`DUSK = 0.3`: while the sun is up the lantern throws 30 % of its light, rising to all of it by 8° below the
horizon (`light_level`). At 18:30 the full light made the right post (183,78,25) against `sunset.png`'s
(118,50,13). The flame itself follows the event alone. No step: the largest change of the light level between
two frames is 0.3 % at dusk; at dawn the whole ramp (05:30–06:18) is 23 frames of film, 9 % a frame at most:
a fade of 0.7 s, set by the clock's compressed night, not a jump.

### The boats are painted, not cast

On screen the sailboat is 6 × 8 pixels and the ferry 13 × 5 with window rows one pixel high, and both move
a fraction of a pixel per frame. Cast with one ray per pixel they would crawl and the windows would blink.
Each boat is a small picture in its own metres (`_sailboat`, `_ferry`: colour and coverage at a point),
sampled 4 × 4 times per pixel at the boat's exact place and blended by coverage over sea and sky in
`Boats.paint()` (after the shore's). Pixels whose surface is nearer than the boat are left alone, so the
boats pass behind posts, palm, shrubs and lantern; glass is composited later and lies over them. The colours
are lit as the core would light a face toward the camera (`_lit`: sky and ground light, sun or moon through
or on it, night grade). `--debug material` does not show the boats. `Boats.sailboat(s)` and `Boats.ferry(s)`
return the hull's world position (or `None`), and `boats.window_level(s)` the windows' brightness, for
phase 6's reflections.

**Courses**: straight, parallel to the shore, steady in scene time, both sailing south (right to left); the
place on screen is linear in the event's progress.

| | Depth | x (% of the width) | Enters | Leaves |
|---|---|---|---|---|
| sailboat | 600 m (14 m long, 16 m mast) | 95.3 − 107.2 × progress | hidden behind the right post at 12:30, clear of it at about 12:40 | by the left edge; out of the frame at 16:27 |
| ferry | 900 m (41.6 m long, 15 m high) | 95.3 − 98.2 × progress | hidden behind the right post at 17:45 (it is 4.0 % long, the post 4.35 %) | by the left edge at 22:44 |

- Sailboat at 15:00 (progress 0.625): x 28.3 %; rendered 27.2–29.4 %, y 40.0–44.4 % (reference 27.3–29.3,
  40.4–44.4). Waterline at the sea surface: 0.4 % of the height under the horizon at 600 m. It heels 4° ± 2°
  (7 cycles per loop) and bobs 0.25 m (13).
- Ferry at **18:36: x 78.6 %** (right of the sun, between the palm's fronds and its trunk); at **22:00:
  x 11.8 %** (left, between the left post and the first upright; `night.png` has it at 29 %). It is in view from
  17:46, passes behind the palm's trunk and is clear of it by about 18:20 (estimated from the trunk's place,
  86–90 %, not measured frame by frame), so it is in open view through the sunset.
- The two references have the ferry at 30 % both times. A steady course cannot; this one puts it on the left
  at night, where `night.png` has it beside the moon, and on the right at sunset. The other way round
  (left at sunset, 80 % at 22:00) is the same course mirrored: change the sign of `FERRY_TRAVEL` and start
  at -2.9. A course that ends in open view was not considered: the event ends at 22:45.
- The ferry is smaller than the reference's (4.0 % against 5.5 %) so that it can start hidden behind a post.
- Windows: emissive, `WINDOW × window_level`: 0.3 while the sun is above 8°, 1.9 from 6° below the horizon
  (0.93 at 18:36). 16 % of the window light falls on the ferry's own walls. No `PointLight`.
- After 22:00 the clock runs fast (22:00–22:45 is 21 frames), so the ferry's last tenth of the frame goes
  by at 2 px a frame.

### Colours, reference → render (sRGB, medians of the same windows, whole scene)

15:00 against `afternoon.png`:

| Where | Reference | Render |
|---|---|---|
| table top: shade / sunlit (10th / 90th percentile) | (107,74,64) / (233,166,102) | (123,84,57) / (241,155,90) |
| front face of the top | (104,49,17) | (115,53,19) |
| apron | (107,52,19) | (97,43,14) |
| front legs | (108,55,25), (125,62,23) | (110,50,18), (109,49,17) |
| back legs | (64,32,13) | (75,32,9) |
| liquid at 55 % / 59 % / 63 % | (248,177,62) / (250,161,1) / (252,140,2) | (242,171,72) / (240,155,42) / (240,138,20) |
| liquid at 67 % / 69.5 % | (229,91,3) / (232,101,1) | (248,125,0) / (235,104,0) |
| slice: flesh / rind | (246,149,2) / (228,158,75) | (240,151,13) / (235,158,70) |
| lantern: cap / plate / base | (73,46,23) / (83,51,24) / (93,64,40) | (80,52,28) all three |
| candle | (202,149,105), lit | (165,160,156), unlit as asked |
| sails / hull | (249,250,249) / (222,205,215) | (243,242,243) / (215,208,224) |

Albedos were solved as target ÷ light, as in phase 2: `TOP_WOOD` against the sun on a level surface,
`FACE_WOOD` against the sky light on a face toward the camera, the liquid against sky light plus the
scattered and transmitted sun.

22:00 against `night.png`, 18:30 against `sunset.png`:

| Where | `night.png` | Render 22:00 | `sunset.png` | Render 18:30 |
|---|---|---|---|---|
| deck, right of the table | (167,80,30) | (163,80,55) | (174,81,34) | (151,72,36) |
| deck, left of the table | (88,45,32) | (108,60,52) | (139,65,40) | (140,66,35) |
| table top | (193,101,46) | (179,91,69) | (211,103,39) | (192,89,42) |
| front face of the top | (77,27,1) | (75,29,23) | (93,33,4) | (97,33,8) |
| right post / left post | (136,54,11) / (112,47,14) | (161,69,33) / (98,45,32) | (118,50,13) / (107,50,24) | (134,57,21) / (115,51,21) |
| roof underside: right / centre / left | (178,74,8) / (129,50,4) / (117,43,3) | (177,75,27) / (92,39,22) / (81,35,22) | – / (129,56,13) / – | – / (97,39,11) / – |
| rail: right / centre / left | (166,72,13) / (120,50,7) / (99,45,19) | (148,63,32) / (126,54,29) / (100,45,31) | – / (123,50,10) / – | – / (114,49,18) / – |
| beam | (85,29,1) | (152,65,34) | (120,49,10) | (131,56,22) |
| thatch | (120,50,7) | (125,55,37) | (129,57,13) | (139,55,15) |
| liquid: top / middle / bottom | (254,153,29) / (240,86,2) / (217,69,2) | (211,130,56) / (210,103,39) / (204,83,32) | (253,155,27) / (250,103,1) / (232,75,3) | (254,154,44) / (254,122,8) / (253,97,0) |
| candle | (254,235,153) | (250,217,151) | (187,111,68) | (245,207,154) |
| lantern base | (85,38,6) | (78,37,20) | (82,37,11) | (75,36,15) |
| sand at 72 % | (82,75,87) | (127,88,95) | | |

### Numbers (MacBook Air M2, 320x180)

- **Line-up at 15:00**, per cent of the frame, render (reference): table top surface rows 73.3–82.8
  (73.2–82.7), back edge x 35.3–64.7 (35.6–64.4), front edge 30.6–69.4 (30.3–69.7); front face to 86.7
  (86.9), apron to 89.4 (89.7); front legs 31.9–36.3 and 63.8–68.1 (31.9–35.6, 64.3–68.1); back legs
  36.3–39.1 and 60.9–63.8, feet at 97.2 (36.5–39.2, 61.0–63.7, 95.8); glass x 45.3–51.6, y 51.1–77.8
  (45.4–51.5, 51.4–78.4); lantern cap plate 86.3–92.8, base 86.3–93.1 to y 32.2, candle 88.4–90.9 × 23.9–28.9
  (86.4–92.3, 86.2–92.4 to 32.0, 88.1–90.5 × 24.3–29.3): the lantern is 0.5 % right of its rest place at
  that instant, leaning with a gust; sailboat as above.
- **Cost by day**: 15:00 without the three objects 123.9 ms a frame, with them 127.3 ms: **+3.4 ms** (table
  about 0.7, lantern 1.2, boats under 1; 07:00: 122.4 → 127.9). The first frame takes about 90 ms more
  (first-use caches, the shore's among them).
- **Cost at night**: 22:00 with the lantern lit and casting shadows **245–251 ms** a frame (18:30: 240 ms);
  without the three objects 117 ms. The lantern's shadows are the whole difference: with
  `LIGHT_SHADOWS = False` the same frame takes 123 ms. A shadow-casting point light asks every caster for
  every pixel it reaches, and with radius 1.8 it reaches (above the core's 0.003 cut) the sand and the sea too.
- **Loop**: frame 1799 → 0 changes 406 pixels by more than 10/255 in the whole scene (332 before this
  phase), 53 of them on the table, the lantern or under glass, 1 on the veranda.
- **Flicker**, 40 consecutive frames; pixels of the table and the lantern (and under glass) that change by
  more than 10/255 per frame, median / max, and those that are back two frames later, mean / max:
  07:00 21 / 52 and 0.05 / 1; 15:00 59 / 115 and 0.13 / 2 (the dapple crossing the table); 18:30 30 / 116 and
  0.05 / 1; 22:00 26 / 86 and 0.03 / 1 (the lantern's outline as it swings, the flame).
- **The veranda under the lantern's light does not strobe**: its pixels at 22:00 change 57 / 80 a frame and
  come back 1.66 / 8, at 18:30 51 / 94 and 1.61 / 4; without the lantern in the scene the same windows give
  57 / 79 and 1.66 / 8, 58 / 87 and 2.11 / 5 (the fringe). The flame's light moving with the lantern adds
  nothing measurable.
- **Lantern coming on** (17:30–18:18, 169 frames): table and lantern pixels 26 / 126 a frame, back after two
  0.15 / 6; the veranda's numbers equal those without the lantern. **Going off** (05:30–06:18, 25 frames):
  145 / 659 a frame, back after two 0.22 / 1: the fade described above.
- **Boats**: with and without `Boats` the frames are identical at the first and last four frames of each
  event (12:30, 16:30, 17:45, 22:45): neither boat appears or vanishes in open view.

### Looked at, and changed (three rounds of the four allowed)

1. Crops at 15:00 (table; glass, lantern, sailboat) under the reference's, and 22:00 beside `night.png`.
   Changed: the bottom of the liquid was red (more green in the two lower colours); the foot was a white blob
   (glass 0.35 → 0.16 opaque); straw darker; the lantern's glass was a grey box (0.16 → 0.07) and the candle
   grey (paler wax); at night the slice was pink-grey and the liquid red (lantern scatter for both, whiter
   than the light on wood; night grade taken back); the fill 0.7 → 0.55 so that the shadows show more.
2. Crops at 15:00 again and 18:30 beside `sunset.png`. Changed: the ferry was a faint blob (whiter, sunlit
   upper works). Numbers before the look had already brought in `DUSK`.
3. 22:00 beside `night.png` and 07:00. No change.

### Still off

- **The table has less sun than the reference** (see the dapple above): a matter for `DAPPLE_SHADE`, or for
  a dapple that knows the table.
- **Back legs' feet at 97.2 %** against 95.8 %: the legs are inset 0.03 m from the back edge; to stand at
  95.8 % they would have to stand behind it.
- (Superseded: `Material.lamplit`, sand now (78,69,83); see the coordinator's decisions above.)
  **The sand beyond the railing is warm at night**, (127,88,95) against (82,75,87): the lantern is 3.5 m
  from it and inverse-square falloff cannot be bright on the deck 2 m away and dark there.
- (Superseded: the lamp adaptation, `LAMP_DROWNS`; the 22:00 column of the table above predates it too.)
  **Night wood is a little pink**: blue 20–55 where `night.png` has 1–30. It is the moonlit base under the
  lantern's light (the night grade's blue), not the lantern's colour, whose blue is already 0.1.
- **The beam is too bright at night** (152,65,34) against (85,29,1): the lantern hangs 0.7 m in front of it.
- **The table's shadow in lantern light is soft and short** against `night.png`'s long dark rays: the fill
  lightens it, and the light is above the table, not beside it.
- The lantern's glass is flat-looking by day and the unlit candle is grey (it is in the roof's shade).
  The lantern is round; the reference's is six-sided. No shadow of the lantern in sunlight.
- The liquid glows the same in the roof's shade at noon as in the sun (the scatter term knows no shadow).
- The sails are a white blob with a notch at 6 px; the ferry's decks cannot be told apart at 5 px.
- The straw's bend is a corner.

### Pitfalls

- A `Material(kind="glass")` shape narrower than about 30 pixels is mostly edge: `composite_glass` raises
  alpha toward 1 edge-on, so a small glass reads as a white outline with a pale middle. Keep glass for the
  parts with nothing coloured behind them.
- A flat glass card would flash white all over when the half-vector passes its normal (sunrise behind the
  camera): use round shapes for glass.
- A light inside a housing: every part of the housing between the light and the scene has to have
  `casts_shadow=False`, or the housing is a lampshade.
- `s.events.get("lantern") or 0.0`: with `--only` or a custom state an event can be missing.
- zsh does not split `$var` into words: `for cfg in "A=1 B=2"; do cmd $cfg` passes one argument.
- `tools.shot` prints the first frame's time, which includes one-off caches (about 90 ms here). Time the
  second frame onward.

### Core features missed

- **Bounce light, or ambient occlusion**: the fill light and `BACK_LEG_SHADE` are both stand-ins.
- **A reach for `PointLight`** (a distance beyond which it is not evaluated, or a smooth cut-off): it would
  keep the lantern's light off the sand and the sea, and cut the cost of its shadows, which is now 125 ms.
- **Which casters a material takes shadows from**, or a shadow strength per caster: the table top wants the
  drink's shadow and not the roof's; `shadowed` is all or nothing, hence the arithmetic in `_paint_top`.
- **The casters in `paint()`** (`Frame` has no shape list): `Table` builds a second `Veranda` to get the
  roof's shapes.
- **Supersampling**, as before: the boats do their own.

## Phase 6 (2026-12-13): reflections and the dot matrix

Reflections are in `beach/objects/shore.py` (`paint()`, `_sources`, `_column`, `_mirror`, the constants under
"Reflections"); the dot matrix is `post.dot_matrix`; `tools.shot --dots`, `tools.frames --dots` and the
viewer's "Dots" box show it. Nothing else changed. Images: `out/shots/phase6_1836_vs-sunset.png`,
`phase6_2200_vs-night.png`, `phase6_1500_vs-afternoon.png`, `phase6_1500_dots.png`, `phase6_2200_dots.png`,
`phase6_1836_dots.png`.


### Decisions taken by the coordinator after it

- **The moon stands 2.8° right of centre at 22:00** (`config.MOON_KEYS`, was 0°): at the centre its path on
  the sea ran behind the drink; `night.png` has the path at about 55 % of the width.
- Accepted as built, with what the worker lists under "still off". Not reviewed by `lab-checker` (the user
  asked to stop spending tokens); checked by the coordinator only as far as: `frame(1.0) == frame(0.0)`,
  frame 1799 to 0 changes 393 pixels by more than 10/255 against 422 for the step after it, and one look at
  15:00, 18:36 and 22:00 beside the three references.
- The viewer's "Dots" toggle has not been used in a browser by anyone yet.
- `tools.frames --dots` for a whole loop writes about 1.5 GB; a range whose two ends round to the same
  frame renders the whole loop (the worker ran into it).

### Measured on the references

Per row of the image (a band 1.1 % high), the pixels that are "dash" (gold: R > 215, G > 135, B < 150; silver:
luminance > 110 and bluer than red; the ferry's: R − B > 25), right of the drink only (it hides everything
left of 52.5 %): where they are (5th to 95th percentile of x), how dense, how long, what colour, and the
median colour of the sea well away from the path ("beside"). The render is measured the same way, over ten
instants of one wave period with the clock stopped (`dataclasses.replace(state, t=...)`: at 18:36 five
seconds of loop are more than an hour of scene time).

- **Gold** (`sunset.png`, sun's disc centred on 57.0 %): 56.0–58.0 % at the horizon, as wide as the disc and
  solid (density 0.99); the right edge is at 60.0 % at 2.7 % of the height under the horizon, 62.9 at 5 %, 64.4 at 7 %,
  65.6–68.8 near the shore; density about 0.5 from there on, except in two dark bands (52 % and 56–57 %:
  troughs, density 0–0.2). Dashes 2 to 4 pixels of 320 long and under a row high. Colour (253,167,55) at
  the horizon to (244,172,95) by the shore; between the dashes the water is orange, about (190,118,85). The
  wet sand (64–66 %) mirrors it at nearly full strength, (245,161,97), and the foam in it is gold.
- **Silver** (`night.png`, moon's disc at 52.2 %, 24.5 % from the top = about 8.5° up): broad already at the
  horizon, 52.8–57.6 % (the rest is behind the drink), nearly solid there (0.98), 0.5–0.6 half way down, to
  59.7 % at 58 %, a few stray dashes much further out near the shore. Colour (165,177,200) throughout.
- **Ferry** (`night.png`, hull 27.5–31.3 %): a streak as wide as the windows, from the hull down to about
  54.4 % (10 % of the height), density 0.57 under the hull, 0.25 at 48 %, under 0.1 below 50 %;
  (179,140,82) under the hull, (139,84,52) a little lower, (120,80,70) at the end.
- **The sea beside the paths** at 18:36 was already close in the median (phase 4 measured 18:30): the top
  rows too blue, (102,94,141) against (102,88,126); the middle too dark and cold, (88,101,141) against
  (105,108,135). What it lacked is the dark teal bands, (70,102,111). At 22:00 it was too red and not blue
  enough everywhere: (10,43,65) against (3,41,83).

### How the reflections are built

- **A path is a column in screen terms.** A light at azimuth a is mirrored along the column of the screen
  under it (the camera is level), so everything is in per cent of the image: `_Field.col`, `_Field.under`
  (rows below the horizon). Half-width = the larger of `PATH_HALF` at `PATH_BELOW` (1 % at the horizon, 5.2 at
  5 % of the height under it, 10 at 16 %) and `PATH_RISE` = 0.8 + 0.62 × the light's elevation in degrees. That one
  rule gives the sun's narrow start (elevation 0–2°) and the moon's broad one (8.8° → 6.3 %).
  `PATH_EDGE`: full inside 0.3 of the half-width, nothing beyond 1.25.
- **The dashes are the swell streaks.** Phase 4's two sets of crests (12 and 18 spacings per loop, in
  `v = sqrt(rows below the horizon)`) showed only inside a fixed patchwork. In a path every crest of both
  sets is lit, the patchwork's included, so the pale streaks and the dashes are the same lines and move
  together. `_mirror` takes each set's crest profile (the Gaussian `paint()` computes anyway) and lights the
  pixels where it is above a threshold: 0.05 in the middle of the column (a band about 3 rows thick round each
  crest), 0.9 at its edge (crest tops only). A fixed `grain` (value noise, one row high, 1.5 to 3 pixels
  long) breaks the bands into dashes, more so toward the edge. Near the horizon the crests are under two
  rows apart, the Gaussians overlap and `fine` switches the grain off: the path is solid there, as measured.
- **Sheen**: between the dashes the water goes toward the light's colour (`SHEEN`, `GOLD_SHEEN`,
  `SILVER_SHEEN`), strongest in the middle (× middle²). Sun and moon *replace* the water's colour (a lerp): gold
  added on top of blue water came out pink, (252,165,128). The ferry's light only adds.
- **Elevation**: a pixel's mirror ray points `dip` degrees up (0 at the horizon, 6.3° at the waterline). A light
  more than `PATH_ABOVE` = 8° above that fades out over 8° more. So at 17:20 (sun 21° up) there is only white
  glitter by the shore, at 18:00 a pale path that does not reach the horizon, and from about 18:20 the whole
  column. The sun's own level goes to 0 between 0.5° and −2.5° (with the disc) and above 20–38° (by day the
  phase 4 sparkle is all there is). The moon's level is `moon_color / MOON_FULL`.
- **Colours**: sun = `SUN_LOW` (1.10, 0.43, 0.11) to `SUN_HIGH` with elevation, × `HORIZON_RED` in the first
  5 % under the horizon; moon = `SILVER`; ferry = `boats.WINDOW × FERRY_TINT × window_level × FERRY_GLOW`,
  reddening with `FERRY_DEEP`, fading as exp(−rows / `FERRY_REACH`); sailboat = 30 % of white under the
  light, three rows deep, no dashes.
- **Wet sand and foam**: the wet band takes `WET_PATH` (0.8) of sun's and moon's column, broken a little by
  the first set's grain (fixed); foam inside a path is tinted by `FOAM_PATH`. Foam is painted after the sea, so
  the dashes stop at it without anything more.
- **Troughs**: each crest gets a dark band `TROUGH_AT` = 0.28 spacings on its camera side (the face of the
  swell that mirrors the high, dark sky), in broader patches than the pale crests (`hollow`), × `TROUGH`
  (0.45, 0.80, 0.70). Only with the sun under 10–30°: day frames are untouched.
- **Evening and night tints**: `EVENING` (by rows under the horizon, fitted as reference ÷ render on the
  "beside" medians, linear) while the sun is between 12° and −8° after noon; `NIGHT_SEA` (0.25, 0.88, 1.55)
  × `s.stars` on the whole sea colour.
- The sky was mirrored already. Clouds are not mirrored: `sky_gradient` has none and the rough-sea mirror
  looks 30° up, where a cloud would be a blur.
- `shore.py` imports `boats` inside `_sources`, not at the top: `boats.py` imports `shore` (`SEA_LEVEL`).
  With `--only shore` there are no boats and so no boat reflections.

### Acceptance 1: the paths, reference → render

Sun: reference disc at 57.0 %, render 57.1 % (18:36, elevation 2.0°). Moon: reference 52.2 %, render 50.0 %.
Ferry at 22:00: reference 27.5–31.3 %, render 10.5–13.3 % (phase 5's course).

Gold, 18:36. Extent is x of the dashes right of 52.5 %.

| y % | extent ref → render | density | dash colour ref → render | beside ref → render |
|---|---|---|---|---|
| 44.6 | 56.0–58.0 → 55.5–58.9 | 0.99 → 0.97 | (253,167,55) → (251,162,69) | (102,88,126) → (100,88,128) |
| 45.6 | 55.8–58.6 → 55.5–58.6 | 0.81 → 0.94 | (252,172,65) → (249,162,76) | (96,90,129) → (97,91,129) |
| 46.7 | 55.2–60.0 → 55.2–58.9 | 0.59 → 0.88 | (250,170,73) → (243,161,88) | (94,94,132) → (95,94,131) |
| 48.9 | 53.8–62.9 → 53.6–60.5 | 0.53 → 0.61 | (248,174,86) → (239,165,97) | (100,104,137) → (99,104,135) |
| 51.1 | 53.3–64.4 → 53.6–60.8 | 0.59 → 0.43 | (247,175,89) → (244,171,95) | (101,110,134) → (102,110,136) |
| 53.3 | 53.3–63.9 → 53.9–62.3 | 0.51 → 0.40 | (246,168,86) → (242,169,95) | (106,114,135) → (100,112,136) |
| 55.6 | 54.3–58.4 → 53.3–63.6 | 0.20 → 0.28 | (244,176,79) → (243,170,95) | (70,102,111) → (92,112,133) |
| 57.8 | 55.0–60.1 → 53.6–63.3 | 0.20 → 0.26 | (239,153,88) → (242,169,96) | (90,111,130) → (97,112,130) |
| 58.9 | 53.4–65.6 → 53.5–62.3 | 0.52 → 0.31 | (243,173,91) → (239,166,98) | (118,122,133) → (109,116,128) |
| 60.0 | 53.8–68.8 → 53.0–62.7 | 0.46 → 0.27 | (244,172,95) → (236,164,102) | (131,121,127) → (122,117,129) |
| 62.2 foam | 53.4–76.2 → 53.3–64.1 | 0.48 → 0.57 | (245,173,113) → (236,163,105) | (212,157,156) → (146,124,133) |
| 64.4 wet | 54.1–72.6 → 53.0–64.8 | 0.47 → 0.78 | (245,161,97) → (234,161,108) | (179,122,123) → (164,126,134) |

Silver, 22:00. The render's path is centred on 50.0 %, so right of the drink only its right edge shows.

| y % | extent ref → render | density | dash colour ref → render | beside ref → render |
|---|---|---|---|---|
| 44.6 | 52.8–57.6 → 52.9–55.8 | 0.98 → 0.89 | (162,175,199) → (159,170,193) | (3,31,70) → (1,27,66) |
| 46.7 | 52.8–57.8 → 52.7–55.5 | 0.83 → 0.67 | (165,177,200) → (147,159,183) | (2,33,73) → (2,33,73) |
| 48.9 | 52.8–58.8 → 52.7–55.5 | 0.65 → 0.37 | (173,184,205) → (147,159,184) | (1,36,76) → (2,38,78) |
| 51.1 | 53.0–61.1 → 52.7–55.8 | 0.48 → 0.27 | (166,178,199) → (137,150,175) | (2,40,80) → (3,41,83) |
| 53.3 | 52.8–59.1 → 52.7–55.0 | 0.59 → 0.23 | (171,181,201) → (142,155,180) | (4,47,89) → (3,44,86) |
| 55.6 | 55.6–57.5 → 52.7–55.8 | 0.04 → 0.36 | (133,146,169) → (156,169,193) | (1,37,66) → (4,46,89) |
| 57.8 | 53.1–59.7 → 52.8–57.2 | 0.48 → 0.21 | (163,174,194) → (163,175,200) | (10,54,95) → (6,51,94) |
| 60.0 | 53.6–73.0 → 52.7–57.0 | 0.25 → 0.41 | (159,170,193) → (134,149,177) | (18,54,92) → (17,54,95) |
| 64.4 wet | 53.0–60.2 → 53.0–61.7 | 0.69 → 0.92 | (158,163,184) → (134,146,171) | (40,56,96) → (68,83,113) |

Ferry's streak, 22:00 (reference hull at 29.4 %, render at 11.9 %).

| y % | extent ref → render | density | colour ref → render |
|---|---|---|---|
| 44.6 | 27.5–31.3 → 10.5–13.3 | 0.57 → 0.50 | (179,140,82) → (166,132,87) |
| 46.7 | 28.0–31.0 → 10.5–13.0 | 0.52 → 0.59 | (139,84,52) → (147,112,82) |
| 48.9 | 28.2–31.0 → 10.8–12.7 | 0.14 → 0.29 | (120,78,65) → (139,99,81) |
| 51.1 | 28.5–31.0 → 11.0–12.7 | 0.10 → 0.14 | (121,86,77) → (136,96,83) |
| 54.4 | 28.3–30.9 → 11.1–12.5 | 0.07 → 0.08 | (124,93,84) → (130,94,88) |

### Acceptance 2: 15:00

Every frame with the sun above 38° and no boat out is bit-identical to phase 5 (10:00: 0 pixels differ). At
15:00, 94 pixels differ: the smudge under the sailboat (columns 87–93, rows 79–92, at most 72/255 in the
first row under the hull). The phase 4 colour table at x = 68 % is unchanged in every row; at x = 30 %, beside
the boat, four rows moved by 1 to 3: 44.5 % (61,143,221) → (62,143,221), 45 % (59,146,222) → (62,149,223),
47 % (63,160,227) → (65,160,227), 49 % (48,165,228) → (49,166,228); the reference there is (43,142,219),
(39,144,219), (41,155,224), (58,170,234).

### Acceptance 3: loop and flicker

Sky + shore + boats, all 1800 frames, counting pixels that change by more than 10/255 between two frames, and
pixels that change by more than 10 and are back within 4 two frames later.

| Pixels | Step median / 99th / max | 1799 → 0 | Back after two: mean per frame, max, frames with any |
|---|---|---|---|
| open sea outside the wash (6,720), phase 5 | 2 / 23 / 26 | 0 | 0.007, 1, 12 |
| the same, phase 6 | 21 / 200 / 236 | 0 | 0.026, 2, 40 |
| all sea (11,200), phase 5 → 6 | 13 / 108 / 158 → 48 / 282 / 372 | 0 | 0.007, 1 → 0.043, 4 |
| shore above row 150 (22,720), phase 5 → 6 | 31 / 158 / 208 → 69 / 300 / 372 | 0 | 0.012, 2 → 0.048, 4 |

`frame(1.0) == frame(0.0)`: equal, every pixel. The step is larger because the paths are made of crests that
move: a dash fades in and out over about 10 frames as its crest passes (the threshold's ramp is 0.45 of the
crest's height; with 0.3 it took 7 frames and the back-after-two mean was 0.032). The largest steps are in the
compressed night (frames 1674–1755, 23:00–06:00 in 2.7 s), when the moon's path slides half a pixel a frame.

### Acceptance 4: timings (MacBook Air M2)

`Shore.paint`, best of three passes, phase 5 → phase 6: 07:00 4.14 → 4.58 ms; 15:00 4.25 → 4.71; 17:00 4.31 →
5.53; 18:00 4.49 → 5.99; 18:36 4.54 → 5.98; 19:00 4.65 → 6.11; 22:00 4.52 → 5.89; 02:00 4.50 → 5.64. **Added:
1.0 ms on average, 1.5 ms at most** (the limit was 15). The first frame builds two more noise fields per
streak set in `_Field`.

`post.dot_matrix` at 6x: **12 ms** a frame (the plain enlargement, `post.enlarge`, is 7 ms). A PNG of it takes
about 100 ms to write.

### The dot matrix

- `post.dot_mask(scale)`: a disc of radius `DOT_RADIUS` = 0.45 of the cell (2.7 pixels at 6x) with a linear
  edge `DOT_EDGE` = 0.9 pixel wide. At 6x the 6 × 6 mask has four values (0, 0.26, 0.67, 1) and a mean of
  0.651. Ground `DOT_GROUND` = (9, 10, 13) sRGB.
- Chosen by looking at three candidates side by side at full size: radius 0.42 (clear separate dots, but a
  dark grid over the picture and 30 % of the light gone by day), 0.45 (dots just touching: still dots, grid
  fine), 0.48 with a softer edge and lighter ground (the dots merge; it reads as squares with dark corners).
- **Brightness**: composited in linear light. The gaps take away 1 − 0.651 of the light, so each dot is
  multiplied by `dot_gain(6)` = 1 / 0.651 = **1.537**. A dot cannot be brighter than white, so above
  `DOT_KNEE` = 0.75 the gain rolls off with tanh, applied to the pixel's largest channel and scaled onto all
  three (hue and saturation stay). A pixel up to linear 0.49 (sRGB 184) keeps its mean brightness exactly.
  A first version rolled off from zero, `g / (1 + (g − 1) m)`: it lost 11 % even at night.
- Measured as mean linear luminance (and mean sRGB value) of the dots image over the plain 6x enlargement:

  | Hour | Linear luminance | sRGB value | Mean colour, plain → dots |
  |---|---|---|---|
  | 07:00 | 0.884 | 0.886 | (141,128,146) → (135,120,136) |
  | 12:00 | 0.779 | 0.840 | (147,153,171) → (134,136,149) |
  | 15:00 | 0.785 | 0.842 | (148,152,171) → (136,136,149) |
  | 18:36 | 0.876 | 0.891 | (161,104,97) → (151,98,94) |
  | 20:00 | 1.004 | 0.948 | (100,61,71) → (100,61,71) |
  | 22:00 | 0.999 | 0.947 | (100,60,69) → (99,60,70) |

  Night and dusk are exact; by day the sky, the clouds and the sand are near white already and a fifth of the
  light is lost, most of it in blue (the sky's largest channel). Only bigger dots would give it back.
- Vectorised: the four mask values give four small images (linear blend, back to sRGB through a 4096-entry
  table), written into the big one as `out[:, dy, :, dx]` of a `(h, 6, w, 6, 3)` array. Below 3x there is no
  room for a dot and `dot_matrix` returns the plain enlargement.
- `tools.shot --dots` writes 1920x1080 (`--scale` ignored; not with `--debug`). `tools.shot` used to call
  `dot_matrix` for its plain enlargement, the phase 1 hook; it calls `post.enlarge` now.
- `tools.frames --dots` writes `dNNNN.png` into `out/frames_dots/` and leaves `out/frames/` alone. **A whole
  loop is about 1.5 GB** (0.84 MB a frame, measured over 553 frames; 0.84 to 1.1 MB for single frames) and
  takes 7 to 10 minutes; the tool prints the count and the estimate before it starts.

### Viewer

A "Dots" box, off by default. With it on, `layout()` gives the canvas `cell` × the frame's size in its own
pixels, where cell = scale × the device pixel ratio when that ratio is a whole number (and the canvas stays
under 4096 wide), else the scale. Per frame (`draw()`), as in KNOWLEDGE: the frame onto a 320x180 canvas, one
`drawImage` upscale without smoothing, one `destination-in` blit of a mask canvas of discs built once per
size (`buildMask`: one radial-gradient tile, tiled with a pattern). The ground is the canvas's CSS background
showing through the gaps.

- The lift is done on the small canvas: the frame drawn over itself with `screen` at alpha `DOT_LIFT` = 0.55,
  that is c + 0.55 c (1 − c) on encoded values. It is not `dot_matrix`'s curve (Canvas 2D has no per-pixel
  maths, and `ctx.filter` is missing in Safari). 0.55 was chosen by doing the browser's arithmetic in NumPy:
  mean linear luminance over plain is 0.85 / 0.76 / 0.87 / 1.02 at 07:00 / 15:00 / 18:36 / 22:00, against
  `dot_matrix`'s 0.88 / 0.79 / 0.88 / 1.00.
- Disabled (greyed, with a tooltip) when the scale is not whole or under 3: at 2x the four pixels of a cell
  are all at the same distance from its centre, so there is no dot to draw. The brief said to disable it at
  fractional and 1x scale; 2x is disabled too for that reason. "fit" gives a whole scale whenever it is 1 or more.
- **Not run in a browser.** `node --check viewer/viewer.js` passes and the page, script and stylesheet were
  fetched from the server on port 30002; the toggle itself and playback at 30 fps with it on were not
  exercised. First thing to check: 6x on a Retina display is a 3840x2160 canvas.

### Looked at, and changed (four rounds)

1. First look (18:36 and 22:00 over their references): the paths were slabs of muddy colour with hard edges
   and long regular bars. Changed: sun and moon replace the water's colour instead of adding to it; narrower
   columns; sheen from 0.85 to 0.45; the grain made per pixel row instead of per crest, with its own
   threshold (it was multiplied into the crest and cut nothing); the night tint; the evening tints fitted per
   row; fewer, deeper troughs.
2. Second look (the same, and 15:00 at the sailboat): shape and colours right, dashes still long, the lower
   half of the gold path thin. Changed: finer grain (cells 1.5–3 pixels), lower thresholds in the middle,
   ferry's reach 6 → 8.
3. Third look (the sea at eight hours from 17:20 to 04:00, and three dot candidates): at 18:00 the sheen was
   a pinkish box; changed to × middle². Dots: radius 0.45 chosen. After it, from the numbers: wider
   lower path, `PATH_RISE` 0.52 → 0.62, more saturated gold, brighter silver and ferry, the wet sand's
   mirror broken by the grain, more gold on the foam.
4. Fourth look (the three comparisons and the dots images): no change.

### Still off

- **The moon's path is half behind the drink.** The render's moon is at 50.0 % at 22:00 and the drink covers
  43–52 %; `night.png` has the moon at 52.2 % and its path centred near 55 %. `config.MOON_KEYS` is not this
  phase's to change: an azimuth of about +2.5° at 22:00 instead of 0 would put the path at 54 %.
- The gold path is narrower than the reference's outermost dashes in the lower half (right edge 60.5–62.7 %
  against 62.9–68.8 %), and its density there is 0.3–0.4 against 0.5. The crests are 4 to 9 rows apart there;
  the reference's ripples are finer than a row.
- Dashes are 4 to 10 pixels long where the reference's are 2 to 4 (of 320), and near the horizon the gold is
  solid for three rows where the reference breaks up after one.
- The troughs are short patches; the reference's are two bands right across the sea, and its sea has a fine
  horizontal grain everywhere that 180 rows cannot hold. The row medians match, the texture does not.
- No path after the disc has set (the sky's glow outlasts it to −6°), and no reflection of clouds.
- The wet sand's mirror is a soft patch, not dashes; the foam in the path is only tinted.
- The ferry is small (13 pixels), so its streak is three or four dashes.
- Dots by day are a fifth darker than the plain enlargement (see the table).

### Pitfalls

- **`tools.frames --from 22:00 --to 22:01` renders the whole loop**: both ends round to frame 1646, and a
  range that is not after its start wraps. With `--dots` that is 1.5 GB (it happened; stopped at 553 frames
  and deleted). The tool now prints the count and the size first, for `--dots`.
- Rendering "a few frames later" at dusk moves the clock by many scene minutes. To average over a wave period
  at one hour, keep the state and replace only `t`.
- `np.maximum(colour − water, 0)` (only ever brighten) keeps the water's blue in a gold dash.
- A mask multiplied into a soft-thresholded signal does not cut it where the threshold is low: threshold the
  crest and the grain separately.
- Dot mask in sRGB space (the browser) and in linear light (`dot_matrix`) differ: the same mask passes 0.57 of
  the light in the browser and 0.65 in `dot_matrix` before any lift.

### Needed from files this phase could not edit

- `config.MOON_KEYS`: the moon's azimuth at 22:00 (above).
- Nothing else: `Boats.ferry`, `Boats.sailboat`, `boats.window_level`, `boats.WINDOW`, `State` and
  `Camera.project` were enough. `clock._SUN_LOW`, `_SUN_HIGH` and the moon's 0.288 are copied as constants in
  `shore.py` rather than imported, since they are private there.

## Open questions

- None blocking phase 6. What each phase left open is in its own "Still off".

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
