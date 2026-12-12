// AudioContext + scheduler for the score, and the clock the visuals follow once it runs.

import type { Score } from "@/score/score";
import { readAudioClock } from "@/audio/clock";
import { Scheduler } from "@/audio/scheduler";

const VOLUME = 0.22;
/** Room reverb: how much of it is mixed in, and how long the tail is (seconds). 0 = dry. */
const REVERB_MIX = 0.35;
const REVERB_SECONDS = 2.4;

/** A synthetic impulse response: decaying noise, darker towards the end. Cheap stand-in for a room. */
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
	const n = Math.ceil(ctx.sampleRate * REVERB_SECONDS);
	const buffer = ctx.createBuffer(2, n, ctx.sampleRate);
	for (let c = 0; c < 2; c++) {
		const data = buffer.getChannelData(c);
		let seed = 777 + c * 1000;
		let smooth = 0;
		for (let i = 0; i < n; i++) {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			const white = seed / 0x80000000 - 1;
			const x = i / n;
			// One-pole low-pass that closes as the tail goes on.
			const k = 0.5 - 0.42 * x;
			smooth += k * (white - smooth);
			data[i] = smooth * (1 - x) ** 3;
		}
	}
	return buffer;
}
/** Silence before the first note, so the first lookahead window is never late. */
const LEAD_IN = 0.25;

export class AudioPlayer {
	readonly scheduler: Scheduler;
	private readonly ctx: AudioContext;
	private readonly startTime: number;

	/** Must be constructed inside a user gesture, otherwise the context starts suspended. */
	constructor(score: Score) {
		this.ctx = new AudioContext({ latencyHint: "interactive" });
		const master = this.ctx.createGain();
		master.gain.value = VOLUME;
		master.connect(this.ctx.destination);
		if (REVERB_MIX > 0) {
			const room = this.ctx.createConvolver();
			room.buffer = roomImpulse(this.ctx);
			const wet = this.ctx.createGain();
			wet.gain.value = REVERB_MIX;
			master.connect(room).connect(wet).connect(this.ctx.destination);
		}
		this.startTime = this.ctx.currentTime + LEAD_IN;
		this.scheduler = new Scheduler(this.ctx, master, score.notes, score.loopSeconds, this.startTime);
		void this.ctx.resume();
		this.scheduler.start();
	}

	get running(): boolean {
		return this.ctx.state === "running";
	}

	get outputLatency(): number {
		return this.ctx.outputLatency ?? 0;
	}

	/**
	 * Score time being heard right now: currentTime - outputLatency, relative to second 0 of
	 * loop 0. Negative during the lead-in (LEAD_IN plus the output latency). Not wrapped to the loop.
	 */
	time(): number {
		return readAudioClock(this.ctx).viaLatency - this.startTime;
	}

	/** Safe to call more than once. */
	dispose(): void {
		this.scheduler.stop();
		if (this.ctx.state === "closed") return;
		void this.ctx.close();
	}
}
