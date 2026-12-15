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

## Backend

## Tooling

- `pnpm create vite <dir> --template react-ts` needs `--no-interactive` when there is no TTY. *([0001](experiments/0001-point-splat-renderer))*
- create-vite 9.4 react-ts scaffold: Vite 8, React 19, oxlint instead of ESLint, and `erasableSyntaxOnly` in tsconfig (no enums, no constructor parameter properties). It needs no `allowBuilds` entry on pnpm 11. *([0001](experiments/0001-point-splat-renderer), audio-clock-sync, removed)*
- Vite 8: `new Worker(new URL("./x.ts", import.meta.url), { type: "module" })` works in dev and build without configuration. *(audio-clock-sync, removed)*
- `uv run` looks for `pyproject.toml` from the current directory upward; run from the repo root it silently uses another Python on the PATH and fails with `No module named ...`. Run from the experiment folder or pass `--directory`. *([0002](experiments/0002-numpy-beach-renderer))*
- A global gitignore may list `.python-version`; re-include it in the repo's `.gitignore` (`!.python-version`) or it never gets committed. *([0002](experiments/0002-numpy-beach-renderer))*
- An HTTPS static server needs no dependency in Python: `http.server` plus `ssl.SSLContext.load_cert_chain` with the shared mkcert certificate. *([0002](experiments/0002-numpy-beach-renderer))*
