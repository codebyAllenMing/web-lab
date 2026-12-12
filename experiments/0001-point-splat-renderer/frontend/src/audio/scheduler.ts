// Lookahead scheduler ("a tale of two clocks"), copied from experiment 0002 and adapted:
// events carry their onset in seconds (the score has a ritardando, so beat * secondsPerBeat
// no longer works), and the statistics kept for 0002's measurements are reduced to two counters.
//
// A coarse timer in a Worker wakes up every TICK_MS and hands every note that starts within the
// next LOOKAHEAD_MS to the audio thread with an exact start time. The timer may jitter; the
// notes do not, as long as the jitter stays below the lookahead.
//
// The Worker only supplies the timer: tick() itself runs on the main thread. A main-thread
// stall longer than the lookahead therefore still drops notes. The lookahead is generous
// (start times are exact whatever its size; it only costs memory for nodes created early).

import type { ScoreNote } from "@/score/score";
import { playPianoNote } from "@/audio/piano";
import { playMusicBoxNote } from "@/audio/voice";

/** The instrument. Swap to `playMusicBoxNote` for the music box of the first version. */
const INSTRUMENT: "piano" | "music-box" = "piano";
const playNote = (INSTRUMENT as string) === "piano" ? playPianoNote : playMusicBoxNote;
/** Octaves added to every note when it is played (the score and the status line are unchanged). -1 = an octave lower. */
const OCTAVE_SHIFT = 0;

/**
 * How the notes are played, as opposed to what the score says. None of this moves the timetable:
 * the picture still follows the written times, and the offsets here are too small to see.
 */
/** Strike strength 0..1 for short (half-beat), one-beat and long notes, and the swell over the whole tune. */
const VELOCITY_SHORT = 0.62;
const VELOCITY_BEAT = 0.78;
const VELOCITY_LONG = 0.95;
const SWELL = 0.12;
/** Each note is this late at most (seconds, fixed per note): takes the machine edge off the timing. */
const LOOSENESS = 0.018;
/** Notes of a chord are spread upwards by this much each (seconds), like a rolled chord. */
const ROLL = 0.03;

function velocityOf(note: ScoreNote, index: number, count: number): number {
	const base = note.span < 1 ? VELOCITY_SHORT : note.span < 2 ? VELOCITY_BEAT : VELOCITY_LONG;
	// One gentle rise and fall over the whole tune.
	return Math.min(1, base * (1 - SWELL + 2 * SWELL * Math.sin((Math.PI * index) / count)));
}

function latenessOf(index: number): number {
	const x = Math.sin(index * 12.9898) * 43758.5453;
	return LOOSENESS * (x - Math.floor(x));
}

const TICK_MS = 25;
const LOOKAHEAD_MS = 400;

export class Scheduler {
	scheduled = 0;
	/** Notes whose start time had already passed when the timer finally fired. */
	dropped = 0;

	private loop = 0;
	private index = 0;
	/** Set by stop(): a tick message already queued when the Worker is terminated must do nothing. */
	private stopped = true;
	private worker: Worker | undefined;

	private readonly ctx: AudioContext;
	private readonly destination: AudioNode;
	private readonly notes: ScoreNote[];
	private readonly loopSeconds: number;
	/** Audio-clock time of second 0 of loop 0. */
	private readonly startTime: number;

	constructor(ctx: AudioContext, destination: AudioNode, notes: ScoreNote[], loopSeconds: number, startTime: number) {
		this.ctx = ctx;
		this.destination = destination;
		this.notes = notes;
		this.loopSeconds = loopSeconds;
		this.startTime = startTime;
	}

	start(): void {
		this.stop();
		if (this.notes.length === 0) return;
		this.stopped = false;
		this.worker = new Worker(new URL("./tickWorker.ts", import.meta.url), { type: "module" });
		this.worker.onmessage = this.tick;
		this.worker.postMessage({ intervalMs: TICK_MS });
		this.tick();
	}

	stop(): void {
		this.stopped = true;
		this.worker?.terminate();
		this.worker = undefined;
	}

	private tick = (): void => {
		if (this.stopped) return;
		const now = this.ctx.currentTime;
		const horizon = now + LOOKAHEAD_MS / 1000;
		for (;;) {
			const note = this.notes[this.index];
			// Always computed from the loop number, never accumulated, so loops cannot creep.
			const when = this.startTime + this.loop * this.loopSeconds + note.time;
			if (when >= horizon) break;
			if (when < now) {
				// Too late: playing it now would put it off the grid. Drop and count.
				this.dropped++;
			} else {
				const velocity = velocityOf(note, this.index, this.notes.length);
				const late = latenessOf(this.index);
				const pitches = [...note.frequencies].sort((a, b) => a - b);
				pitches.forEach((f, k) => {
					playNote(this.ctx, this.destination, f * 2 ** OCTAVE_SHIFT, when + late + k * ROLL, velocity);
				});
				this.scheduled++;
			}
			if (++this.index === this.notes.length) {
				this.index = 0;
				this.loop++;
			}
		}
	};
}
