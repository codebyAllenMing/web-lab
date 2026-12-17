# Knowledge

Reusable lessons promoted from experiment NOTES. One line each, linking to the source experiment.
Updated when an experiment closes.

The experiment `audio-clock-sync` was removed on 2026-12-12 once its results were recorded here and its
code had been copied into 0001; its measurements and method are in the git history (last present in commit `3dd3d5d`).

## Database

- PostgreSQL functions that return rows must be called with `select * from fn(...)`; Npgsql's `CommandType.StoredProcedure` sends `CALL` and only works for procedures. *(setup)*
- `CREATE OR REPLACE FUNCTION` cannot change return or argument types — start every `R__` file with `DROP FUNCTION IF EXISTS`. *(setup)*
- Default privileges are per database: `./lab db new` sets them so tables created later by `lab` are readable/writable by `lab_writer` and readable by `lab_reader`. *(setup)*

## Frontend

- Web Audio sync: drive visuals from `currentTime - outputLatency`, or from `getOutputTimestamp()` extrapolated with `performance.now()`; the latter is far smoother because `currentTime` advances one render buffer at a time. Uncompensated, visuals lead the sound by 1-2 frames. *(audio-clock-sync, removed)*
- `outputLatency` reads 0 and `getOutputTimestamp()` is unusable for the first frames after an `AudioContext` starts; wait (about 30 frames) before anchoring or measuring. *(audio-clock-sync, removed)*
- A lookahead note scheduler needs a lookahead larger than the worst timer gap: with a 25 ms tick, 25 ms dropped 5 of 35 notes in the foreground, 100 ms dropped none. *(audio-clock-sync, removed)*
- In a background tab `requestAnimationFrame` stops completely: a frame-counter clock never catches up, an rAF-delta sum recovers in one frame, the audio clock is unaffected. *(audio-clock-sync, removed)*
- Canvas 2D dot matrix: `putImageData` to a small canvas, one `drawImage` upscale with `imageSmoothingEnabled = false`, then one `destination-in` blit of a pre-rendered disc mask — 0.01 ms vs. 10.86 ms for one `arc` + `fill` per cell at 256x144. *([0001](experiments/0001-point-splat-renderer))*
- Hot loops over many points: struct-of-arrays typed arrays with no per-frame allocation projected about 4x faster than one object per point. *([0001](experiments/0001-point-splat-renderer))*
- Point splatting without sorting: opaque points through a per-pixel depth buffer, emissive points additive and depth-tested against it without writing depth. *([0001](experiments/0001-point-splat-renderer))*
- Additive particles with a minimum footprint must be energy-conserving (scale intensity by the area ratio), or brightness changes with the internal resolution. *([0001](experiments/0001-point-splat-renderer))*
- The frame time an rAF loop reports at light load can be several times the back-to-back cost of the same frames (cause not identified); measure with a continuous bench and do not extrapolate from a light setting. *([0001](experiments/0001-point-splat-renderer))*
- `vite.config.ts`: read `infra/certs/` only when `command === "serve"`, resolved from `import.meta.url`, so `pnpm build` does not depend on the certificate. *([0001](experiments/0001-point-splat-renderer))*
- When an effect owns a render loop or an `AudioContext`, React `StrictMode` builds and tears it down twice in dev; both experiments removed it. *([0001](experiments/0001-point-splat-renderer), audio-clock-sync, removed)*
- Measure WebGL frame cost back to back with a 1-pixel `readPixels` after each frame, so the GPU has finished; the CPU submit time alone (0.1 ms here) says nothing about the GPU. *([0004](experiments/0004-four-seasons-tree))*
- Heavy setup off the main thread: a Vite 8 module worker rebuilt the same seeded data from the seed and returned transferred typed arrays (1.8 s of work) while an opening animation ran smoothly. *([0004](experiments/0004-four-seasons-tree))*
- Alpha to coverage on cut-out leaves drew a pale rim around every dark leaf in Chrome on ANGLE Metal; a hard `discard` below alpha 0.5 does not. *([0004](experiments/0004-four-seasons-tree))*
- three.js 0.187 keeps shadow maps in depth textures: a custom `customDepthMaterial` only needs the right positions and `discard`, no packed depth output. `PCFSoftShadowMap` was removed (falls back to `PCFShadowMap` with a warning). *([0004](experiments/0004-four-seasons-tree))*
- A new texture on `scene.environment` sends every standard material through a program change (one frame in 300 took 100 ms); allocate the cube and PMREM targets once and write them again (`fromCubemap(cube, target)`). *([0004](experiments/0004-four-seasons-tree))*
- Camera shots on a clock: find the shot by its start alone (the last start at or before the time), not by a start-and-end window; float rounding (0.0699… + 1 → 1.07) put one frame in no window. *([0004](experiments/0004-four-seasons-tree))*
- Hand a moving camera from one shot to the next with matching position and velocity, and ease a move only half way (half linear, half smoothstep), for the same reason as leaps below. Find jolts by sampling the camera at 60 Hz without drawing. *([0004](experiments/0004-four-seasons-tree))*

