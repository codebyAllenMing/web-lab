// Lookahead scheduler ("a tale of two clocks").
//
// A coarse JS timer wakes up every TICK_MS and hands every note that starts within
// the next `lookaheadMs` to the audio thread with an exact start time. The timer may
// jitter; the notes do not, as long as the jitter stays below the lookahead.

import { playMusicBoxNote } from "./voice.ts";
import { noteToFrequency, secondsPerBeat, type Score } from "./score.ts";

export type TimerSource = "main" | "worker";

export const TICK_MS = 25;

export interface SchedulerStats {
	scheduled: number;
	/** Notes whose start time had already passed when the timer finally fired. */
	dropped: number;
	/** Smallest (start time - currentTime) seen at scheduling time, ms. */
	minLeadMs: number;
	lastTickGapMs: number;
	maxTickGapVisibleMs: number;
	maxTickGapHiddenMs: number;
}

const emptyStats = (): SchedulerStats => ({
	scheduled: 0,
	dropped: 0,
	minLeadMs: Infinity,
	lastTickGapMs: 0,
	maxTickGapVisibleMs: 0,
	maxTickGapHiddenMs: 0,
});

export class Scheduler {
	lookaheadMs = 100;
	stats = emptyStats();
	/** Called at the end of the first tick that runs after the tab came back to the foreground. */
	onForegroundTick: (() => void) | undefined;
	/** Audio-clock time of beat 0 of loop 0. */
	readonly startTime: number;

	private readonly frequencies: number[];
	private loop = 0;
	private index = 0;
	private lastTickAt = 0;
	/** True if the tab has been hidden at any moment since the previous tick. */
	private hiddenSinceLastTick = false;
	private intervalId: ReturnType<typeof setInterval> | undefined;
	private worker: Worker | undefined;

	private readonly ctx: AudioContext;
	private readonly destination: AudioNode;
	private readonly score: Score;

	constructor(ctx: AudioContext, destination: AudioNode, score: Score, startTime: number) {
		this.ctx = ctx;
		this.destination = destination;
		this.score = score;
		this.startTime = startTime;
		this.frequencies = score.events.map((e) => noteToFrequency(e.note));
	}

	start(source: TimerSource): void {
		this.stopTimer();
		this.lastTickAt = performance.now();
		this.hiddenSinceLastTick = document.hidden;
		if (source === "worker") {
			this.worker = new Worker(new URL("./tickWorker.ts", import.meta.url), { type: "module" });
			this.worker.onmessage = this.tick;
			this.worker.postMessage({ intervalMs: TICK_MS });
		} else {
			this.intervalId = setInterval(this.tick, TICK_MS);
		}
		this.tick();
	}

	stop(): void {
		this.stopTimer();
	}

	/**
	 * Tell the scheduler the tab was just hidden. Sampling document.hidden at tick time is
	 * not enough: with a throttled timer the tab can be hidden and shown again between two ticks.
	 */
	markHidden(): void {
		this.hiddenSinceLastTick = true;
	}

	resetStats(): void {
		this.stats = emptyStats();
	}

	private stopTimer(): void {
		if (this.intervalId !== undefined) clearInterval(this.intervalId);
		this.intervalId = undefined;
		this.worker?.terminate();
		this.worker = undefined;
	}

	private tick = (): void => {
		const wall = performance.now();
		const gap = wall - this.lastTickAt;
		this.lastTickAt = wall;
		const s = this.stats;
		s.lastTickGapMs = gap;
		// A gap belongs to the hidden period if the tab was hidden at either end of it;
		// otherwise the long gap that ends with the first tick back in the foreground is missed.
		const back = this.hiddenSinceLastTick && !document.hidden;
		const hidden = document.hidden || this.hiddenSinceLastTick;
		this.hiddenSinceLastTick = document.hidden;
		if (hidden) s.maxTickGapHiddenMs = Math.max(s.maxTickGapHiddenMs, gap);
		else s.maxTickGapVisibleMs = Math.max(s.maxTickGapVisibleMs, gap);

		const { events, loopBeats } = this.score;
		const spb = secondsPerBeat(this.score);
		const now = this.ctx.currentTime;
		const horizon = now + this.lookaheadMs / 1000;
		for (;;) {
			// Always computed from the absolute beat, never accumulated, so loops cannot creep.
			const when = this.startTime + (this.loop * loopBeats + events[this.index].beat) * spb;
			if (when >= horizon) break;
			if (when < now) {
				// Too late. Playing it now would put it audibly (and visibly) off the grid,
				// and after a long stall it would fire a burst of notes. Drop and count.
				s.dropped++;
			} else {
				playMusicBoxNote(this.ctx, this.destination, this.frequencies[this.index], when);
				s.scheduled++;
				s.minLeadMs = Math.min(s.minLeadMs, (when - now) * 1000);
			}
			if (++this.index === events.length) {
				this.index = 0;
				this.loop++;
			}
		}
		// Only now are the gap that spanned the return, and any notes it cost, in the stats.
		if (back) this.onForegroundTick?.();
	};
}
