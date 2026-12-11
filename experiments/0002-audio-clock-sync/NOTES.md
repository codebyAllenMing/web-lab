# Notes

Written for whoever resumes this. All numbers were read on 2026-12-11 on a MacBook Air M2, Chrome 158, built-in 60 Hz display, 48 kHz default output device (which device was the default was not checked — assumed built-in speakers).

## Layout

```
frontend/src/
  audio/score.ts       melody as data ({ beat, note } + bpm), note → Hz, lanes
  audio/voice.ts       music-box voice (oscillators + gain envelopes)
  audio/scheduler.ts   lookahead scheduler, counts late notes and timer gaps
  audio/tickWorker.ts  the same 25 ms timer inside a Worker
  audio/clock.ts       one reading of everything the audio clock exposes
  visual/lights.ts     canvas; is told the time, never reads a clock
  engine.ts            wires the above, owns rAF, keeps the statistics
  App.tsx              React shell: controls + HUD polled every 200 ms
```

Nothing under `audio/`, `visual/` or `engine.ts` imports React. The running engine is exposed as `window.lab` (`lab.snapshot()` returns everything the HUD shows). From the console, switch clocks with `lab.setMode("raw")` etc.; `lab.mode` is read-only now (it was a plain field when the measurements below were taken).

## Decisions and why

- **No `/api` proxy** in `vite.config.ts`: there is no backend. Port 30002, `strictPort`, shared mkcert cert resolved relative to the config file.
- **No `.env.example`**: the experiment reads no environment variables.
- **No `pnpm-workspace.yaml`**: a fresh `rm -rf node_modules && pnpm install` passes without any `allowBuilds` entry (create-vite 9.4 / vite 8.4 / oxlint; nothing has a build script).
- **`StrictMode` removed** from `main.tsx`: double-invoked effects would build and tear down the engine twice in dev.
- **Scaffold files left as generated** (`tsconfig*.json`, `.oxlintrc.json`, `package.json` use 2-space indent). Files written for the experiment follow the repo `.editorconfig` (tabs).
- **The visuals do not consume the scheduler's queue.** `LightsView.frame(v, startTime)` converts the visual time to a beat position and fires every score event between the previous frame's position and this one. Audio and visuals share only three things: the score, `startTime`, and the clock. That is the point of the experiment — if they agree, it is because of the clock, not because one told the other.
- **Event times are always `startTime + (loop * loopBeats + beat) * secondsPerBeat`**, never accumulated, so the loop cannot creep.
- **Late notes are dropped, not played late.** When the timer fires after a note's start time has passed, playing it "now" puts it off the grid and, after a long stall, fires a burst. Dropping makes the failure countable (`dropped` in the HUD).
- **Both naive clocks always run**, whatever drives the lights, so their drift can be read without switching modes. They are anchored on the audio clock 30 frames after start (and again on "Reset stats").
- **Drift and offsets use extrapolated `getOutputTimestamp()` as the reference**, see below.
- **A frame more than 100 ms after the previous one is not counted** in the offset statistics (it is a resume, not steady state).
- **Changing the visual clock clears the two offset statistics** (`Engine.setMode`), so mean/min/max never mix modes. It does not call `resetStats()`: that would re-anchor the naive clocks and erase the drift that switching to a naive mode is meant to show. Scheduler counters are kept too.
- **Clock jumps neither re-fire nor catch up** (`LightsView.frame`, `HOLD_BEATS = 1`; a normal frame advances about 0.027 beat). `lastPos` is a high-water mark of beats already shown.
  - Back by up to 1 beat (raw → compensated is one `outputLatency`; `outputLatency` growing at runtime): nothing fires until the clock passes the mark again; lights already on are held at full.
  - More than 1 beat in **either** direction: a different timeline — resync without firing and clear the lights. This covers the first frame, a switch between clocks that disagree by more than a beat, a re-anchor of a naive clock, the frame after a hidden tab, and a hitch longer than 0.6 s. The first version only resynced forward jumps longer than a whole loop (10 s), so a jump of 1–16 beats poured every note in between into one frame, and after a mode switch or a reset those were counted (e.g. frame counter 5 s behind → back to an audio clock: about 13 offsets up to +5000 ms).
  - Consequence: when a tab comes back, the lights no longer flash everything that was missed; they resync and continue.
  - Unchanged: positions are absolute beats, so the loop seam is not a jump; a frame counter that is seconds behind is still followed continuously once resynced; before beat 0 the mark just follows the clock.
