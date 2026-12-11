// Copied unchanged from experiment 0002 (audio-clock-sync). No imports across experiments.
// Music-box voice: additive synthesis, Web Audio nodes only.
//
// A music-box tooth is a clamped-free bar. Its transverse modes are not harmonic:
// relative to the fundamental they sit near 6.27x and 17.55x. The fundamental rings
// long; the upper modes are the short metallic "tink" of the pluck.

interface Partial {
	ratio: number;
	gain: number;
	/**
	 * Length in seconds, for A5 (880 Hz), of the exponential ramp from this partial's
	 * peak gain down to FLOOR (0.0001 absolute, i.e. -80 dB only for the gain-1 fundamental).
	 */
	decay: number;
}

const PARTIALS: Partial[] = [
	{ ratio: 1, gain: 1.0, decay: 1.6 },
	{ ratio: 6.27, gain: 0.16, decay: 0.3 },
	{ ratio: 17.55, gain: 0.05, decay: 0.08 },
];

const ATTACK = 0.002;
const FLOOR = 0.0001; // exponential ramps cannot reach 0

export function playMusicBoxNote(ctx: BaseAudioContext, destination: AudioNode, frequency: number, when: number): void {
	// Higher teeth are shorter and die away faster.
	const decayScale = Math.sqrt(880 / frequency);
	for (const p of PARTIALS) {
		const f = frequency * p.ratio;
		if (f > ctx.sampleRate * 0.45) continue; // would alias
		const decay = p.decay * decayScale;
		const osc = ctx.createOscillator();
		const env = ctx.createGain();
		osc.type = "sine";
		osc.frequency.value = f;
		env.gain.setValueAtTime(0, when);
		env.gain.linearRampToValueAtTime(p.gain, when + ATTACK);
		env.gain.exponentialRampToValueAtTime(FLOOR, when + ATTACK + decay);
		osc.connect(env).connect(destination);
		osc.start(when);
		osc.stop(when + ATTACK + decay + 0.02);
	}
}
