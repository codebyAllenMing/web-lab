# Notes

Working notes for experiment 0001, for whoever resumes it or turns the scene into something else.
The first half describes the current (second) version; the notes of the first version follow under
"Previous scene (desk)".

## Structure map

```text
frontend/src/
  App.tsx                  React shell: canvas, status line, controls, HUD, the three clocks (pinned / audio / silent)
  engine.ts                one frame = sim -> relight -> project -> splat -> bloom -> tone -> grain -> dots, timed per stage
  renderer/
    math.ts                PRNG, smoothstep, vector helpers, hash2 for procedural textures
    raster.ts              camera, projection, hide(), opaque + emissive splatting, tone mapping (typed arrays only)
    post.ts                bloom (createBloom) and film grain (applyGrain)
    dotmatrix.ts           low-res ImageData -> round dots on the visible canvas
  score/
    score.ts               SCORE_TEXT + parseScore(): tokens -> notes with beat, span, seconds; noteToFrequency
    timetable.ts           buildTimetable(): runner, its inversion to bulbOn/bulbOff, the cue times
    show.ts                sampleShow(timetable, t, state): bulb brightness, star, fire, ember, pop age, note, phase
  audio/
    voice.ts, tickWorker.ts  copied unchanged from the removed experiment `audio-clock-sync` (voice.ts = music box, kept as an alternative)
    piano.ts               the voice in use: synthesized piano, playPianoNote(ctx, dest, f, when, velocity)
    clock.ts               copied from `audio-clock-sync`, trimmed
    scheduler.ts           copied from `audio-clock-sync`, adapted to events timed in seconds; INSTRUMENT, OCTAVE_SHIFT,
                           and how notes are played (velocity, lateness, rolled chords)
    player.ts              AudioContext + scheduler + reverb; time() = currentTime - outputLatency - startTime
  scene/
    layout.ts              positions and sizes of everything, the camera, treeRadiusAt()
    builder.ts             PointBuilder: primitives, object()/part() tagging, transform(), light response per point
    lighting.ts            channels, createRespond() (build time), intensities() and relight() (per frame)
    string.ts              the light string as a path: STRING_BULBS, STRING_POLYLINE, stringPoint(p)
    room.ts                OBJECTS and createSystems() lists, buildScene(), updateScene(), placeCamera()
    objects/               one file per object, each exports build<Name>(b: PointBuilder)
      shell.ts             walls, floor, ceiling, beams (four objects)
      fireplace.ts         breast, firebox, slab, mantel, logs
      garland.ts           greenery on the mantel edge that the first bulbs are wound into
      window.ts            window, curtains, outside (sky, snowy ground, house)
      tree.ts              trunk, foliage, baubles, star   presents.ts   wrapped boxes
      lights.ts            the wire of the string      wreath.ts     ring, bow
      rug.ts  armchair.ts (frame, blanket)  sideTable.ts (top, leg, mug)  bookshelf.ts
      cat.ts               buildCat() and animateCat() (the only animated opaque object)
    particles/             one file per system, each exports create<Name>(): ParticleSystem
      types.ts             EmissivePoints, ParticleSystem { name, count, write(out, at, show) }, put(), makeSeeds()
      fire.ts  embers.ts  sparks.ts  starburst.ts  snow.ts  steam.ts  bulbs.ts  glows.ts
```

How to change the scene:

- **Add an object**: new file in `objects/` that wraps its surfaces in `b.object("name", () => { ... })`
  (and `b.part("x", ...)` for sub-ranges), add it to `OBJECTS` in `room.ts`. It gets lit by every channel and
  gets a toggle button without further work.
- **Add a particle system**: new file in `particles/` returning `{ name, count, write }`, add it to
  `createSystems()`. `write` must set all `count` slots every frame from `show` alone.
- **Move things**: `layout.ts`. The fire light, the moonbeam and the fire's shadow casters read the same
  constants, so lighting follows.
- **Change the tune or the timing**: `SCORE_TEXT`. Bulb times, cues and the audio all follow.
- **Animate opaque points**: copy `animateCat()`: read `rest`, write `pos`, only inside a tagged range; call
  it from `updateScene()`.

## Mechanism 1: per-object files and point tags

- `PointBuilder.object(name, fn)` records `[count before, count after)` as `ranges[name]`;
  `part(name, fn)` inside it records `ranges["object.part"]`. Ranges are contiguous because objects are
  built one after another into the same growing arrays. The renderer still only sees flat typed arrays.
- `Scene.ranges` (opaque) and `Scene.particleRanges` (emissive, one per system) are exposed. Names in the
  two maps must not collide: the engine looks a hidden name up in both.
- The toggle is `hide(scratch, start, end)` after projection: it writes viewZ = 0, the marker the splat
  loops already skip. No arrays are rebuilt. Hidden points are still relit and projected (the timings do not
  drop when something is hidden, except in `splat`).
- `transform(origin, yaw, fn)` lets an object be written in its own frame (armchair, cat, presents).
  `reject` / `tint` / `paint` callbacks get **local** coordinates, which is what makes the cat's stripes
  stay on the cat when it is moved. Not nestable.
- Counts come from `density` (points per square world unit at 1x), reset to `DEFAULT_DENSITY` (900) at the
  start of every object, not from hand-written counts per surface.

## Mechanism 2: dynamic lighting by channels

- 11 channels (`lighting.ts`): `moon`, `fire`, `star`, `bulbs0`..`bulbs7`. A channel is a light whose
  position and colour are fixed and whose intensity changes.
- Build time: `createRespond()` returns, for a point and its normal, the rgb irradiance from each channel at
  intensity 1. The builder multiplies by the albedo and stores it: `opaque.resp[channel]`, one
  `Float32Array` (stride 3) per channel. Self-emission is just an extra term on a channel
  (`emission: { channel, color }`): the star's geometry on `star`, the glowing bark of the logs on `fire`,
  everything outside the window on `moon`.
- Per frame: `intensities(show, out)` gives 11 numbers, `relight()` does
  `lit = sum(intensity[c] * resp[c])` channel by channel and skips channels at 0. `splatOpaque` reads `lit`.
- What the channels contain:
  - `moon`: ambient + a soft glow from the window + a hard-edged **moonbeam**: a point is in the beam if the
    ray from it towards `TO_MOON` leaves through a window pane (the mullion cross casts its shadow). That
    is the bright window-shaped patch on the floor in the dark phase.
  - `fire`: point light at `FIRE_LIGHT` (in front of the firebox, so the breast does not block it), wrapped
    diffuse term, inverse-square falloff, an unshadowed fill term, and a **coarse shadow**: the armchair
    (two boxes in chair-local space, `CHAIR_BLOCKERS`) and the cat's body (ellipsoid). Shadowed points keep
    10 % of the direct light.
  - `star`: small point light at the tree top.
  - `bulbsN`: the 88 bulbs in 8 groups of 11 consecutive bulbs. Each bulb is its own coloured point light
    at build time; a group's response is the sum of its 11. The group intensity is the **mean brightness of
    its bulbs**, so while the runner is half way through a group, all 11 bulbs light their surroundings at
    half strength. Wrong in detail (the far end of the group glows early), not noticeable at this resolution.
- Cost: 83,838 points x 11 channels x 3 floats = 2.8 M multiply-adds = 2.8 ms with all channels on; 0.4 ms
  at the darkest point of the loop. Memory: 33 floats per point for the responses, 11 MB at 1x.
- Build cost: 88 ms for the whole scene at 1x (each point evaluates 91 lights).

## Mechanism 3: the score and the timetable