## Rendering

- Fixed camera, software renderer: ray-cast the static geometry once into per-pixel buffers (position, normal, material) and recompute only the light each frame; 320x180 in NumPy runs at about 25 ms per frame for sky and a few boxes, about 160 ms for a full scene with 150 moving masked cards and a shadow-casting lamp. *([0002](experiments/0002-numpy-beach-renderer))*
- To put the horizon off-centre with a fixed camera, shift the lens instead of pitching the camera: verticals stay vertical. *([0002](experiments/0002-numpy-beach-renderer))*
- Interpolate colour tables gamma-encoded (`** (1 / 2.2)`, interpolate, `** 2.2`): in linear RGB the last steps toward a dark colour are tiny numbers but large steps on screen, seen as a flicker. *([0002](experiments/0002-numpy-beach-renderer))*
- Matching a reference image: sample the reference and the render at the same points and compare numbers; take the target colour back through your own tone map before using it as a linear value. *([0002](experiments/0002-numpy-beach-renderer))*
- A seamless loop without periodic noise: give every moving thing a whole number of cycles per loop, and let anything that cannot return to its start dissolve and be born again while it is nearly invisible. Verify by diffing every pair of neighbouring frames, the last against the first included. *([0002](experiments/0002-numpy-beach-renderer))*
- Painted-looking cumulus clouds: fill a hand-drawn height envelope with blobs (metaball outline, flat base) and shade the small blobs one by one as spheres; thresholded noise reads as cotton wool. *([0002](experiments/0002-numpy-beach-renderer))*
- Before building something to match a reference image, write down which region of the image it is and what it looks like there; "clouds that drift" gives generic clouds. *([0002](experiments/0002-numpy-beach-renderer))*