- **The first frame after `setMode()`, and after a re-anchor while a naive clock drives the lights, does not record onsets** (`Engine.skipOnsets`). A re-anchor in an audio-clock mode does not move the lights' clock, so nothing is skipped there.
- **"Reset stats" during an open hidden period** (only reachable from the console) also zeroes that period's scheduled/dropped baselines; the return log then reports counts and the largest gap since the reset, not since the hide. A forward step of less than a beat still fires its notes in that frame (e.g. a naive clock 300 ms behind → audio clock); they are shown but are a transition, not a sync measurement.
- **A timer gap counts as "hidden" if the tab was hidden at any moment during it.** The flag is event-driven: `Engine.onVisibility` calls `Scheduler.markHidden()`, and each tick also samples `document.hidden`. Sampling alone misses a hide-and-show that fits between two ticks, which is what a timer throttled to 1 s (or 1 min) makes likely; the return would then go unlogged, the gap would be booked as visible, and the stale state would corrupt the next hidden period's log. Sequences walked through on paper: hide → show; hide → show → hide before any tick (one hidden period, one log line at the final return); hide and show with no tick in between (logged by the next tick); a tick that runs before the `visibilitychange` event on either edge (the tick takes the readings itself, the late event is a no-op). The "tab visible after…" log line is written by the scheduler (`onForegroundTick`) at the end of the first tick that runs after the return, when the spanning gap and any notes it dropped are in the counters; the hidden duration and naive drift in that line are captured earlier, in the `visibilitychange` handler. If the tab is hidden again before that tick, it stays one hidden period and nothing is zeroed. (Originally the spanning gap was booked as visible and the line was written in the handler — which would have under-reported exactly the 1 s throttling case below.)

## Pitfalls

- The react-ts template now ships `erasableSyntaxOnly: true`: constructor parameter properties (`constructor(private readonly x: T)`) are a compile error (TS1294). Declare fields explicitly.
- The template's linter is `oxlint`, not ESLint (`pnpm lint`).
- `new Worker(new URL("./tickWorker.ts", import.meta.url), { type: "module" })` works as-is with Vite 8, dev and build.
- **`outputLatency` is `0` and `getOutputTimestamp()` is not usable for the first frames** after the context starts. Anchoring the naive clocks in the constructor produced a fake ~50 ms "drift" (32 ms latency appearing later + first-frame delay). Hence the 30-frame warm-up.
- **`currentTime` is quantised.** It advances once per audio callback: 256 frames = 5.33 ms here (= `baseLatency`). Read once per rAF it jitters against `performance.now()` with a 5.4 ms range (sd 1.5 ms, 180 frames). `getOutputTimestamp()` extrapolated with `performance.now()` has a 0.27 ms range (sd 0.06 ms). Anything measured against raw `currentTime` carries that ±2.7 ms noise.
- The rAF callback argument is the frame's start time, slightly earlier than `performance.now()` inside the callback. The naive rAF-delta clock therefore sits a constant fraction of a ms off; this is part of the sub-millisecond "drift" below.

## The voice

Not judged by ear — it was built and measured by an agent that cannot hear the output. Treat the parameters as a starting point.

- Model: a music-box tooth is a clamped-free bar; its modes are inharmonic, near 1 : 6.27 : 17.55.
- Three sine partials at those ratios, gains 1 / 0.16 / 0.05, each with its own gain envelope: 2 ms linear attack, then `exponentialRampToValueAtTime(0.0001)` over 1.6 s / 0.3 s / 0.08 s (at A5), scaled by `sqrt(880 / f)` so high notes die faster.
- Partials above 0.45 × sample rate are skipped (the 17.55× partial of G6 would be 27.5 kHz).
- Melody is in octaves 5–6; a music box sounds high.
- Not tried: a noise burst for the pluck, slight detune between two fundamentals (beating), a resonant body filter, a shared convolver. If it sounds like a plain beep, raise the 6.27× gain first.
- Every note creates 2–3 oscillators and gains and relies on `stop()` + GC. Fine at 27 notes per 10 s.

