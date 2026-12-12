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

## Backend

## Tooling

- `pnpm create vite <dir> --template react-ts` needs `--no-interactive` when there is no TTY. *([0001](experiments/0001-point-splat-renderer))*
- create-vite 9.4 react-ts scaffold: Vite 8, React 19, oxlint instead of ESLint, and `erasableSyntaxOnly` in tsconfig (no enums, no constructor parameter properties). It needs no `allowBuilds` entry on pnpm 11. *([0001](experiments/0001-point-splat-renderer), audio-clock-sync, removed)*
- Vite 8: `new Worker(new URL("./x.ts", import.meta.url), { type: "module" })` works in dev and build without configuration. *(audio-clock-sync, removed)*
