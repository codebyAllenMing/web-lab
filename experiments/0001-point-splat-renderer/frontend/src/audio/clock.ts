// Copied from experiment 0002 (audio-clock-sync) and trimmed. No imports across experiments.

export interface ClockReading {
	/** AudioContext.currentTime: the start of the block the audio thread renders next. */
	currentTime: number;
	outputLatency: number;
	/** Estimate of the context time leaving the speaker now: currentTime - outputLatency. */
	viaLatency: number;
	/** Same estimate from getOutputTimestamp(), extrapolated to performance.now(). Smoother. */
	viaTimestamp: number;
}

export function readAudioClock(ctx: AudioContext): ClockReading {
	const currentTime = ctx.currentTime;
	const outputLatency = ctx.outputLatency ?? 0;
	const ts = ctx.getOutputTimestamp();
	const viaTimestamp =
		ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.performanceTime > 0
			? ts.contextTime + (performance.now() - ts.performanceTime) / 1000
			: currentTime;
	return { currentTime, outputLatency, viaLatency: currentTime - outputLatency, viaTimestamp };
}