- `SCORE_TEXT` is the only musical input. Tokens: `verse:` / `chorus:` / `coda:`, `D5:1` (note:beats),
  `D6+F#6:2` (struck together), `-:1` (rest), `G6:1@fire` (note carrying a cue), `|` ignored. The `+` and
  `@cue` forms are additions to the plain `note:beats` token. `parseScore` throws on a cue name outside
  `CUE_NAMES`, on a rest at the start of a section and on a rest with a cue.
- The tune is "We Wish You a Merry Christmas" (traditional, public domain; the user's choice on 2026-12-12,
  after an original D major tune and then "Silent Night"): C major, 3/4 with upbeats, 75 beats (verse 24,
  chorus 24, coda 27 = the verse again plus a 3-beat rest that holds the last note), 82 onsets. Written
  from memory, not checked against a score.
- Beat -> seconds: `time(b) = s * (b + 0.045 * max(0, b - 66)^2)`: plain tempo, then a quadratic ritardando
  over the last 9 beats ("and a happy New Year" and the held note). `s` is fitted so `time(75) = 40 s`
  (0.509 s per beat, about 118 bpm). Cue times read back from the running page: star 12.72 s (the downbeat
  after the chorus upbeat), fire 15.77 s, pop 20.34 s, dim 24.41 s.
- Runner pace is a blend (`LIGHTER_PULSE`, `DIMMER_PULSE` in `timetable.ts`): 0 = steady glide over the whole
  note, 1 = the dash described next. Lighting up uses 0 (the user wanted the bulbs to come on evenly, not in
  bursts per note); going out still uses 1.
- Runner (`makeRunner`): on a note with span `d` beats in a section of `B` beats it advances `88 * d / B`
  bulbs with a smoothstep ease and arrives after 60 % of the note's duration. `invertRunner` samples it every
  1/480 s and records, with linear interpolation, when it first reaches `i + 0.5`: that is `bulbOn[i]` for
  the verse runner and `bulbOff[i]` for the coda runner. With the current score and the 40 s loop (read
  back from the running page) the bulbs come on from 0.07 s to 12.14 s and go out from 24.49 s to 38.13 s;
  `lastActivity()` is 38.63 s, inside the loop. The 3-beat rest at the end of the score keeps the last
  bulbs and the star from still fading at the seam.
- Cues: `@star` on the first downbeat of the chorus, `@fire`, `@pop`, `@dim` on the first coda note (times above). A
  missing cue falls back to a fraction of the chorus.
- `sampleShow()` turns the timetable and `t` into the frame's state: per-bulb brightness (50 ms rise, a
  flash that decays in 0.16 s, 0.35 s fade at its off time), the runner position and glow, the star
  (snaps on in 0.06 s and overshoots to about 2.5x its steady level, settling with a 0.14 s time constant, which also sets off
  the `starburst` particles through `starAge`; fades for 0.5 s after the last bulb goes out), the fire envelope
  (`FIRE_LOW` 0.45 plus the rest times `smoothstep(fire, fire + 2.5)` times
  `1 - smoothstep(dim, dim + 70 % of the rest)`: burning low from t = 0, full after the cue) with flicker and a
  burst at the pop, the embers (slower to die, never below 55 %), and the pop age that drives the sparks and
  the ear.
- Loop seam: every periodic term is `sin(TAU * phase * integer)` or `fract(phase * integer + seed)`;
  everything driven by the timetable is 0 (or at its floor) well before the end (`lastActivity()` is 38.63 s
  of 40 s). `room.ts` warns on the
  console if `lastActivity()` (last bulb or star fade, or the `@pop` cue plus `POP_TAIL` = 1.4 s of sparks
  and ear flick) exceeds the loop length after a score change. The runner's glow fades in over
  0.12 s; without that the spark popped into view at t = 0.

## Mechanism 4: bloom and grain

- Bloom (`post.ts`), on the linear float buffer before tone mapping: subtract a threshold (0.55) and
  average 2x2 into a half-resolution buffer, two box-blur passes per axis (running sums, radius =
  width / 80), bilinear upscale added back at 0.7.
- Grain, on the bytes after tone mapping: four 64x64 tiles of triangular noise built once; the tile index is
  `floor(t * 12) % 4`, so grain is also a function of t and 12 Hz regardless of the frame rate. Same value
  on r, g and b; at most 5 levels.

## Mechanism 5: audio

- Copied from the experiment `audio-clock-sync` (since removed from the repo; see `KNOWLEDGE.md`), not imported. `voice.ts` and `tickWorker.ts` unchanged; `clock.ts` trimmed;
  `scheduler.ts` changed: events are `ScoreNote`s with `time` in seconds, scheduled at
  `startTime + loop * loopSeconds + note.time` (computed from the loop number, never accumulated), chords play one
  voice per frequency, always on the Worker timer, 25 ms tick and 400 ms lookahead.
- `App.showTime()`: pinned value, else `player.time()` when the context is `running`, else
  `performance.now()`. If the context is created but stays suspended, the silent clock keeps going.
- Starting the music restarts the show at t = -(0.25 s lead-in + output latency). That wraps to about
  39.7 s, a dark frame, so pressing Start is a **hard cut** from whatever was on screen (invisible only if
  the room was already dark; nothing cross-fades). During the lead-in the picture is that wrapped frame and
  the status line shows no note and the phase `ready` (`leadInRef` in `App.tsx`) instead of the last chord
  and `fade`.
- While the context is running, `showTime()` re-anchors the silent clock every frame
  (`startRef = now - audioTime`), so when the context is not running (the frames between Start and
  `running`, a device change, an interruption, after Stop) the picture continues from the audio time.
  Stop therefore continues the show silently from where it was.
- `AudioPlayer.dispose()` is idempotent and the scheduler ignores ticks after `stop()`; the unmount cleanup
  (which also runs on Fast Refresh) clears the player ref and the button state.
- The user has since played it and accepted the result by ear (tune, piano, tempo). Still not measured:
  the audio-to-picture offset, the dropped-note counter under load, Fast Refresh while playing.

## Decisions and reasons

- **Occlusion** (unchanged from the first version): opaque surface points go through a per-pixel depth buffer (nearest wins); emissive points (flames, snow, steam, bulbs, glows) are additive and depth-tested against that buffer without writing to it, so nothing needs sorting.
- **Fireplace on the back wall, left side, not on the left wall** (deviation from the brief). On a side wall
  seen from a camera that faces the back wall the firebox is foreshortened to under half its width and the
  flames, the cat in front of them and the mantel lights overlap in a few columns. Moving it is one block in
  `layout.ts` plus the face directions in `fireplace.ts`.
- **`renderer/naive.ts` and the `opaque storage` A/B were removed**: the object-per-point variant baked
  `base + lampOn * lamp` and would have needed its own relight path. The `dots` and `tone map` A/Bs are
  still there because they cost nothing to keep.
- **`points` goes to 4x, not 64x**: the scene build evaluates 91 lights per point and the relight is linear
  in points; the first version's sweep to 1.7 M points is not the subject any more.
- **Scene is built per point scale, not per resolution** (`useMemo` in `App.tsx`); changing the resolution
  only makes a new engine.
- **Point budget**: the first build had 114,893 opaque points and a 4.4 ms relight. Trimmed to 83,838
  (side walls cut to the visible 0.5 m, the far side of the tree not sampled, lower densities on large flat
  surfaces, outside backdrop shrunk to what the window shows). No mechanism was dropped for performance.
- **Nearly coincident surfaces are avoided instead of offset**: the floor has holes under the rug and the
  hearth slab, the armchair leaves out the faces the blanket covers. (Pitfall from the first version: two
  point sets a few centimetres apart z-fight.)
