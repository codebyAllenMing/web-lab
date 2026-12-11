// Glue: AudioContext + scheduler + canvas + measurements. No React in here.

import { readAudioClock, type ClockReading } from "./audio/clock.ts";
import { Scheduler, TICK_MS, type SchedulerStats, type TimerSource } from "./audio/scheduler.ts";
import { score } from "./audio/score.ts";
import { LightsView } from "./visual/lights.ts";

/** Which clock drives the lights. */
export type ClockMode =
	| "output-latency" // currentTime - outputLatency
	| "output-timestamp" // getOutputTimestamp(), extrapolated
	| "raw" // currentTime, no compensation
	| "naive-delta" // sum of rAF timestamp deltas
	| "naive-frames"; // frame counter * 1/60 s

export const CLOCK_MODES: { value: ClockMode; label: string }[] = [
	{ value: "output-latency", label: "audio clock: currentTime − outputLatency" },
	{ value: "output-timestamp", label: "audio clock: getOutputTimestamp()" },
	{ value: "raw", label: "audio clock: currentTime (uncompensated)" },
	{ value: "naive-delta", label: "naive: accumulated rAF deltas" },
	{ value: "naive-frames", label: "naive: frame counter × 1/60 s" },
];

// outputLatency reads 0 and getOutputTimestamp() is not valid for the first few
// frames after the context starts. Measurements begin after this many frames.
const WARMUP_FRAMES = 30;

export class Stat {
	n = 0;
	last = NaN;
	min = Infinity;
	max = -Infinity;
	private sum = 0;

	add(x: number): void {
		this.n++;
		this.last = x;
		this.sum += x;
		if (x < this.min) this.min = x;
		if (x > this.max) this.max = x;
	}

	get mean(): number {
		return this.n ? this.sum / this.n : NaN;
	}

	toJSON() {
		return { n: this.n, last: this.last, mean: this.mean, min: this.min, max: this.max };
	}
}

export type StatView = ReturnType<Stat["toJSON"]>;

export interface Snapshot {
	contextState: string;
	sampleRate: number;
	mode: ClockMode;
	clock: ClockReading;
	lookaheadMs: number;
	tickMs: number;
	timerSource: TimerSource;
	scheduler: SchedulerStats;
	/** Seconds since the measurements were last reset. */
	elapsed: number;
	frameIntervalMs: StatView;
	/** currentTime minus the extrapolated getOutputTimestamp() time, ms. */
	timestampLagMs: StatView;
	/** Per note: (reference audible time at the first frame showing it) - (scheduled time), ms. */
	offsetVsLatencyMs: StatView;
	offsetVsTimestampMs: StatView;
	/**
	 * Naive clocks minus the audio clock, ms. Always tracked, whatever the mode.
	 * The reference is the extrapolated getOutputTimestamp(): currentTime moves in
	 * render-buffer steps, which would put several ms of noise on this number.
	 */
	driftDeltaMs: number;
	driftFramesMs: number;
	/** Visibility and AudioContext state events. */
	log: string[];
}

export class Engine {
	timerSource: TimerSource = "main";

	private readonly ctx: AudioContext;
	private readonly master: GainNode;
	private readonly scheduler: Scheduler;
	private readonly view: LightsView;
	private currentMode: ClockMode = "output-latency";
	/** Do not record the onsets of the next frame: the lights' clock has just been moved. */
	private skipOnsets = false;
	private rafId = 0;
	private lastRafT: number | undefined;
	private last: ClockReading;

	// Naive clocks. Both always run so their drift can be read in any mode.
	private naiveDelta = 0;
	private naiveFrames = 0;
	private anchorAt = 0;
	/** Frames to wait before (re-)anchoring; see WARMUP_FRAMES. */
	private anchorIn = WARMUP_FRAMES;

	private frameInterval = new Stat();
	private timestampLag = new Stat();
	private offsetVsLatency = new Stat();
	private offsetVsTimestamp = new Stat();

	private log: string[] = [];
	private hiddenAt: { wall: number; dropped: number; scheduled: number } | undefined;
	/** Captured when the tab becomes visible; logged by the scheduler's first tick after that. */
	private returned: { hiddenFor: string; driftDelta: string; driftFrames: string } | undefined;

