---
title: audio-clock-sync
date: 2026-12-11
tags: [typescript, react, web-audio, media, animation]
status: done
summary: Driving canvas visuals from the audio clock put each note's first frame about one frame or less from its scheduled time, measured at rAF callback time (display delay not measured); the value to compensate is outputLatency (32 ms here), getOutputTimestamp() is the smoother clock, and on a 60 Hz display with no dropped frames the naive rAF clocks did not drift in 69 s but broke on a pause.
---

## Goal

Synthesize a music-box voice with the Web Audio API and drive the visuals from `AudioContext.currentTime` as the single clock, then measure the offset between a scheduled note and the frame that shows it.

## How to run

Needs the shared certificate from `./lab setup` (`infra/certs/`). No backend, no database.

```sh
cd experiments/0002-audio-clock-sync/frontend
pnpm install
pnpm dev          # https://localhost:30002/
```

Press **Start** (an `AudioContext` needs a user gesture). The volume slider starts low.

- *visual clock* chooses what drives the lights: three audio-clock variants and two naive ones.
- *lookahead* and *timer* change the scheduler while it runs.
- The HUD shows the latency values, scheduler counters, naive drift and the note-to-frame offsets. `window.lab.snapshot()` returns the same numbers.
- Switch to another tab for a while and come back: the log at the bottom records what happened while hidden.

Checks: `pnpm build` (type-check + build) and `pnpm lint`.

## Conclusion

Measured on a MacBook Air M2, Chrome 158, 60 Hz display, 48 kHz output. Details and tables are in `NOTES.md`.

- **Note-to-frame offset in audio-clock mode: within about one frame in absolute value, at rAF callback time.** The offset is the estimated audible time (extrapolated `getOutputTimestamp()`), read in the rAF callback of the first frame that draws a note, minus the note's scheduled time. When that frame actually reaches the screen (presentation and display delay) was not measured.
  - Lights driven by `currentTime − outputLatency`: mean 4.24 ms, −6.33 … 16.75 ms, n = 187 (69 s). The range spans 23 ms; each single value is within about one frame (max 16.75 ms vs. a 16.67 ms frame).
  - Lights driven by `getOutputTimestamp()`: mean 8.52 ms, 1.93 … 14.93 ms, n = 32 (12 s). This is the clock compared against itself, so 0 … one frame holds by construction; it shows the frame quantisation, it is not independent evidence of sync.
  - Lights driven by uncompensated `currentTime`: mean −27.90 ms, −36.24 … −18.41 ms, n = 32 (12 s) — the lights fire 1–2 frames before the estimated audible time.
- **The value to compensate is `outputLatency`: 32.00 ms here.** `baseLatency` was 5.33 ms (one 256-frame buffer). `getOutputTimestamp()` trails `currentTime` by 36.0 ms on average, i.e. `outputLatency` plus about 4 ms, so the two methods agree to within one render buffer.
- **`getOutputTimestamp()` extrapolated with `performance.now()` is the better clock for animation.** Read once per frame against `performance.now()`, `currentTime` (which moves in 5.33 ms steps) scattered over a 5.4 ms range (sd 1.5 ms over 180 frames); the extrapolated timestamp over 0.27 ms (sd 0.06 ms). `outputLatency` reads 0 for the first frames after start.
- **The naive clocks did not drift in the one foreground run: 69 s, 60 Hz display, no dropped frames.** Accumulated rAF deltas −0.58 ms, frame counter +0.22 ms — below the resolution of the setup. That says nothing about other conditions: a frame counter assumes 60 Hz and loses 16.7 ms per dropped frame (not measured here). What was observed is a pause: after 16.4 s in a background tab both were 16.4 s behind; the rAF-delta sum recovered in one frame, the frame counter never did.
- **Background tab: the picture stops, the music does not.** rAF halts completely. In the one 16.4 s sample taken, the main-thread 25 ms timer of the (audible) tab was not throttled: largest gap 27 ms, no note dropped with a 100 ms lookahead.
- **Lookahead:** it has to exceed the worst timer gap (25 ms tick, foreground). 100 ms: 0 of 186 notes dropped, worst gap 34.9 ms. 50 ms: 0 of 36 dropped, but that ~13 s sample only saw a worst gap of 30.6 ms. 25 ms: 5 of 35 dropped, worst gap 71.0 ms. Other runs showed gaps of 71.0 ms (main thread) and 56.4 ms (Worker), which a 50 ms lookahead would not have survived. 100 ms cleared every gap observed.

Limits: all of this compares software clocks, sampled in the rAF callback. Display latency and the accuracy of `outputLatency` were not checked against a microphone or camera. The review fixes made after the measurements (offset statistics cleared on a mode change, no re-firing or catching up after a clock jump, hidden-gap accounting and its log line) have only been compiled and linted, not run in a browser. The timbre was not judged by ear. A silent or long-hidden background tab (where Chrome is expected to throttle timers to 1 s) was not measured.

## Status

Done. Open ends are listed under "Not verified" and "Open questions" in `NOTES.md`.