- To match a reference colour, solve the albedo as target ÷ the light that pixel really gets; using the reference colour as the albedo is right only where the light is 1. *([0002](experiments/0002-numpy-beach-renderer))*
- When shaded surfaces need an albedo far more saturated than lit ones to match a reference, the light is wrong (missing bounce, sky too blue), not the material; fix the light or the colours break at other hours. *([0002](experiments/0002-numpy-beach-renderer))*
- A line thinner than a pixel vanishes under point sampling: widen it to one pixel and fade it by the share it covers. A moving edge softened over one pixel's width slides instead of jumping a row. *([0002](experiments/0002-numpy-beach-renderer))*
- Things a few pixels across that move slowly (a boat on the horizon) crawl and blink with one ray per pixel: paint them with 4x4 samples per pixel and blend by coverage. *([0002](experiments/0002-numpy-beach-renderer))*
- Time-lapse breaks physical motion: at an hour in 3 s a real moon crosses the view in a second and a tree's shadow races. Place such things by hand on the same clock; for dappled shade use a soft pattern on a low virtual plane that light passes through. *([0002](experiments/0002-numpy-beach-renderer))*
- Warm lamp light over a blue night grade turns surfaces pink; where a lamp is bright, take the cool fill away (as an adapted eye does), and give materials a share of lamp light so nearby sand can stay cold. *([0002](experiments/0002-numpy-beach-renderer))*
- When one clock switches between two regimes (`hour < 12`), every quantity the branch selects must be equal on both sides where it switches; and a light's fade-in must reach zero where the light is switched off, or the first frame jumps. *([0002](experiments/0002-numpy-beach-renderer))*
- A dot-matrix mask composited in sRGB (browser canvas) lets through less light than in linear (0.57 against 0.65 for the same mask): the brightness compensation cannot be shared. *([0002](experiments/0002-numpy-beach-renderer))*
- Many lamps and a changing hour with a fixed camera: trace once, without colour, how much each point gets from every light, then recombine per frame with colours and factors; only a light that moves needs new shadow rays (a whole day with seven lamps at 270x480: about 0.24 s a frame). *([0003](experiments/0003-rainy-room))*
- A moving figure in a pre-traced scene: trace each pose only in its own rectangle, cache it, and tie the random numbers to the camera's rays instead of the layer, or the grain flickers from pose to pose. *([0003](experiments/0003-rainy-room))*
- Many animated items on the GPU: give each one its timetable once (when it appears, changes, falls, goes; its motion parameters) as instance attributes, and derive its state in the vertex shader from one clock uniform. 155,000 leaves, blossoms and petals cost about 0.1 ms of CPU a frame, and a still of any moment is free. *([0004](experiments/0004-four-seasons-tree))*
- Growth as a reveal: upload the finished mesh with each vertex's path distance from the root, move a front uniform, discard beyond it, and pull vertices just behind it toward the centre of their ring for a pointed tip instead of an open cut. Give the shadow the same rule (`customDepthMaterial`). *([0004](experiments/0004-four-seasons-tree))*
- Dense foliage that is not a flat blob: light per item from a CPU grid of the crown (march toward the sun and a few sky directions, `exp(-depth)`), normals leaning to a crown-shaped ellipsoid, and the skylight that cannot reach an item arriving tinted by albedo squared (light bounced off its neighbours). Without that last term, pale colours in shade turn grey. *([0004](experiments/0004-four-seasons-tree))*
- A hemisphere light needs a pale sky-light colour, not the zenith colour: in linear RGB a saturated blue times a green ground is nearly zero, and every shadow turns black. *([0004](experiments/0004-four-seasons-tree))*
- Time-lapse and falling things: the share of items in the air is about fall time ÷ the window in which they let go. At real speeds a 15 s autumn became a wall of leaves; use time-lapse speeds and raise the drift to keep the landing area. *([0004](experiments/0004-four-seasons-tree))*
- Time a looping year by what is seen, not by equal quarters: a season without events of its own (summer: leaves out → turning) silently takes the gaps of the others. *([0004](experiments/0004-four-seasons-tree))*
- Finding a jump anywhere in a loop: sample N moments, diff each neighbouring pair, and compare each diff with the median of the diffs around it. Smooth change stays within about 1.2×; a jump stands out by several times. Include last → first. *([0004](experiments/0004-four-seasons-tree))*
- Hidden instances drawn at scale 0 still cost vertex work: a winter with every leaf hidden cost 80 % of spring. Cheap at 616k triangles (4 to 8 ms a frame on an M2 at DPR 1 to 2), but not free. *([0004](experiments/0004-four-seasons-tree))*
- Judge character motion by numbers as well as by eye: the speed in the world of a paw while it is on the ground (should be 0) and the vertical acceleration of a leap (should be -9.8 m/s2) turned "it slides" and "it falls in slow motion" into figures to fix and to verify; leaps eased to a standstill at every key read as a dead stop. *([0003](experiments/0003-rainy-room))*
- Feet that do not slide: plan each footprint in world space (where the paw would stand halfway through its time on the ground, from the body's place and heading at that moment), hold the paw there until it lifts, and join the leg to the body afterwards. Offsets reckoned in the body's frame only stay put while the body goes straight at a steady speed: starting, stopping and turning all slide. *([0003](experiments/0003-rainy-room))*
- three.js mixes fog in after tone mapping and the colour-space conversion, so on the canvas a linear fog colour lands in display values (a bright band at the horizon); render to an HDR target and tone map in a closing pass, and fog mixes in linear light. *([0004](experiments/0004-four-seasons-tree))*
- Bloom only from real light sources: render in HDR, put the threshold at 1.0 and push emissive things above it (3 × colour for a glow); `UnrealBloomPass` defaults to a hard knee (`smoothWidth` 0.01), so anything just over the threshold blooms at full strength. *([0004](experiments/0004-four-seasons-tree))*
- Through ACES, white 1.0 comes out at 226 of 255: untonemapped white sprites (snowflakes) vanish against a bright sky once tone mapping moves into post; raise them a little above 1 (1.25 worked). *([0004](experiments/0004-four-seasons-tree))*
- HDR with 4× MSAA: `R11F_G11F_B10F` (4 bytes a sample, holds values above 1) costs about half of half-float; in three.js 0.187 ask for it as `format: RGBFormat, type: UnsignedInt101111Type`, and dither, since it keeps only 5 to 6 bits of mantissa. *([0004](experiments/0004-four-seasons-tree))*
- `BokehPass` renders depth again through `scene.overrideMaterial`, which drops custom vertex animation (falling leaves keep their depth on the twig); take a `DepthTexture` from the scene's own render target instead. *([0004](experiments/0004-four-seasons-tree))*
- Sprites drawn with `depthWrite: false` take the depth of whatever lies behind them, so depth of field blurs them as background; write depth where the sprite is not faint (`discard` below an alpha threshold). *([0004](experiments/0004-four-seasons-tree))*

## Audio

- Seamless loop of noise: filter the whole loop in the frequency domain (`rfft`, shape, `irfft`); the result is periodic, so the last sample runs into the first. Give every tone a whole number of cycles in the loop. *([0002](experiments/0002-numpy-beach-renderer))*
- Sound in step with a picture: drive both from one clock and take the sound's envelopes from the same tables that animate the picture (here: the wash of each wave). *([0002](experiments/0002-numpy-beach-renderer))*
- A plucked string as a sum of decaying harmonics (modal synthesis) is exactly in tune and one array expression per note; a Karplus-Strong delay line of a whole number of samples is up to 10 cents off in a ukulele's top octave. *([0002](experiments/0002-numpy-beach-renderer))*
- What sounds "electronic": a lead made of clean exact harmonics, a regular vibrato, a sine falling in pitch for a thump (that is a drum machine's kick). Struck instruments synthesise more convincingly: a marimba bar is partials at 1 : 4 : 10 with the upper two gone in hundredths of a second, plus a few milliseconds of noise for the mallet. *([0002](experiments/0002-numpy-beach-renderer))*
- Browser: loop sound with a Web Audio `AudioBufferSourceNode` (`loop = true`), not `<audio loop>`, which leaves a gap at the seam of an mp3; let the audio clock drive the frames. *([0002](experiments/0002-numpy-beach-renderer))*
- Numbers can verify a sound's length, seam, pitch and level, not its timbre or whether it pleases: have someone listen early. Three arrangements were needed, each corrected by one sentence from the listener. *([0002](experiments/0002-numpy-beach-renderer))*
- Fitting a recorded track to a loop: choose a tempo at which whole bars fill the loop (72 beats a minute: 18 bars in 4/4 are 60 s), and hide bars that break the chord cycle where the track is quiet; no stretching needed. *([0003](experiments/0003-rainy-room))*

## Backend

## Tooling

- `pnpm create vite <dir> --template react-ts` needs `--no-interactive` when there is no TTY. *([0001](experiments/0001-point-splat-renderer))*
- create-vite 9.4 react-ts scaffold: Vite 8, React 19, oxlint instead of ESLint, and `erasableSyntaxOnly` in tsconfig (no enums, no constructor parameter properties). It needs no `allowBuilds` entry on pnpm 11. *([0001](experiments/0001-point-splat-renderer), audio-clock-sync, removed)*
- Vite 8: `new Worker(new URL("./x.ts", import.meta.url), { type: "module" })` works in dev and build without configuration. *(audio-clock-sync, removed)*
- `uv run` looks for `pyproject.toml` from the current directory upward; run from the repo root it silently uses another Python on the PATH and fails with `No module named ...`. Run from the experiment folder or pass `--directory`. *([0002](experiments/0002-numpy-beach-renderer))*
- A global gitignore may list `.python-version`; re-include it in the repo's `.gitignore` (`!.python-version`) or it never gets committed. *([0002](experiments/0002-numpy-beach-renderer))*
- An HTTPS static server needs no dependency in Python: `http.server` plus `ssl.SSLContext.load_cert_chain` with the shared mkcert certificate. *([0002](experiments/0002-numpy-beach-renderer))*
- Headless Chrome: `--virtual-time-budget` did not run a Web Worker and the page's time-driven animation never advanced; `--timeout` did not wait. Drive it over the DevTools protocol with real waiting: Node 24 has `WebSocket` and `fetch` built in, no package needed. *([0004](experiments/0004-four-seasons-tree))*
- A frame-exact video of a WebGL page: make every frame a function of one clock, pause it, then over the DevTools protocol set each moment, wait two animation frames, capture, and pipe the PNGs into `ffmpeg -f image2pipe`. 1920×1080: about 0.2 s a frame on an M2, no packages. *([0004](experiments/0004-four-seasons-tree))*
- A headless Chrome script that throws before cleaning up leaves Chrome rendering in the background, doubling every later measurement; kill Chrome and ffmpeg on every exit, and print the page's console errors with any failure. *([0004](experiments/0004-four-seasons-tree))*