	constructor(canvas: HTMLCanvasElement, volume: number, lookaheadMs: number, timerSource: TimerSource) {
		// Must be called from a user gesture, otherwise the context starts "suspended".
		this.ctx = new AudioContext({ latencyHint: "interactive" });
		this.master = this.ctx.createGain();
		this.master.gain.value = volume;
		this.master.connect(this.ctx.destination);
		this.scheduler = new Scheduler(this.ctx, this.master, score, this.ctx.currentTime + 0.25);
		this.scheduler.lookaheadMs = lookaheadMs;
		this.timerSource = timerSource;
		this.view = new LightsView(canvas, score);
		this.last = readAudioClock(this.ctx);

		this.ctx.onstatechange = () => this.note(`AudioContext state → ${this.ctx.state}`);
		document.addEventListener("visibilitychange", this.onVisibility);
		this.scheduler.onForegroundTick = this.onForegroundTick;
		void this.ctx.resume();
		this.scheduler.start(timerSource);
		this.rafId = requestAnimationFrame(this.frame);
	}

	dispose(): void {
		cancelAnimationFrame(this.rafId);
		document.removeEventListener("visibilitychange", this.onVisibility);
		this.scheduler.stop();
		void this.ctx.close();
	}

	/**
	 * Switch the clock that drives the lights. Clears the offset statistics so they never
	 * mix modes. Deliberately does not re-anchor the naive clocks: their accumulated drift
	 * is exactly what switching to a naive mode is meant to show.
	 */
	setMode(mode: ClockMode): void {
		if (mode === this.currentMode) return;
		this.currentMode = mode;
		this.skipOnsets = true;
		this.offsetVsLatency = new Stat();
		this.offsetVsTimestamp = new Stat();
	}

	/** Read-only on purpose: assigning would bypass setMode(). */
	get mode(): ClockMode {
		return this.currentMode;
	}

