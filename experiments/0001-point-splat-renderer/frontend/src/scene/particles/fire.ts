// Flames: a handful of tongues, each a ribbon of particles whose centre line carries a wave
// that travels from the base to the tip. The particles of one tongue share that line, so the
// eye reads a licking shape instead of a cloud of independent sparks.
// The wave is not a sine: each tongue reads its own smooth random curve (1D value noise),
// so the swing never settles into a visible rhythm. The curve is periodic, and the distance
// it travels in one loop is a whole number of its periods, so the loop still closes.
// White-yellow at the base, red at the tip. Height and brightness follow the fire envelope
// from the timetable.

import { fract, mulberry32, smoothstep } from "@/renderer/math";
import { perLoop } from "@/score/score";
import { FIRE } from "@/scene/layout";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";

const S = 5;

const TONGUES = 7;
/** Width of the bed of logs the tongues stand on. */
const BED = 0.6;
/** Share of the particles kept low over the logs so the tongues grow out of one glowing base. */
const BASE_SHARE = 0.18;
/** Sideways swing of a tongue's tip, in metres. */
const WAVE = 0.17;

/** Lattice cells in one period of a noise curve. */
const PERIOD = 16;

/** A periodic random curve: PERIOD lattice values in [-1, 1]. */
function makeCurve(rand: () => number): Float32Array {
	const c = new Float32Array(PERIOD);
	for (let i = 0; i < PERIOD; i++) c[i] = rand() * 2 - 1;
	return c;
}

/** Smooth value noise along a curve, in [-1, 1], periodic in `u` with period PERIOD. */
function noise(curve: Float32Array, u: number): number {
	const i = Math.floor(u);
	const f = u - i;
	const a = curve[((i % PERIOD) + PERIOD) % PERIOD];
	const b = curve[(((i + 1) % PERIOD) + PERIOD) % PERIOD];
	return a + (b - a) * f * f * (3 - 2 * f);
}

/** Lattice cells travelled per loop: a whole number of periods, close to `per30s` cells in 30 s. */
function travel(per30s: number): number {
	return PERIOD * Math.max(1, Math.round(perLoop(per30s) / PERIOD));
}

interface Tongue {
	x: number;
	z: number;
	height: number;
	halfWidth: number;
	/** Noise curves: the primary swing, a faster ripple, and the height flicker. */
	swingCurve: Float32Array;
	rippleCurve: Float32Array;
	flickerCurve: Float32Array;
	/** Lattice cells each curve travels in one loop. */
	swing: number;
	ripple: number;
	flicker: number;
	/** Lattice cells spanned by the length of the tongue. */
	k0: number;
	k1: number;
}

function makeTongues(): Tongue[] {
	const rand = mulberry32(977);
	const out: Tongue[] = [];
	for (let i = 0; i < TONGUES; i++) {
		const u = (i + 0.5) / TONGUES - 0.5; // -0.5 .. 0.5 across the bed
		const centre = 1 - Math.abs(u) * 2; // 1 in the middle, 0 at the edges
		out.push({
			x: u * BED + (rand() - 0.5) * 0.05,
			z: (rand() - 0.5) * 0.14,
			height: 0.3 + 0.36 * centre + 0.12 * rand(),
			halfWidth: 0.05 + 0.025 * centre + 0.015 * rand(),
			swingCurve: makeCurve(rand),
			rippleCurve: makeCurve(rand),
			flickerCurve: makeCurve(rand),
			swing: travel(70 + rand() * 40), // 2.3 .. 3.7 cells a second
			ripple: travel(170 + rand() * 80),
			flicker: travel(90 + rand() * 60),
			k0: 1.6 + 0.8 * rand(),
			k1: 3.6 + 1.4 * rand(),
		});
	}
	return out;
}

export function createFire(scale: number): ParticleSystem {
	const count = Math.round(700 * scale);
	const seeds = makeSeeds(count, S, 101);
	const tongues = makeTongues();
	const heights = new Float32Array(TONGUES);
	return {
		name: "fire",
		count,
		write(out, at, show) {
			// Additive brightness grows with the particle count, so intensity is divided by the scale.
			const k = (0.15 * show.fire) / scale;
			const reach = 0.3 + 0.7 * show.fireEnv;
			const phase = show.phase;
			// Each tongue stretches and shrinks on its own beat.
			for (let i = 0; i < TONGUES; i++) {
				const tg = tongues[i];
				const f = 0.5 + 0.5 * noise(tg.flickerCurve, phase * tg.flicker);
				heights[i] = tg.height * reach * (0.62 + 0.38 * f);
			}
			for (let j = 0, s = 0; j < count; j++, s += S) {
				const cycles = perLoop(28 + Math.floor(seeds[s] * 30)); // lifetime 1.07 s .. 0.52 s
				const age = fract(phase * cycles + seeds[s + 1]);
				const heat = 1 - age;
				const across = seeds[s + 2] - 0.5; // position across the ribbon, -0.5 .. 0.5
				let x: number;
				let y: number;
				let z: number;
				let core = 1;
				if (seeds[s + 4] < BASE_SHARE) {
					// Low, wide base over the logs.
					x = FIRE[0] + across * BED * (1 - 0.4 * age);
					y = FIRE[1] + 0.1 * age * reach;
					z = FIRE[2] + (seeds[s + 3] - 0.5) * 0.2;
				} else {
					const i = Math.min(TONGUES - 1, Math.floor(((seeds[s + 4] - BASE_SHARE) / (1 - BASE_SHARE)) * TONGUES));
					const tg = tongues[i];
					// The curve runs up the tongue (phase term subtracted) and grows toward the tip,
					// which is what makes the tip whip while the base stays put.
					const grow = age * Math.sqrt(age);
					const wave =
						WAVE * grow * noise(tg.swingCurve, tg.k0 * age - phase * tg.swing) +
						0.5 * WAVE * age * noise(tg.rippleCurve, tg.k1 * age - phase * tg.ripple);
					// Ribbon: full width at the base, drawn to a point at the tip.
					const width = tg.halfWidth * 2 * (0.12 + 0.88 * heat ** 0.8);
					x = FIRE[0] + tg.x + wave + across * width;
					y = FIRE[1] + heights[i] * age;
					z = FIRE[2] + tg.z + 0.5 * wave + (seeds[s + 3] - 0.5) * 0.06 * heat;
					core = 1 - 1.2 * across * across; // brighter along the centre line
				}
				const e = k * core * heat * smoothstep(0, 0.08, age);
				put(out, at + j, x, y, z, e, e * (0.22 + 0.62 * heat * heat), e * (0.03 + 0.3 * heat ** 4), 0.04 + 0.03 * heat);
			}
		},
	};
}