- **Bulbs and flames are emissive particles, not opaque geometry**: they need per-item brightness, which a
  shared channel cannot give. The wire is opaque.
- **Fixed camera**, placed once in `createEngine`. Projection still runs every frame because the cat moves.
- **Relight recomputes everything every frame.** Updating `lit` by `(new - old) * resp[c]` only for changed
  channels would be cheaper when most channels are steady, but it keeps state between frames and drifts;
  not done.

## Changes after the first rework (2026-12-12, from the user's feedback)

Made after the measurements below were taken, so the point counts and timings there describe the scene
before these changes. One reading after them: 95,746 points, 7.7 ms per frame, 58 fps at 256x144 (pinned at
t = 17 s, a single HUD reading, not a run; taken before the second-review changes at the end of this list).

- **Star**: snaps on and overshoots instead of fading in (`STAR_RISE`, `STAR_FLASH`, `STAR_FLASH_DECAY` in
  `score/show.ts`).
- **Firework** (`particles/starburst.ts`): 56 sparks in a disc facing the camera, two rings, short trails,
  driven by `show.starAge`. A full sphere was tried first: sparks thrown up leave the frame (the star is a
  few pixels under its top edge) and sparks in front of the wall the star lights are invisible, so only
  the part in front of the dark tree reads. The top of the ring is still cut off by the frame.
- **Bulbs come on evenly**: `LIGHTER_PULSE = 0` in `score/timetable.ts` (see Mechanism 3). The price is
  that single bulbs no longer line up with single notes; only the whole verse does.
- **Tune**: "Silent Night", then "We Wish You a Merry Christmas" (see Mechanism 3). Heard and accepted by the user.
- **Instrument**: `audio/piano.ts` (`playPianoNote`) replaces the music box as the voice the scheduler
  uses; `voice.ts` is kept and `INSTRUMENT` in `audio/scheduler.ts` switches between them. There is no
  sample or instrument library here, so "another instrument" means another synthesis function: stretched
  harmonic partials, two-stage decay, upper partials dying faster, doubled detuned low partials, a short
  noise burst for the hammer. `OCTAVE_SHIFT` (0) plays everything an octave
  lower when set to -1, which may suit the piano better than the music-box register the score is in.
- **Softer playing** (after the user heard the piano and found it not elegant): the voice was revoiced
  (weaker upper harmonics, 14 ms attack, almost no hammer noise, longer ring, a `velocity` argument that
  makes a note quieter and darker), and the scheduler now plays rather than just triggers: velocity by note
  length plus a swell over the tune, each note up to 18 ms late (fixed per note), chords rolled upwards by
  30 ms, and `player.ts` adds a synthetic convolution reverb. None of it moves the timetable. The user
  accepted this version by ear. The tempo was then about 157 bpm, fixed by 75 beats in a 30 s loop.
- **Loop lengthened from 30 s to 40 s** (`LOOP_SECONDS` in `score/score.ts`) because the user found the
  tune rushed: about 118 bpm now. Every event time comes from the score, so the whole show stretches with
  it. Periodic motion was written as "integer cycles per loop", which would have slowed flames, snow,
  twinkles and the cat's breathing by a third; all of those now go through `perLoop(n)` (n = cycles per
  30 s, rounded to a whole number for the current loop) and keep their real speed. Seam checked by
  sampling the show state at t = 0 and t = 39.999: identical. Any text elsewhere in these notes that says
  "30 s loop" predates this.
- **Tree** (`objects/tree.ts`): six skirts instead of four smooth cones, each with a scalloped, drooping
  lower edge (`TREE.branches`, `bulge`, `droop` in `layout.ts`) and a strong light-to-dark gradient from the branch tips to
  where the skirt tucks under the one above; 46 baubles (`tree.baubles`) on the side facing the camera.
  The lack of detail was the model, not the point count: at 256x144 the tree is about 70 px wide and
  already had several points per pixel. `PointBuilder.parametric()` was added for the skirts.
- **After the second review** (same night): the tree's shape now lives in `layout.ts` (`skirtAt`,
  `skirtBranch`, `treeSurfaceRadius`, `TREE.branches / bulge / droop`) so that the bulbs (`string.ts`) and
  the baubles sit on the foliage as it really is. That alone did not help: bulbs 3.5 cm off the surface
  were still hidden, because the footprints of the surrounding branch-tip points are nearer the camera
  and cover the bulb's pixels (emissive points are depth-tested without bias). Standing the bulbs 9 cm off
  (`BULB_OFFSET`) did: front-side tree bulbs with less than 25 % of their core visible went from 16 of 31
  to 5 of 31 in an offline projection at 1x, 256x144 (script by the checker, not kept in the repo). Bauble
  density 7000 -> 2000 (7,618 -> 2,168 points; most never won a pixel). Total now 90,296 points at 1x.
  `lastActivity()` also covers the firework (`STAR_TAIL`), and `room.ts` warns if the loop length does not
  repeat the film grain a whole number of times. None of this was looked at in the browser.

### Fire rework (2026-12-12, from the user's feedback)