	setVolume(v: number): void {
		this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02);
	}

	setLookahead(ms: number): void {
		this.scheduler.lookaheadMs = ms;
	}

	setTimerSource(source: TimerSource): void {
		this.timerSource = source;
		this.scheduler.start(source);
	}

	/** Re-anchor the naive clocks on the audio clock (at the next frame) and clear every statistic. */
	resetStats(): void {
		this.anchorIn = 1;
		this.clearStats();
	}

	private clearStats(): void {
		this.frameInterval = new Stat();
		this.timestampLag = new Stat();
		this.offsetVsLatency = new Stat();
		this.offsetVsTimestamp = new Stat();
		this.scheduler.resetStats();
		// Reset while hidden (from the console): the open hidden period now counts from zero too,
		// otherwise the return log would show negative deltas.
		if (this.hiddenAt) this.hiddenAt.scheduled = this.hiddenAt.dropped = 0;
	}

	snapshot(): Snapshot {
		// Outside rAF (e.g. polled while hidden) the last frame's reading would be stale.
		const clock = document.hidden ? readAudioClock(this.ctx) : this.last;
		return {
			contextState: this.ctx.state,
			sampleRate: this.ctx.sampleRate,
			mode: this.mode,
			clock,
			lookaheadMs: this.scheduler.lookaheadMs,
			tickMs: TICK_MS,
			timerSource: this.timerSource,
			scheduler: { ...this.scheduler.stats },
			elapsed: clock.viaTimestamp - this.anchorAt,
			frameIntervalMs: this.frameInterval.toJSON(),
			timestampLagMs: this.timestampLag.toJSON(),
			offsetVsLatencyMs: this.offsetVsLatency.toJSON(),
			offsetVsTimestampMs: this.offsetVsTimestamp.toJSON(),
			driftDeltaMs: (this.naiveDelta - clock.viaTimestamp) * 1000,
			driftFramesMs: (this.naiveFrames - clock.viaTimestamp) * 1000,
			log: [...this.log],
		};
	}

	private note(text: string): void {
		this.log.push(`[${this.ctx.currentTime.toFixed(2)}s] ${text}`);
		if (this.log.length > 12) this.log.shift();
	}

	private frame = (rafT: number): void => {
		this.rafId = requestAnimationFrame(this.frame);
		const r = readAudioClock(this.ctx);
		this.last = r;

		// A frame after a pause (hidden tab) is not a measurement of steady-state sync.
		let steady = false;
		if (this.lastRafT !== undefined) {
			const dt = rafT - this.lastRafT;
			this.naiveDelta += dt / 1000; // the "obvious" animation clock
			this.naiveFrames += 1 / 60; // the even more naive one
			steady = dt < 100;
			if (steady) this.frameInterval.add(dt);
		}
		this.lastRafT = rafT;

		if (this.anchorIn > 0 && --this.anchorIn === 0) {
			// Both naive clocks start out exactly on the audio clock; from here on they are on their own.
			this.naiveDelta = this.naiveFrames = this.anchorAt = r.viaTimestamp;
			this.clearStats();
			// In a naive mode the lights' clock has just jumped; an audio clock did not move.
			if (this.currentMode === "naive-delta" || this.currentMode === "naive-frames") this.skipOnsets = true;
		}

		const v =
			this.mode === "output-latency"
				? r.viaLatency
				: this.mode === "output-timestamp"
					? r.viaTimestamp
					: this.mode === "raw"
						? r.currentTime
						: this.mode === "naive-delta"
							? this.naiveDelta
							: this.naiveFrames;

		const onsets = this.view.frame(v, this.scheduler.startTime);
		// The first frame after a mode switch or a re-anchor is a transition, not a sync measurement.
		// LightsView already refuses to catch up over more than a beat; this covers smaller steps.
		const record = !this.skipOnsets;
		this.skipOnsets = false;
		if (steady && this.anchorIn === 0 && this.ctx.state === "running") {
			this.timestampLag.add((r.currentTime - r.viaTimestamp) * 1000);
			if (record) {
				for (const o of onsets) {
					this.offsetVsLatency.add((r.viaLatency - o.time) * 1000);
					this.offsetVsTimestamp.add((r.viaTimestamp - o.time) * 1000);
				}
			}
		}
	};

	private readDrift(): { driftDelta: string; driftFrames: string } {
		const r = readAudioClock(this.ctx);
		return {
			driftDelta: ((this.naiveDelta - r.viaTimestamp) * 1000).toFixed(0),
			driftFrames: ((this.naiveFrames - r.viaTimestamp) * 1000).toFixed(0),
		};
	}

	private onVisibility = (): void => {
		if (document.hidden) {
			this.scheduler.markHidden();
			// Hidden again before the return was logged: it is still the same hidden period.
			this.returned = undefined;
			if (!this.hiddenAt) {
				const s = this.scheduler.stats;
				this.hiddenAt = { wall: performance.now(), dropped: s.dropped, scheduled: s.scheduled };
				s.maxTickGapHiddenMs = 0;
				this.note("tab hidden");
			}
		} else if (this.hiddenAt) {
			// Captured here, before the next frame lets the rAF-delta clock catch up.
			this.returned = {
				hiddenFor: ((performance.now() - this.hiddenAt.wall) / 1000).toFixed(1),
				...this.readDrift(),
			};
		}
	};

	/**
	 * The scheduler's first tick back in the foreground has just finished. Only now do its
	 * stats include the timer gap that spanned the return and the notes that gap dropped.
	 */
	private onForegroundTick = (): void => {
		const h = this.hiddenAt;
		if (!h) return;
		// If the tick beat the visibilitychange event, take the readings now instead.
		const ret = this.returned ?? {
			hiddenFor: ((performance.now() - h.wall) / 1000).toFixed(1),
			...this.readDrift(),
		};
		this.hiddenAt = this.returned = undefined;
		const s = this.scheduler.stats;
		this.note(
			`tab visible after ${ret.hiddenFor}s (${this.timerSource} timer, ` +
				`lookahead ${this.scheduler.lookaheadMs}ms): max tick gap ${s.maxTickGapHiddenMs.toFixed(0)}ms, ` +
				`scheduled ${s.scheduled - h.scheduled}, dropped ${s.dropped - h.dropped}, ctx ${this.ctx.state}; ` +
				`naive drift on return: delta ${ret.driftDelta}ms, frames ${ret.driftFrames}ms`,
		);
	};
}
