// A handful of large soft glows and tiny fixed lights: the star's halo, the fire's bloom on the
// air in front of the firebox, the moon and stars in the sky, the lit windows of the house.

import { TAU } from "@/renderer/math";
import { FIRE_LIGHT, STAR } from "@/scene/layout";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";
import { perLoop } from "@/score/score";

const SKY_STARS = 22;
const S = 4;

export function createGlows(): ParticleSystem {
	const seeds = makeSeeds(SKY_STARS, S, 606);
	return {
		name: "glows",
		count: 4 + 2 + 3 + SKY_STARS,
		write(out, at, show) {
			let i = at;
			const st = show.star;
			put(out, i++, STAR[0], STAR[1], STAR[2] + 0.03, 1.6 * st, 1.25 * st, 0.6 * st, 0.11);
			put(out, i++, STAR[0], STAR[1], STAR[2] + 0.03, 0.16 * st, 0.12 * st, 0.05 * st, 0.5);
			const f = show.fire;
			put(out, i++, FIRE_LIGHT[0], FIRE_LIGHT[1] - 0.05, FIRE_LIGHT[2], 0.09 * f, 0.038 * f, 0.01 * f, 0.6);
			put(out, i++, FIRE_LIGHT[0], FIRE_LIGHT[1], FIRE_LIGHT[2] + 0.2, 0.045 * f, 0.02 * f, 0.006 * f, 1.6);
			// Moon: disc and halo, upper left pane.
			put(out, i++, -0.75, 2.55, -9.5, 0.95, 1.0, 1.0, 0.2);
			put(out, i++, -0.75, 2.55, -9.5, 0.035, 0.05, 0.08, 1.1);
			// House windows, with a slow flicker as if a fire burned there too.
			for (let j = 0; j < 3; j++) {
				const w = 0.75 + 0.25 * Math.sin(TAU * (show.phase * perLoop(5 + j * 2) + j * 0.3));
				put(out, i++, 0.85 + 0.3 * j, 0.12 + (j === 1 ? 0.06 : 0), -8.45, 1.1 * w, 0.62 * w, 0.2 * w, 0.075);
			}
			for (let j = 0, s = 0; j < SKY_STARS; j++, s += S) {
				const tw = 0.6 + 0.4 * Math.sin(TAU * (show.phase * perLoop(6 + Math.floor(seeds[s + 2] * 9)) + seeds[s + 3]));
				const e = 0.5 * tw * (0.3 + 0.7 * seeds[s + 2]);
				put(out, i++, -1.5 + 3.5 * seeds[s], 1.1 + 2.0 * seeds[s + 1], -9.8, e * 0.85, e * 0.92, e, 0.03);
			}
		},
	};
}