## Measurements

Review fixes made after these numbers were taken (mode change clears the offset stats, no re-fire on a backwards step, hidden-gap accounting) are **compiled and linted only, not run in a browser**. Nothing was re-measured and the numbers below are unchanged.

Could the offset numbers be contaminated by the two problems fixed afterwards?

- *Statistics mixing modes*: no. The measurements were driven from the console; the 187-note run had no mode switch between the warm-up reset and the reading, and for the other two rows `lab.resetStats()` was called in the same task as the mode assignment, before any frame ran.
- *A note fired twice after a backwards step*: not ruled out for the `getOutputTimestamp()` row, but unlikely. That run began with a switch from `currentTime − outputLatency`, a step back of about 4 ms, so a note with an onset in that 4 ms window would have been counted twice (27 notes per 10 s → about a 1 % chance). The row has n = 32 where 12 s of music holds 32.4 notes, so there is no sign of an extra one. The 187-note run had no backwards step after the reset (`outputLatency` read 32.00 ms throughout, though it was only sampled, not logged per frame). The switch into uncompensated mode is a step forward. The switch back from uncompensated (−32 ms, the case that would re-fire) happened after the last offset reading.
- Drift, latency and scheduler numbers do not go through the lights and are unaffected.
- The hidden-tab line was produced by the old accounting. Its largest gap, 27 ms, is therefore the largest gap among ticks that fired while hidden; the gap spanning the return was booked as visible. The visible maximum read afterwards was 26.8 ms and nothing was dropped, so the conclusion stands.

HUD definitions:
- *note → first frame*: for each score event, `reference audible time in the first frame that shows it − scheduled audio time`. Two references are shown: `currentTime − outputLatency` and extrapolated `getOutputTimestamp()`.
- *naive drift*: naive clock − extrapolated `getOutputTimestamp()`.

Latency values reported:

| | value |
|---|---|
| sampleRate | 48000 Hz |
| baseLatency | 5.33 ms (256 frames) |
| outputLatency | 32.00 ms |
| `currentTime` − extrapolated `getOutputTimestamp()` | mean 35.99 ms, 33.2 … 38.8 (n = 3820) |

So the output timestamp sits about 4 ms further back than `currentTime − outputLatency`, and 1.3 ms short of `currentTime − (baseLatency + outputLatency)` (37.33 ms). The 4 ms is within one render buffer; this experiment cannot tell which of the two is closer to the truth.

Note → first frame, ms, reference = `getOutputTimestamp()`:

| lights driven by | mean | min | max | n |
|---|---|---|---|---|
| `currentTime − outputLatency` | 4.24 | −6.33 | 16.75 | 187 (69 s) |
| `getOutputTimestamp()` | 8.52 | 1.93 | 14.93 | 32 (12 s) |
| `currentTime`, uncompensated | −27.90 | −36.24 | −18.41 | 32 (12 s) |

- All offsets are taken in the rAF callback. When the frame is presented, and the display's own delay, are not in these numbers.
- The `getOutputTimestamp()` row is the clock measured against itself, so it is pure frame quantisation by construction: 0 … 16.7 ms, mean half a frame. It is not independent evidence.
- With `currentTime − outputLatency` against its own reference: mean 8.45, 0.33 … 21.17 — a frame of quantisation plus the 5.33 ms `currentTime` step.
- Uncompensated, every light fires 1–2 frames before its note is heard.

Naive clocks, foreground, 68.9 s after anchoring, frame interval mean 16.6665 ms (12.5 … 21.5, no long frames):

| | drift |
|---|---|
| accumulated rAF deltas | −0.58 ms |
| frame counter × 1/60 s | +0.22 ms |

Both are below what this setup can resolve. This is one run: 60 Hz display, no dropped frames, this machine. Under those conditions the naive clocks did not drift in 69 s. What was observed to break them is a discontinuity:

- Tab hidden for 16.4 s: rAF stops completely. On return both naive clocks were 16 361 ms behind. The rAF-delta clock caught up in the first frame (the delta spans the gap) and read −0.05 ms afterwards; the frame counter stayed 16 349 ms behind for good. A delta clock that clamps `dt` (as game loops usually do) would behave like the frame counter.
- Not measured but follows from the code: the frame counter runs at double speed on a 120 Hz display, and loses 16.7 ms per dropped frame.