- **Flames as tongues with a random wave** (`particles/fire.ts`). Before: 700 particles rising
  independently, each with its own small sine sway, which read as a fuzzy cloud. Now 7 tongues; the
  particles of one tongue share a centre line, wide at the base and drawn to a point at the tip. The line's
  sideways offset (up to 17 cm at the tip, raised from 11 at the user's request) is 1D value noise (16 lattice values per tongue, smoothstep interpolation) travelling
  from base to tip and growing as `age^1.5`, plus a faster ripple; a third curve stretches the tongue's
  height. 18 % of the particles stay low over the logs as a base. The user asked for a random curve
  instead of a sine.
- Loop seam with noise: the curve is periodic (16 cells) and the distance it travels per loop is rounded to
  a whole number of periods (`travel()`), so t = 0 and t = loop sample the same values.
- **The fire burns from the start** (`show.ts`, `FIRE_LOW` 0.45, `EMBER_FLOOR` 0.55): the user wanted flames
  from the first frame. The `@fire` cue now raises the fire from low to full instead of lighting it, and the
  dim cue lowers it back. The opening is therefore no longer lit by the moon alone.
- **Bulbs made more visible** (`particles/bulbs.ts`): the user found them hard to notice, more so now that
  the fire lights the room from the start. Core 1.5 -> 2.6 and radius 3 -> 4.2 cm, halo 0.085 -> 0.17 and
  radius 13 -> 17 cm. The light the bulbs cast on the room (`BULB_POWER`) was left alone.
- **Tried and removed: dark sprigs behind the wall bulbs.** Emissive points are additive and the tone map is
  `1 - e^-x`, so a bulb over a fire-lit wall only makes a bright pixel paler, and raising the core
  brightness bleaches every palette colour towards white (core therefore back down, 2.6 -> 1.9). One dark
  opaque point behind each mantel and swag bulb was meant to give the colour something to stand against;
  before the bulbs light it showed as a thick black band along the mantel and black squares on the wall,
  which the user called eerie. Removed. Anything put behind the bulbs has to look right unlit too.
- **Mantel bulbs 20 -> 9** (`string.ts`, `MANTEL_BULBS`; the tree spiral gets the other 11). The user still
  found the first stretch hard to see but liked the tree. The difference between the two: on the mantel
  20 bulbs shared 1.75 m, 9 cm apart, which is 3 pixels at 256x144, so cores and halos ran together into one
  pale strip; on the tree the spacing was about 24 cm. Now about 19 cm on both.
- **Fire light fades up the chimney breast** (`lighting.ts`, `breastFalloff()`). After two wrong guesses
  the user asked for references first. Pixel-art Christmas hearths (an image search, about a dozen looked
  at) agree on three things: mantel lights sit in a green garland, never bare on brick; the brick is dark
  red-brown and only glows around the firebox opening; 8 to 12 saturated bulbs with clear gaps. Our point
  light stands in front of the breast and lit its whole face evenly (k about 1.3 at mantel height). Now the
  direct term falls to 10 % over the 0.5 m above the opening, for points within the mantel's width and
  behind its front edge; the fill is unchanged. A real garland is the agreed second step if this is not
  enough.
- **Garland on the mantel** (`objects/garland.ts`, second step, asked for by the user after seeing the
  first): 30 tube segments of uneven radius (about 8.5 cm) along the same scallops as the bulbs, berries by
  `paint`, a tapering tail at each end; same recipe and albedo as the wreath. The mantel bulbs stand 9 cm in
  front of its surface (`string.ts`), for the same reason as `BULB_OFFSET` on the tree, and no wire is drawn
  along the mantel (`MANTEL_SAMPLES`).
  First version, which the user called ugly: 6 cm radius, lighter green, outside the `breastFalloff()`
  region. Rendered, it was a thin pale mint strip (the fire lit it from below at full strength) cut into
  dashes by the dark wire, with yellow-green tails. Fixed by making it thicker, using the wreath's green,
  widening the falloff region to 0.3 in front of the mantel so wreath and garland get the same light, and
  dropping the wire there.
- **Wreath, three attempts** (`objects/wreath.ts`).
  1. Old style reworked (torus plus tufts, greens shaded by noise, berry clusters): still not liked; the
     noise read as dirt.
  2. The user picked a reference picture (green ring, yellow dots, gold bells under holly at the top, a large
     red bow at the bottom, dark outline, flat colours). Done as one quad painted from signed-distance shapes
     with an outline, then with three hard tones per material and a painted shadow. Rejected: flat, and then
     "it does not belong here" next to the lit point-cloud objects.
  3. Kept: the arrangement of that picture, built from real volumes lit by the room: torus with fine
     low-contrast needles and sprigs for the outline, six gold baubles, two bells (body and rim) under two
     holly leaves and two berries, a bow of two loops (cones flaring from the knot to a rounded, lifted end:
     the bow-tie outline; plain ellipsoids merged into one red slab), a deeper knot and two darker tails.
     Albedo times 1.9 (`BRIGHT`) because the breast is dim at that height. Parts: `wreath.ring`, `.baubles`,
     `.top`, `.bow`. Only the manner and arrangement of the reference were used; its small figures were left out.
  Lesson: take the layout from a 2D reference, keep the rendering manner of the scene.
- **Imports use the `@/` alias** (the user's preference over `./` and `../`): `@/x` is `src/x`. Declared
  twice, because two tools resolve imports: `paths` in `tsconfig.app.json` for the type checker and editor,
  `resolve.alias` in `vite.config.ts` for the bundler. All 144 relative module imports were rewritten. Two
  things stay relative on purpose: `import "./index.css"` in `main.tsx` and the worker's
  `new URL("./tickWorker.ts", import.meta.url)`, which must be relative to the importing file.
- **Looking at frames without a browser**: the automation tab could not load the local HTTPS page, and
  several changes above were made blind and were wrong. The renderer is plain TypeScript with no DOM up to
  the tone map, so a script outside the repo bundles `buildScene` / `updateScene` / `relight` / `project` /
  `splat*` / bloom / `toneMapExact` with `vite build --ssr` and writes PNGs for given times. The garland fix
  and the unlit frame were checked this way (256x144, 1x, no grain, no dot mask). Worth doing first next time.

## Measurements (2026-12-12)

MacBook Air M2, Chrome 158.0.8127.107, devicePixelRatio 2, AC power, Vite dev server, 60 Hz. 1x = 85,633
points (83,838 opaque + 1,795 emissive). Browser driven by automation.

Free-running loop, default settings, HUD (exponential averages) sampled every 0.5 s for 43 s, min-max:

| fps | total | sim | relight | project | splat | bloom | tone | grain | dots |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 59.9-60.2 | 6.52-7.83 | 0.05-0.11 | 0.39-2.84 | 0.36-0.52 | 2.81-3.96 | 0.90-1.19 | 0.18-0.25 | 0.10-0.17 | 0.00-0.03 |

Relight against channels lit (same run, 11 of the samples): about 1.0 ms with 3-4 channels, 1.7-1.8 ms with
6-7, 2.3-2.8 ms with 8-11. The HUD value is an exponential average, so it lags the channel count; the 0.39 ms
minimum was not among the samples whose channel count was recorded.

Bench button (120 frames over the loop, back to back), two runs: total 5.85 / 5.86 ms, slowest frame 6.90 ms;
sim 0.07, relight 1.62, project 0.33-0.35, splat 2.67, bloom 0.86-0.88, tone 0.17-0.18, grain 0.10-0.11,
dots 0.01-0.02. A calibration loop (sqrt summed 2e7 times) read 17.5-17.9 ms next to it.

Other settings, single HUD readings after 3 s, all at 60.0 fps:

| setting | total | relight | splat | bloom | tone | grain |
| --- | --- | --- | --- | --- | --- | --- |
| 256x144, bloom and grain off | 7.09 | 2.83 | 3.50 | 0 | 0.22 | 0 |
| 192x108 | 7.31 | 3.06 | 2.89 | 0.62 | 0.12 | 0.08 |
| 128x72 | 5.93 | 2.99 | 2.05 | 0.27 | 0.06 | 0.03 |

(Those three were read at different show times, so `relight` and `total` are not comparable across rows.)

Points 2x and 4x, and `glow radius`, were not measured in this version.

## Pitfalls (this version)

- **Slow state, again.** Two seconds after a page load the HUD read 37.56 ms per frame at 26 fps (relight
  12.5, splat 14.0, bloom 5.5: every stage about 5x) on the same scene that benched at 5.8 ms and, a minute
  later, ran live at 7.7 ms and 60 fps. A calibration loop run from the console, from a timer and from inside
  a `requestAnimationFrame` callback read 17.5-20 ms in all three once the fast state was back, so it is not
  specific to rAF callbacks. Cause still not identified (see the first version's notes). The automation
  window reported `screenY = 956` on a 956-point-high screen, i.e. it may have been off-screen; whether that
  matters was not tested. Practical rule unchanged: do not trust a single live reading.
- A light placed inside the thing it lights needs thought: the fire light sits 0.17 in front of the breast.
  At the flames' position the breast's front face would be lit from behind (dark) and the firebox would
  shade the room.
- A sooty firebox with albedo 0.07 was as bright as the bricks around it (it is 0.6 from the light); 0.02
  reads as a dark opening with flames in it.
- The cat lies between the camera and the fire in the first layout and was a dark lump; it now lies to the
  right of the firebox so the fire lights it from the side. At about 40 px wide it is still a striped mound
  with a pale head; the ears are 5-6 px.
- **A main-thread stall longer than the scheduler's lookahead drops notes.** The Worker only supplies the
  timer; `tick()` runs on the main thread. The bench button blocks for about 0.8 s and a scene rebuild at 4x
  for about 0.33 s (both figures from the checker's review, not measured here). So: `points` and `bench` are
  disabled while the music plays, and the lookahead is 400 ms instead of the 100 ms used in `audio-clock-sync` (start times are exact
  either way). Still exposed: changing the resolution (new engine, new canvas buffers), anything else that
  blocks for more than 400 ms, and a background tab if the Worker timer is throttled. Dropped notes are
  counted in the HUD.
- `oxlint` (react/refs) rejects reading `ref.current` during render: the initial `?t=` value is a module
  constant instead.
- `BULBS` must be a multiple of `BULB_SEGMENTS` and larger than the 32 bulbs of the mantel and swag; both
  are checked at module load and throw.
- `SCALES` above 1x multiply the response memory (33 floats per point) and the build time.

## Unverified

- **Audio**: the user played it and accepted the sound by ear. Not measured or deliberately exercised: the
  audio-to-picture offset, the dropped-note counter, the `ready` status during the lead-in, the re-anchored
  fallback clock, the locked controls and the cleanup on Fast Refresh.
- `currentTime - outputLatency` advances in render-quantum steps (about 2.7-2.9 ms); the `audio-clock-sync` experiment found
  `getOutputTimestamp()` extrapolated with `performance.now()` smoother. `clock.ts` still computes it
  (`viaTimestamp`); `player.time()` uses `viaLatency` as specified. Whether the steps are visible in the
  snow or the runner was not checked.
- The ear flick and the breathing were checked numerically (ear tip moves up to 0.094 world units, about
  5 px, for 1 s after the pop; body top 0.302 -> 0.322 once per breath; with the 40 s loop a breath is 40 / 11 = 3.64 s), not by watching them.
- The loop seam was checked numerically (t = 0 against the last instant of the loop, for 30 s and again
  for 40 s) and by two still frames, not by watching it play through.
- `arcs` dot mode, `exact` tone map, `glow radius`, points other than 1x: not exercised in this version.
- Production build, Safari, Firefox.

## Open questions

- Should a bulb group's light follow the runner inside the group (e.g. split the response in two halves, or
  16 groups) or is the mean good enough once seen in motion with the music?
- Bulbs on the far side of the tree are hidden by the foliage (depth test), so the runner disappears for
  half of every turn. A zigzag on the front would keep it visible; the spiral was asked for.
- The steam and the moonlit patch are visible in the dark phase; whether the dark phase should be darker
  (the tone curve keeps unlit dots at level 7, plus grain) is a matter of taste.
- Fire shadows are binary (10 % or 100 %); the edge of the armchair's shadow on the floor is hard.

---

# Previous scene (desk), 2026-12-11

Notes of the first version, unchanged apart from heading levels. `scene/desk.ts`, `renderer/naive.ts` and the
baked two-colour lighting they describe are no longer in the tree (see git history, commit 115b661).

### Conclusion of the first version (moved from the README)

Conditions: MacBook Air M2, Chrome 158, devicePixelRatio 2, AC power, Vite dev server (not a
production build), 60 Hz display. Default settings. Full tables, method and the A/B runs are in
`NOTES.md`. "Bench" is the back-to-back run; "live" is the requestAnimationFrame loop.

**How far it goes.**

| internal resolution | points per frame | taps per point | frame time (bench) | frame time (live) | fps (live) |
| --- | --- | --- | --- | --- | --- |
| 256x144 | 318,941 | 5.9 | 14.5 ms | 14.2 ms | 60.0 |
| 256x144 | 425,798 | 5.7 | 19.0 ms | 19.0 ms | 51.8 |
| 256x144 | 636,971 | 5.3 | 27.5 ms | 27.2 ms | 36.8 |
| 256x144 | 848,123 | 5.3 | 36.3 ms | 36.0 ms | 27.6 |
| 128x72 | 425,798 | 2.2 | 13.2 ms | 12.9 ms | 60.0 |
| 128x72 | 636,971 | 2.2 | 19.5 ms | 19.6 ms | 50.0 |
| 128x72 | 848,123 | 2.2 | 25.8 ms | 26.0 ms | 38.7 |
| 128x72 | 1,273,371 | 2.1 | 38.5 ms | 38.3 ms | 26.2 |

- **60 fps**: held up to 318,941 points at 256x144 and up to 425,798 at 128x72. The next settings
  measured (425,798 and 636,971) did not hold it. The edge in between was not measured; from the cost
  per point it should be near 370,000 and 540,000 points.
- **30 fps**: held at 636,971 points at 256x144 and at 848,123 at 128x72; missed at 848,123 and
  1,273,371. Estimated edge near 780,000 and 1,100,000 points.
- Cost per point is flat only at high counts: 42-46 ns from 212,734 points up at 256x144, 30-32 ns
  from 212,734 up at 128x72. With fewer points the footprints are larger (59 ns per point at 53,436
  points and 102 ns at 13,491, at 256x144).
- Resolution only changes splatting: the same world-space footprint covers more pixels, so splatting
  costs 31 ns per point at 256x144 against 19 ns at 128x72 at high counts (1,697,079 points; 33 ns
  and 20 ns at 425,798), while particle animation (7.3 ns) and
  projection (3.9 ns) stay the same.

**Where the time goes** (425,798 points, bench): at 256x144, splatting 74 % (14.1 of 19.0 ms),
computing the particles as pure functions of time 16 % (3.1 ms, mostly trig calls), projection 9 %
(1.7 ms), tone mapping plus `putImageData` plus the dot-matrix draw 1 % (0.19 ms). At 128x72 the split
is 63 % / 24 % / 13 % / 0.5 %. The output stage only depends on the number of internal pixels.

**Techniques with a clear measured difference** (256x144, 212,734 points, bench):

- Typed arrays (struct of arrays, no allocation per frame) vs. one object per point with a per-frame
  `map()` for the opaque points: the project phase went from 0.84 ms to 3.52 ms, 4.2x. (That phase
  also projects the emissive points, which stayed on typed arrays, so the opaque part alone slowed
  down by more than that.)
- Footprint size dominates splatting: doubling the glow radius took splatting from 7.6 ms to 19.0 ms,
  halving it to 4.5 ms. The two steps fit to about 4 ns per pixel tap (3.8 and 4.1) plus 10-12 ns per
  point regardless of size.
- Dot matrix as one nearest-neighbour upscale plus one mask blit vs. 36,864 `arc` + `fill` calls:
  0.01 ms vs. 10.9 ms on the main thread.
- Tone-map lookup table vs. `exp` + `pow` per channel: 0.17 ms vs. 2.34 ms.

**Caveat: an unexplained slow state.** The same code sometimes ran several times slower with every
phase scaled alike.

- At light load it happened every time: the live loop reported 1.2x to 2.8x the bench time in this
  session (for example 3.83 ms against 1.37 ms at 13,491 points) and up to 6x in an earlier session.
  From 318,941 points up at 256x144, and from 425,798 up at 128x72, live and bench agreed within 2 %.
- It also happened once under heavy load in the earlier session: 511,596 points ran at 102 ms per
  frame (9.6 fps) for a whole live period and the bench after it, then at 17.3 ms on three later tries.
  It did not recur in the 17 live readings and 26 bench runs of this session.
- Cause not identified. Core selection or frequency scaling for a lightly loaded thread fits the
  light-load cases but not the heavy one; Chrome lowering the priority of a window that was not
  frontmost (the browser was driven by automation while other work was going on) was not ruled out.
- Evidence for the numbers above: every bench row ran next to a pure-JS calibration loop. From
  212,734 points up it showed the fast state (17.4-18.2 ms). At the lighter settings it read
  19.3-22.8 ms, so those bench rows (the 59 ns and 102 ns per-point figures, and the bench side of the
  1.2x-2.8x ratios) may themselves be up to about 30 % high. First-20 and last-20 frames agreed within
  1.5 % except in the object-storage run (12.64 against 13.26 ms). The live rows are single 5.5 s
  readings. Agreement of first and last frames alone is not proof: slow benches were slow from start
  to end.
- Practical rule: do not extrapolate the frame time shown at a light setting. Use the bench, repeat it,
  and compare against a known-good run; for "does it hold 60 fps", read the fps at that setting more
  than once.

Occlusion decision: opaque surface points go through a per-pixel depth buffer (nearest wins); emissive
points (steam, rain, glows) are additive and depth-tested against that buffer without writing to it, so
nothing needs sorting.

### Layout

```text
frontend/
  vite.config.ts            port 30001 (strictPort), HTTPS with infra/certs, no /api proxy
  src/
    App.tsx                 React shell: <canvas>, controls, HUD, bench button. Nothing else uses React.
    engine.ts               one frame = animate -> project -> splat -> tone map -> dots, timed per phase
    renderer/math.ts        PRNG (mulberry32), smoothstep, tiny vector helpers
    renderer/raster.ts      camera, projection, opaque + emissive splatting, tone mapping (typed arrays only)
    renderer/naive.ts       object-per-point variant of the opaque pass, only for the A/B measurement
    renderer/dotmatrix.ts   low-res ImageData -> round dots on the visible canvas ("mask" and "arcs")
    scene/builder.ts        surface samplers (quad, disc, tube, torus arc) -> opaque points, lighting baked
    scene/desk.ts           the "desk at night" scene, the time-pure particle functions, the camera path
```

### Setup decisions

- Scaffolded with `pnpm create vite frontend --template react-ts --no-interactive` (create-vite 9.4.0:
  Vite 8, React 19, TypeScript 7, oxlint instead of ESLint). `--no-interactive` is needed when no TTY.
- The scaffold's `tsconfig.app.json` sets `erasableSyntaxOnly`: no enums, no constructor parameter
  properties. String unions and plain fields are used instead.
- **No `/api` proxy**: this experiment has no backend. Only two of the "three frontend settings" apply
  (port 30001, HTTPS with the shared certificate).
- `vite.config.ts` reads the certificate only when `command === "serve"`, so `pnpm build` does not need
  `infra/certs/` to exist. The path is resolved from `import.meta.url` (three levels up from `frontend/`).
- **pnpm 11 `allowBuilds`**: not needed. `rm -rf node_modules && pnpm install` completes without
  `ERR_PNPM_IGNORED_BUILDS`, and no `pnpm-workspace.yaml` was created (none of the dependencies of this
  scaffold version has a build script).
- Scaffold demo assets, `App.css` and the scaffold `README.md` were deleted. Scaffold files that were kept
  untouched (`tsconfig*.json`, `.oxlintrc.json`, `index.html`, `public/favicon.svg`) still use the
  scaffold's 2-space style; files written here follow the repo `.editorconfig` (tabs).
- `StrictMode` was removed from `main.tsx`: its double-invoked effects would build the scene and start
  the render loop twice in dev.
- The scene is built once per engine: `createEngine` takes the initial scale, and `setScale` is a no-op
  when the scale is unchanged (an earlier version built the 1x scene three times at startup).

### Renderer decisions

#### Occlusion: two kinds of points

- **Opaque points** (desk, wall, window frame, lamp, mug, notebook): per-pixel depth buffer
  (`Float32Array`, view-space z), nearest point wins and **replaces** the pixel colour.
  Why not purely additive: with additive surfaces the desk shows through the mug, and brightness depends
  on how many samples land in a pixel (far surfaces get brighter because they are denser on screen).
- **Emissive points** (steam, rain, droplets, dust in the light cone, glows): additive with a soft
  footprint, **depth-tested per tap against the opaque depth buffer, never writing depth**. So the wall
  hides the rain except through the window opening and the mullions cut the street-light glow, but
  emissive points never hide each other and need no sorting (addition is order independent).
- Consequence: opaque must be splatted before emissive. Nothing is sorted anywhere.
- Not handled: emissive points are not attenuated by anything semi-transparent, and there is no
  anti-aliasing on opaque edges (one colour per internal pixel).

#### Footprints

- Opaque: square of `ceil(1.5 * spacing_px)` pixels (1 to 16), where `spacing` is the world-space
  sample spacing the sampler computed from `sqrt(area / n)`. Low point counts and high resolutions get
  bigger squares and still close the surface; high counts fall to 1 pixel. The colour
  (`base + lampOn * lamp`) is computed lazily, only for a point that wins at least one pixel.
- Emissive: round, weight `(1 - d^2 / r^2)^2`, evaluated at pixel centres with the sub-pixel position of
  the point, so slow particles fade between pixels instead of jumping. Minimum radius 1.2 px.
- **Energy conservation for small emissive points**: a point whose projected radius is below 1.2 px is
  drawn at 1.2 px and dimmed by `(radius / 1.2)^2`. Without it the image got darker as the internal
  resolution went up (a clamped point covers a smaller part of the screen), and each resolution would
  have needed its own intensity tuning. With it, the world-space radius is the brightness knob for
  rain, dust and droplets.

#### Sampling surfaces

- First version: R2 low-discrepancy sequence in the surface's (u, v). Better than uniform random
  (uniform random leaves `e^-k` of the pixels empty at k points per pixel), but an R2 lattice is only
  even on a square domain. On a long thin domain (lamp shade unrolled 3:1, window bars 15:1) it left
  visible holes.
- Now: a grid whose cell counts follow the aspect ratio of the surface, each sample jittered inside its
  cell by the R2 fractions (`setGrid` / `sample` in `builder.ts`). The real count is `gridU * gridV`,
  so it can be slightly above the requested one. Discs still use plain R2 with a sqrt radius.
- Cones (`tube` with two radii): grid and spacing are sized for the widest ring, so the narrow end is
  slightly oversampled instead of the wide end having holes.

#### Lighting is baked

Each opaque point stores two colours: `base` (ambient + cool window light) and `lamp` (warm spot light
with inverse-square falloff, one analytic shadow caster = the mug cylinder, plus self-emission for the
inside of the shade and its brass rim). At run time the colour is `base + lampOn(t) * lamp`, which is
what makes the "lamp turns on" intro free. The diffuse term is wrapped
(`(n.l + 0.4) / 1.4`): with a hard terminator two thirds of the mug facing the camera were flat grey.

#### Time

- `animate(scene, t)` rewrites all emissive points from immutable per-particle seeds
  (`mulberry32(20261211)` into one `Float32Array`). No particle state survives a frame.
- `age = fract(phase * cycles + seed)` with `phase = (t % LOOP) / LOOP` and an **integer** `cycles` per
  particle. Every other time term is `sin(TAU * (phase * integer + ...))`. That is the whole loop-seam
  argument: at `t = LOOP` every term is back where it started. LOOP = 12 s.
  - steam: cycles 2, 3 or 4; the strand waves use `phase * 2` and `phase * 1`
  - rain: cycles 10 to 19; droplets 1 to 3; dust 1 to 3; far lights `2 + j`; lamp flicker 9
  - camera sway: 1 and 2
- The intro envelopes (`smoothstep` on absolute `t`: lamp 0.3-1.8 s, steam 2-4.5 s, rain 3.5-6.5 s) are
  deliberately **not** looped; they play once. "replay intro" resets the time origin.
- Additive brightness grows with particle count, so emissive intensity is multiplied by `1 / scale`.
  Without that the 64x setting is a white screen.

#### Dot matrix and resolution

Internal resolution is selectable: 128x72, 192x108, 256x144 (default). The cell is a whole number of
device pixels, `round(896 * dpr / cols)`, so the canvas is 896 x 504 CSS px at 128 and 256 columns and
864 x 486 at 192 (devicePixelRatio 2). Changing the resolution creates a new engine (scene rebuilt,
clock kept).

- `mask`: `putImageData` on a canvas of the internal size -> one `drawImage` upscale with
  `imageSmoothingEnabled = false` and composite `copy` -> one `drawImage` of a pre-rendered disc mask with
  composite `destination-in`. Three calls per frame.
- `arcs`: one `fillStyle` string + `beginPath` + `arc` + `fill` per cell.

### Visual pass (second session)

Feedback on the first version at 128x72: blurry, mug hard to recognise, steam nearly invisible, soft
outlines. Changes, all still a pure function of `t`:

- Default resolution 256x144 (128x72 and 192x108 stay selectable). This did most of the work.
- Mug: radius 0.11 -> 0.16, height 0.20 -> 0.27, moved towards the camera, pale enamel instead of dark
  red (the warm lamp turned a saturated glaze into mud), a bright rim torus, a bigger handle on the lamp
  side, darker tea.
- Lamp: moved forward so it lights the camera-facing side of the mug; thicker brass arm with an elbow
  joint, brighter enamel shade, glowing brass ring around the opening, softer and wider light pool
  (spot `smoothstep(0.1, 0.85)`, larger falloff constant).
- Steam: 4,000 particles per 1x in three sine-ribbon strands that travel upwards, taller rise, lit warm
  by the lamp and cool by the window.
- Rain: 700 drops per 1x, each 8 samples along its velocity with a fading tail (5,600 points), so a
  drop is a streak. Street light: bright core + halo + wide haze, placed in the upper-left pane.
- Window frame dark against the lit rain; camera a little wider (fov 44) with less sway.

### Measurements

MacBook Air M2, macOS, Chrome 158, devicePixelRatio 2, AC power, **Vite dev server** (not a
production build), 2026-12-11, taken **after** the visual pass on the final scene. All settings default
(glow 1x, mask, typed, lut) unless a table says otherwise.

- **Bench** = the page's "bench 120 frames" button: 20 warm-up + 120 frames rendered back to back,
  mean per phase. Every bench row below was run right after a calibration loop (`sqrt` summed 2e7
  times; 17.4-18.2 ms from 4x up, 19-23 ms at the lighter settings), and its first-20 and last-20 frame
  means agree within 1.5 % except where noted.
- **Live** = the smoothed HUD after 5.5 s at that setting, in the requestAnimationFrame loop.
- `sim` is `animate()`, `project` is projection into the scratch buffer, `splat` is clear + both
  splat passes, `tone` is the tone map into `ImageData`, `dots` is `putImageData` + the canvas calls.
- Display is 60 Hz, so live fps is capped at 60.

#### 256x144 (default)

| scale | points | taps/point | bench sim | project | splat | tone | dots | bench total ms | ns/point | live ms | live fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0.25x | 13,491 | 21.5 | 0.10 | 0.05 | 1.02 | 0.18 | 0.02 | 1.37 | 102 | 3.83 | 60.0 |
| 1x | 53,436 | 9.8 | 0.38 | 0.22 | 2.39 | 0.17 | 0.01 | 3.16 | 59 | 5.09 | 60.0 |
| 2x | 106,705 | 7.4 | 0.76 | 0.42 | 4.08 | 0.17 | 0.01 | 5.45 | 51 | 7.32 | 60.0 |
| 4x | 212,734 | 6.2 | 1.54 | 0.83 | 7.34 | 0.16 | 0.02 | 9.88 | 46 | 10.05 | 60.0 |
| 6x | 318,941 | 5.9 | 2.32 | 1.23 | 10.73 | 0.16 | 0.02 | 14.47 | 45 | 14.22 | 60.0 |
| 8x | 425,798 | 5.7 | 3.08 | 1.66 | 14.09 | 0.17 | 0.02 | 19.02 | 45 | 18.96 | 51.8 |
| 12x | 636,971 | 5.3 | 4.63 | 2.49 | 20.17 | 0.17 | 0.03 | 27.49 | 43 | 27.21 | 36.8 |
| 16x | 848,123 | 5.3 | 6.19 | 3.32 | 26.62 | 0.17 | 0.03 | 36.32 | 43 | 35.97 | 27.6 |
| 24x | 1,273,371 | 5.2 | 9.28 | 4.98 | 39.48 | 0.17 | 0.04 | 53.96 | 42 | 53.38 | 18.7 |
| 32x | 1,697,079 | 5.2 | 12.36 | 6.65 | 52.33 | 0.16 | 0.05 | 71.54 | 42 | 70.29 | 14.1 |

#### 128x72

| scale | points | taps/point | bench sim | project | splat | tone | dots | bench total ms | ns/point | live ms | live fps |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1x | 53,436 | 3.2 | 0.39 | 0.23 | 1.26 | 0.05 | 0.01 | 1.93 | 36 | 4.68 | 60.0 |
| 4x | 212,734 | 2.3 | 1.56 | 0.83 | 4.26 | 0.04 | 0.01 | 6.71 | 32 | 8.07 | 60.0 |
| 8x | 425,798 | 2.2 | 3.11 | 1.67 | 8.31 | 0.05 | 0.02 | 13.15 | 31 | 12.92 | 60.0 |
| 12x | 636,971 | 2.2 | 4.65 | 2.49 | 12.29 | 0.05 | 0.03 | 19.51 | 31 | 19.61 | 50.0 |
| 16x | 848,123 | 2.2 | 6.19 | 3.33 | 16.23 | 0.04 | 0.02 | 25.81 | 30 | 26.03 | 38.7 |
| 24x | 1,273,371 | 2.1 | 9.27 | 5.00 | 24.12 | 0.05 | 0.03 | 38.46 | 30 | 38.33 | 26.2 |
| 32x | 1,697,079 | 2.1 | 12.37 | 6.64 | 31.72 | 0.05 | 0.03 | 50.80 | 30 | 50.35 | 19.9 |

192x108 was not measured.

Reading the tables:

- `sim` and `project` do not depend on the resolution (7.3 ns and 3.9 ns per point). Only `splat`
  does: 31 ns per point at 256x144 against 19 ns at 128x72 at high counts, because the same world-space
  footprint covers more pixels (5.2 against 2.1 taps per point).
- Cost per point is only flat at high counts: 42-46 ns from 212,734 points up at 256x144 and 30-32 ns
  from 212,734 up at 128x72. Below that the footprints are large (opaque squares grow to close the
  surface, 9.8 taps per point at 1x and 21.5 at 0.25x for 256x144) and the fixed per-frame work
  (clear, tone map) shows.
- Live and bench frame times agree within 2 % from 6x up at 256x144 and from 8x up at 128x72. Below
  that the live loop reports more than the bench (see the slow-state section).
- What held 60.0 fps live: up to 318,941 points at 256x144 (14.2 ms) and up to 425,798 at 128x72
  (12.9 ms). The next settings measured did not: 425,798 at 256x144 ran at 51.8 fps and 636,971 at
  128x72 at 50.0 fps. The edge was not bracketed more finely; from the bench cost per point a 16.7 ms
  frame is about 370,000 points at 256x144 and about 540,000 at 128x72 (estimates, not measured).
- 30 fps: 636,971 points ran at 36.8 fps at 256x144 and 848,123 at 27.6 fps; at 128x72, 848,123 ran at
  38.7 fps and 1,273,371 at 26.2 fps. Estimated 33.3 ms points: about 780,000 and about 1,100,000.

#### A/B at 256x144, 4x (212,734 points), bench, ms per frame

| change | phase | baseline | changed | total baseline -> changed |
| --- | --- | --- | --- | --- |
| opaque pass: typed arrays -> one object per point + per-frame `map()` | project | 0.84 | 3.52 | 10.20 -> 12.99 |
| (same) | splat | 7.62 | 7.70 | |
| tone map: LUT -> exact `exp` + `pow` per channel (36,864 px) | tone | 0.17 | 2.34 | 10.20 -> 12.38 |
| dots: mask -> arcs (36,864 arcs) | dots | 0.01 | 10.86 | 10.19 -> 21.09 |
| glow radius 1x -> 0.5x (1,319,139 -> 551,949 taps) | splat | 7.62 | 4.49 | 10.19 -> 7.08 |
| glow radius 1x -> 2x (1,319,139 -> 4,321,644 taps) | splat | 7.62 | 18.98 | 10.19 -> 21.58 |

- Objects: the `project` phase is 4.2x slower (0.84 -> 3.52 ms). That phase also contains the emissive
  projection, which stays on typed arrays in both runs, so the opaque projection alone slowed down by
  more than 4.2x; it was not timed separately. The object run was also the only one whose first-20 and
  last-20 means differed (12.64 against 13.26 ms), probably garbage collection.
- Glow radius gives a splat cost model. The two steps give slightly different fits: 4.1 and 3.8 ns per
  extra tap, and 10.5 and 12.4 ns per point of fixed cost. So about 4 ns per tap and 10-12 ns per point.
- These bench runs gave 10.2 ms for the baseline against 9.88 ms in the sweep table a few minutes
  earlier: run-to-run drift of about 3 %.

#### First session (previous scene, 128x72 only)

Kept only as a cross-check; the scene had fewer points per 1x (42,642) and smaller footprints:
about 33-36 ns per point from 170,542 points up, 341,069 points held 60.0 fps (11.5 ms),
511,596 ran at 56.5-57.9 fps (17.3 ms), 1,023,174 at 29.6 fps (33.7 ms).

### Pitfalls

#### Slow state: the HUD frame time can be several times the bench (cause not confirmed)

The same code on the same page ran at clearly different speeds, with **every phase scaled by about
the same factor** (including the tone map, which does not depend on the scene).

Observed in the first session (previous scene, 128x72):

- Light load: live loop at 1x reported 11.3 ms per frame, a bench of the same frames 1.8 ms (6x).
  A few minutes later the same live setting read 5.7 ms. Live at 4x (7.8 ms) was *cheaper* than live
  at 1x (11.3 ms) in the same session.
- Benches that started right after a period of light live load were sometimes slow for their whole
  duration, first-20 and last-20 alike (1x: 9.25 ms and 11.14 ms instead of 1.8 ms). So "first-20 and
  last-20 agree" does not prove the fast state; the calibration loop next to the bench does.
- **Heavy load too, once**: 12x (511,596 points) ran at 102 ms per frame, 9.6 fps, for a whole live
  period and the bench that followed (first-20 94.8, last-20 102.1 ms). Three later readings of the same
  setting were 17.3 ms (57 fps).
- A pure-JS calibration loop took 17.5-18 ms in the fast state and 25-33 ms when it was the first thing
  run after an idle wait.

Observed in the second session (final scene), 17 live readings and 26 benches:

- Light load again: live 3.83 ms against bench 1.37 ms at 0.25x (2.8x), 5.09 against 3.16 at 1x,
  7.32 against 5.45 at 2x (256x144); 4.68 against 1.93 at 1x and 8.07 against 6.71 at 4x (128x72).
  The calibration loop next to those benches was also slower (19-23 ms instead of 17.4-18.2 ms).
- No slow state under heavy load this time: every live reading from 6x up matched its bench within 2 %.

Hypotheses, **none verified** (no `powermetrics` without sudo):

1. The renderer main thread sits on an efficiency core and/or at a low frequency while its load is
   light, and is promoted under sustained load. Fits the light-load cases. Does **not** explain the
   slow 12x run or the benches that stayed slow for over a second.
2. Chrome lowered the renderer's priority because its window was not frontmost: the browser was driven
   by automation in a separate window while another experiment's tabs were open and the user worked in
   another application. Not ruled out, and it would explain a slow state under heavy load.

What to do about it: do not multiply the HUD's ms at a light setting to predict a heavy one. Use the
bench, run it more than once, and compare with a known-good number (or a calibration loop); for "does
it hold 60 fps" read the fps at that setting, several times.

#### Others

- **Z-fighting between point sets**: the glowing inside of the lamp shade was 0.01 world units inside
  the outer shell and won single pixels through it (bright speckles on the dark shade). A splat writes
  the point's own depth to every pixel of its footprint, so two nearly coincident surfaces cannot be
  ordered reliably. Fix: keep them apart by clearly more than one pixel of depth slope (now 0.02-0.025
  and the inside starts further down the cone).
- Camera sway showed the end of the wall and the desk as a black bar at the screen edge once the
  field of view got wider. The wall and desk now extend well past the frustum.
- `performance.now()` is rounded to 0.1 ms in Chrome (page is not cross-origin isolated), so phases
  around 0.01-0.05 ms are only meaningful as averages over many frames.
- The `dots` time for `mask` is only the cost of issuing the canvas calls. Rasterisation happens off the
  main thread (GPU process) and is invisible to `performance.now()`; the only evidence that it is cheap
  is that the fps stays at 60.
- Exact tone mapping (`Math.exp` + `Math.pow`) scales with the pixel count: 2.3 ms at 256x144. The LUT
  index is `sqrt(x / (1 + x))`: it maps [0, inf) to [0, 1) and gives the dark end, where gamma is
  steepest, most of the 4,096 entries.
- A few dozen bright emissive points can saturate a whole region because the minimum footprint covers
  4-9 pixels; small counts still need the `1 / scale` factor and a low intensity.
- A light, low-contrast window frame disappears behind rain; a dark frame against the lit rain reads as
  a window immediately.
- Two control groups have a button labelled `1x` (points and glow radius). Each group has a
  `data-choice="<label>"` attribute so automation can address them unambiguously.

### Open questions

- At 1x the lamp's light cone reads as rows of separate sparkles rather than a beam. It is the dust
  itself: 1,500 motes per 1x, each drawn at the 1.2 px minimum footprint, are too sparse to merge
  (at 16x the cone is smooth). A larger world radius or more motes would fix it but changes taps or
  point counts, so it was left alone after the measurements. Whether the motes also line up more than
  chance would explain was not investigated.
- What exactly is the slow state (E-cores, frequency scaling, Chrome process priority)? Needs
  `sudo powermetrics --samplers cpu_power` while switching settings, with the tab frontmost.
- The 60 fps and 30 fps edges are bracketed coarsely (see "Reading the tables"); a finer point scale
  would pin them down.
- Fusing `project` and `splat` into one loop would save the scratch-buffer round trip (4 floats written
  and read per point). Not tried; they were kept separate so the phases could be timed.
- `sim` is 16-24 % of the frame because every dust and steam particle calls 6-7 trig functions.
  A sine table or cheaper motion would cut it; not tried.
- Only Chrome was measured. Safari and Firefox were not opened. 192x108 was looked at but not measured.
- The loop seam at t = 12 s and the intro were checked by construction (see "Time") and by still
  frames after the intro, not by watching the seam frame by frame.
- Production build (`pnpm build` + `pnpm preview`) was not measured.

### References

- R2 low-discrepancy sequence: <https://extremelearning.com.au/unreasonable-effectiveness-of-quasirandom-sequences/>
- `performance.now()` resolution: <https://developer.mozilla.org/en-US/docs/Web/API/Performance/now#security_requirements>
- Canvas compositing modes (`copy`, `destination-in`): <https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/globalCompositeOperation>
