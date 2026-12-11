// Flames: short-lived particles rising from the logs, white-yellow at the base, red at the tip.
// Height and brightness follow the fire envelope from the timetable.

import { TAU, fract, smoothstep } from "../../renderer/math";
import { FIRE } from "../layout";
import { type ParticleSystem, makeSeeds, put } from "./types";
import { perLoop } from "../../score/score";

const S = 5;

export function createFire(scale: number): ParticleSystem {
	const count = Math.round(700 * scale);
	const seeds = makeSeeds(count, S, 101);
	return {
		name: "fire",
		count,
		write(out, at, show) {
			// Additive brightness grows with the particle count, so intensity is divided by the scale.
			const k = (0.15 * show.fire) / scale;
			const reach = 0.3 + 0.7 * show.fireEnv;
			for (let j = 0, s = 0; j < count; j++, s += S) {
				const cycles = perLoop(28 + Math.floor(seeds[s] * 30)); // lifetime 1.07 s .. 0.52 s
				const age = fract(show.phase * cycles + seeds[s + 1]);
				const taper = 1 - 0.78 * age;
				const sway = 0.035 * Math.sin(TAU * (age * 1.5 + seeds[s + 1] * 7 + show.phase * perLoop(60)));
				const x = FIRE[0] + (seeds[s + 2] - 0.5) * 0.62 * taper + sway * age;
				const y = FIRE[1] + (0.22 + 0.48 * seeds[s + 4]) * age * reach;
				const z = FIRE[2] + (seeds[s + 3] - 0.5) * 0.2 * taper;
				const heat = 1 - age;
				const e = k * heat * smoothstep(0, 0.08, age);
				put(out, at + j, x, y, z, e, e * (0.22 + 0.62 * heat * heat), e * (0.03 + 0.3 * heat ** 4), 0.045 + 0.03 * heat);
			}
		},
	};
}