Scheduler (25 ms tick), foreground:

| lookahead | timer | notes | scheduled | dropped | min lead | max tick gap |
|---|---|---|---|---|---|---|
| 100 ms | main | 186 (69 s) | 186 | 0 | 63.7 ms | 34.9 ms |
| 50 ms | main | 36 (13 s) | 36 | 0 | 23.3 ms | 30.6 ms |
| 25 ms | main | 35 (13 s) | 30 | 5 | 0.0 ms | 71.0 ms |
| 100 ms | Worker | 33 (12 s) | 33 | 0 | 62.7 ms | 56.4 ms |

The 50 ms row is a short sample that happened not to contain a long gap. Gaps of 71.0 ms and 56.4 ms were seen in the neighbouring runs; either would have dropped notes at 50 ms. Only 100 ms cleared every gap observed.

Tab hidden (one incidental 16.4 s sample; another automation session in the same Chrome window took the foreground): main-thread `setInterval`, lookahead 100 ms, audio audible (master gain 0.04): max tick gap 27 ms, 44 notes scheduled, 0 dropped, context stayed `running`. Chrome did not throttle the timer of a tab that was playing audio. Audio kept going; only the picture stopped.

## Not verified

- **The review fixes at runtime** (two rounds): `Engine.setMode` clearing the offset stats and skipping the next frame's onsets, the same skip after a re-anchor, the jump handling in `LightsView.frame` (hold on a small backwards step, resync beyond one beat either way), and the hidden-gap accounting (`markHidden()`, the log line written from the scheduler's first foreground tick, baselines refreshed by a reset while hidden). `pnpm build` and `pnpm lint` pass; no browser was opened after any of these changes. First things to check when resuming:
  1. Start: the very first note (beat 0) lights up and is counted once.
  2. Let it run past a loop seam (10 s): no missing or doubled light, `n` grows by 27 per loop.
  3. Uncompensated → `currentTime − outputLatency`: `n` does not jump, no light flickers.
  4. Hide the tab ~5 s → switch to the frame counter → switch back to an audio clock: `n` and max must not jump. Same with "Reset stats" pressed while in a naive mode that is a few seconds behind.
  5. After a background pause, the frame counter mode shows the lights following the late clock, and exactly one "tab visible after…" line appears with a plausible gap. With a silent tab (volume 0), also try a hide shorter than 1 s: it must still produce one "tab hidden" and one "tab visible after…" line.

- **No ground truth.** Everything compares software clocks with each other. Whether light and sound actually coincide for a viewer also depends on display latency (not exposed to the page) and on how honest `outputLatency` is. Checking that needs a camera + microphone, or a loopback.
- The timbre (see above).
- Hidden tab while **silent** (gain 0 or between notes for long), hidden for more than 5 minutes (Chrome's intensive throttling), a minimised or occluded window, the Worker timer while hidden. The usual expectation is 1 s timer alignment for a silent background tab, which would need lookahead > 1 s + tick or the Worker timer; the lookahead slider goes to 2500 ms and the timer select has the Worker option so this can be tried by hand. The browser automation used here could not put the tab in the background on purpose.
- Bluetooth output. `outputLatency` should jump to 100 ms+ and may change while running; the engine re-reads it every frame, but this was not tried.
- Safari and Firefox (`outputLatency` support and `getOutputTimestamp()` quality differ).
- What happens when the output device changes mid-run, or the laptop sleeps.

## Open questions

- Is the ~4 ms between `currentTime − outputLatency` and `getOutputTimestamp()` real pipeline delay (part of `baseLatency`) or just where Chrome samples the position?
- Would it be better to schedule the visuals ahead as well — i.e. aim at the *presentation* time of the frame (rAF time + one frame + display latency) instead of the callback time? That would centre the 0 … 16.7 ms error around zero.

## References

- Chris Wilson, "A Tale of Two Clocks" — https://web.dev/articles/audio-scheduling
- Web Audio API, `AudioContext.baseLatency` / `outputLatency` / `getOutputTimestamp()` — https://webaudio.github.io/web-audio-api/#AudioContext
- Chrome timer throttling in background tabs — https://developer.chrome.com/blog/timer-throttling-in-chrome-88
