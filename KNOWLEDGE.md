# Knowledge

Reusable lessons promoted from experiment NOTES. One line each, linking to the source experiment.
Maintained by the coordinator when a batch of experiments closes.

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

## Rendering

- Fixed camera, software renderer: ray-cast the static geometry once into per-pixel buffers (position, normal, material) and recompute only the light each frame; 320x180 in NumPy runs at about 25 ms per frame for sky and a few boxes, about 160 ms for a full scene with 150 moving masked cards and a shadow-casting lamp. *([0002](experiments/0002-numpy-beach-renderer))*
- To put the horizon off-centre with a fixed camera, shift the lens instead of pitching the camera: verticals stay vertical. *([0002](experiments/0002-numpy-beach-renderer))*
- Interpolate colour tables gamma-encoded (`** (1 / 2.2)`, interpolate, `** 2.2`): in linear RGB the last steps toward a dark colour are tiny numbers but large steps on screen, seen as a flicker. *([0002](experiments/0002-numpy-beach-renderer))*
- Matching a reference image: sample the reference and the render at the same points and compare numbers; take the target colour back through your own tone map before using it as a linear value. *([0002](experiments/0002-numpy-beach-renderer))*
- A seamless loop without periodic noise: give every moving thing a whole number of cycles per loop, and let anything that cannot return to its start dissolve and be born again while it is nearly invisible. Verify by diffing every pair of neighbouring frames, the last against the first included. *([0002](experiments/0002-numpy-beach-renderer))*
- Painted-looking cumulus clouds: fill a hand-drawn height envelope with blobs (metaball outline, flat base) and shade the small blobs one by one as spheres; thresholded noise reads as cotton wool. *([0002](experiments/0002-numpy-beach-renderer))*
- When an AI agent builds something to match a reference image, the brief must say which region of the image it is and what it should look like; "clouds that drift" gets generic clouds. *([0002](experiments/0002-numpy-beach-renderer))*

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

## Audio

- Seamless loop of noise: filter the whole loop in the frequency domain (`rfft`, shape, `irfft`); the result is periodic, so the last sample runs into the first. Give every tone a whole number of cycles in the loop. *([0002](experiments/0002-numpy-beach-renderer))*
- Sound in step with a picture: drive both from one clock and take the sound's envelopes from the same tables that animate the picture (here: the wash of each wave). *([0002](experiments/0002-numpy-beach-renderer))*
- A plucked string as a sum of decaying harmonics (modal synthesis) is exactly in tune and one array expression per note; a Karplus-Strong delay line of a whole number of samples is up to 10 cents off in a ukulele's top octave. *([0002](experiments/0002-numpy-beach-renderer))*
- What sounds "electronic": a lead made of clean exact harmonics, a regular vibrato, a sine falling in pitch for a thump (that is a drum machine's kick). Struck instruments synthesise more convincingly: a marimba bar is partials at 1 : 4 : 10 with the upper two gone in hundredths of a second, plus a few milliseconds of noise for the mallet. *([0002](experiments/0002-numpy-beach-renderer))*
- Browser: loop sound with a Web Audio `AudioBufferSourceNode` (`loop = true`), not `<audio loop>`, which leaves a gap at the seam of an mp3; let the audio clock drive the frames. *([0002](experiments/0002-numpy-beach-renderer))*
- An agent cannot hear: it can verify length, seam, pitch and level by numbers, and must say that timbre and taste were not checked. Three arrangements were needed, each corrected by one sentence from the listener. *([0002](experiments/0002-numpy-beach-renderer))*
- Fitting a recorded track to a loop: choose a tempo at which whole bars fill the loop (72 beats a minute: 18 bars in 4/4 are 60 s), and hide bars that break the chord cycle where the track is quiet; no stretching needed. *([0003](experiments/0003-rainy-room))*

## Backend

## Tooling

- `pnpm create vite <dir> --template react-ts` needs `--no-interactive` when there is no TTY. *([0001](experiments/0001-point-splat-renderer))*
- create-vite 9.4 react-ts scaffold: Vite 8, React 19, oxlint instead of ESLint, and `erasableSyntaxOnly` in tsconfig (no enums, no constructor parameter properties). It needs no `allowBuilds` entry on pnpm 11. *([0001](experiments/0001-point-splat-renderer), audio-clock-sync, removed)*
- Vite 8: `new Worker(new URL("./x.ts", import.meta.url), { type: "module" })` works in dev and build without configuration. *(audio-clock-sync, removed)*
- `uv run` looks for `pyproject.toml` from the current directory upward; run from the repo root it silently uses another Python on the PATH and fails with `No module named ...`. Run from the experiment folder or pass `--directory`. *([0002](experiments/0002-numpy-beach-renderer))*
- A global gitignore may list `.python-version`; re-include it in the repo's `.gitignore` (`!.python-version`) or it never gets committed. *([0002](experiments/0002-numpy-beach-renderer))*
- An HTTPS static server needs no dependency in Python: `http.server` plus `ssl.SSLContext.load_cert_chain` with the shared mkcert certificate. *([0002](experiments/0002-numpy-beach-renderer))*
