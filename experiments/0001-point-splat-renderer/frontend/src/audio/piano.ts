// Piano-like voice: additive synthesis with Web Audio nodes only, no samples.
//
// What makes it read as a piano rather than a music box (voice.ts):
//   - a harmonic series (1, 2, 3, ...) instead of a bar's inharmonic modes, stretched slightly
//     sharp the way stiff strings are: f_n = n * f * sqrt(1 + B * n^2)
//   - two-stage decay: a quick drop right after the hammer, then a long tail
//   - upper partials die faster than the fundamental, so the tone darkens as it rings
//   - the lowest partials are doubled with a slightly detuned copy (two strings per note),
//     which gives the slow shimmer of a real unison
//   - a few milliseconds of filtered noise for the hammer
// It is an approximation: no soundboard, no sympathetic resonance, no pedal.
//
// Voiced soft on purpose (a felt-piano / lullaby sound rather than a bright upright): weak upper
// harmonics, a slow attack, almost no hammer noise, a long ring. `velocity` makes a note both
// quieter and darker, the way a piano key played gently is.

/** Relative level of harmonics 1, 2, 3, ... */
const HARMONICS = [1.0, 0.3, 0.13, 0.06, 0.03, 0.015];
/** String stiffness. 0 = perfectly harmonic. */
const INHARMONICITY = 0.0004;
/** Harmonics up to this number get a second, detuned string. */
const DOUBLED = 3;
const DETUNE_CENTS = 2.5;

const ATTACK = 0.014;
/** Seconds the fundamental of middle C (261.6 Hz) rings; higher notes are shorter. */
const RING_C4 = 5.0;
/** Level left after the quick drop, and how long that drop takes for the fundamental. */
const DROP_TO = 0.55;
const DROP_TIME = 0.4;
const FLOOR = 0.0001; // exponential ramps cannot reach 0
/** Overall level, so a chord of full notes stays clear of clipping. */
const LEVEL = 0.5;
const HAMMER_LEVEL = 0.012;
const HAMMER_SECONDS = 0.03;

const noiseByContext = new WeakMap<BaseAudioContext, AudioBuffer>();

function hammerNoise(ctx: BaseAudioContext): AudioBuffer {
	let buffer = noiseByContext.get(ctx);
	if (!buffer) {
		const n = Math.ceil(ctx.sampleRate * HAMMER_SECONDS);
		buffer = ctx.createBuffer(1, n, ctx.sampleRate);
		const data = buffer.getChannelData(0);
		// Fixed pseudo-random sequence: every note gets the same thump.
		let seed = 12345;
		for (let i = 0; i < n; i++) {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			data[i] = (seed / 0x80000000 - 1) * (1 - i / n) ** 2;
		}
		noiseByContext.set(ctx, buffer);
	}
	return buffer;
}

function string(
	ctx: BaseAudioContext,
	destination: AudioNode,
	frequency: number,
	peak: number,
	drop: number,
	ring: number,
	when: number,
): void {
	const osc = ctx.createOscillator();
	const env = ctx.createGain();
	osc.type = "sine";
	osc.frequency.value = frequency;
	env.gain.setValueAtTime(0, when);
	env.gain.linearRampToValueAtTime(peak, when + ATTACK);
	env.gain.exponentialRampToValueAtTime(Math.max(FLOOR, peak * DROP_TO), when + ATTACK + drop);
	env.gain.exponentialRampToValueAtTime(FLOOR, when + ATTACK + ring);
	osc.connect(env).connect(destination);
	osc.start(when);
	osc.stop(when + ATTACK + ring + 0.02);
}

/** `velocity` 0..1: how hard the key is struck. */
export function playPianoNote(
	ctx: BaseAudioContext,
	destination: AudioNode,
	frequency: number,
	when: number,
	velocity = 1,
): void {
	const ringScale = Math.sqrt(261.6 / frequency);
	const detune = 2 ** (DETUNE_CENTS / 1200);
	for (let i = 0; i < HARMONICS.length; i++) {
		const n = i + 1;
		const f = n * frequency * Math.sqrt(1 + INHARMONICITY * n * n);
		if (f > ctx.sampleRate * 0.45) break; // would alias
		// Higher partials: shorter ring, quicker drop.
		const faster = 1 + 0.45 * i;
		const ring = Math.max(0.25, (RING_C4 * ringScale) / faster);
		const drop = Math.min(ring * 0.5, DROP_TIME / faster);
		// A soft strike loses its upper harmonics faster than its fundamental.
		const peak = LEVEL * HARMONICS[i] * velocity ** (1 + 0.6 * i);
		if (n <= DOUBLED) {
			string(ctx, destination, f, peak * 0.6, drop, ring, when);
			string(ctx, destination, f * detune, peak * 0.4, drop, ring * 0.9, when);
		} else {
			string(ctx, destination, f, peak, drop, ring, when);
		}
	}

	const noise = ctx.createBufferSource();
	noise.buffer = hammerNoise(ctx);
	const band = ctx.createBiquadFilter();
	band.type = "bandpass";
	band.frequency.value = Math.min(6000, frequency * 4);
	band.Q.value = 0.8;
	const level = ctx.createGain();
	level.gain.value = HAMMER_LEVEL * velocity * velocity;
	noise.connect(band).connect(level).connect(destination);
	noise.start(when);
}
