// Everything the page can know about "what time is it on the audio clock".

export interface ClockReading {
	/** AudioContext.currentTime: the start of the block the audio thread renders next. */
	currentTime: number;
	baseLatency: number;
	outputLatency: number;
	/** Estimate of the context time leaving the speaker now: currentTime - outputLatency. */
	viaLatency: number;
	/**
	 * Same estimate from getOutputTimestamp(): the (contextTime, performanceTime) pair,
	 * extrapolated to performance.now().
	 */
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
	return {
		currentTime,
		baseLatency: ctx.baseLatency,
		outputLatency,
		viaLatency: currentTime - outputLatency,
		viaTimestamp,
	};
}
