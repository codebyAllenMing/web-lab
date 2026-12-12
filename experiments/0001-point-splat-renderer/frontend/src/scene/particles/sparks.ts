// Sparks. Two kinds in one system:
//   - a few that drift up the flue all the time the fire burns
//   - the burst when the log pops: ballistic, thrown out of the firebox onto the hearth.
//     Position is a closed form of (t - popTime), so the burst can be scrubbed like anything else.

import { TAU, fract } from "@/renderer/math";
import { FIRE, HEARTH } from "@/scene/layout";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";
import { perLoop } from "@/score/score";

const S = 6;
const DRIFTING = 26;
const BURST = 64;
const GRAVITY = 3.2;

export function createSparks(): ParticleSystem {
	const count = DRIFTING + BURST;
	const seeds = makeSeeds(count, S, 303);
	return {
		name: "sparks",
		count,
		write(out, at, show) {
			let s = 0;
			let i = at;
			for (let j = 0; j < DRIFTING; j++, s += S, i++) {
				const age = fract(show.phase * perLoop(17 + Math.floor(seeds[s] * 14)) + seeds[s + 1]);
				const x = FIRE[0] + (seeds[s + 2] - 0.5) * 0.5 + 0.06 * Math.sin(TAU * (age * 2 + seeds[s + 3]));
				const e = show.fireEnv * 0.9 * (1 - age) * (1 - age);
				put(out, i, x, FIRE[1] + 0.1 + 0.62 * age, FIRE[2] + (seeds[s + 4] - 0.5) * 0.15, e, e * 0.5, e * 0.1, 0.014);
			}
			const tau = show.popAge;
			for (let j = 0; j < BURST; j++, s += S, i++) {
				const life = 0.5 + 0.9 * seeds[s];
				if (tau < 0 || tau > life) {
					put(out, i, FIRE[0], FIRE[1], FIRE[2], 0, 0, 0, 0.014);
					continue;
				}
				const x = FIRE[0] + (seeds[s + 1] - 0.5) * 0.2 + (seeds[s + 2] - 0.5) * 1.5 * tau;
				const rise = (0.9 + 1.3 * seeds[s + 3]) * tau - 0.5 * GRAVITY * tau * tau;
				// Lands on the hearth slab and stays there, cooling.
				const y = Math.max(HEARTH.slab.y1 + 0.01, FIRE[1] + 0.08 + rise);
				const z = FIRE[2] + (0.35 + 1.0 * seeds[s + 4]) * tau;
				const cool = 1 - tau / life;
				const e = 4 * cool * cool;
				put(out, i, x, y, z, e, e * (0.35 + 0.4 * cool), e * 0.25 * cool, 0.022);
			}
		},
	};
}
