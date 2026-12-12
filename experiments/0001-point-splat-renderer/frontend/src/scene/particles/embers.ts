// Embers nestled in the logs. They outlast the flames (show.ember decays later than show.fire)
// and never go fully dark, which is what the room looks like at the loop seam.

import { TAU } from "@/renderer/math";
import { FIRE } from "@/scene/layout";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";
import { perLoop } from "@/score/score";

const S = 5;

export function createEmbers(scale: number): ParticleSystem {
	const count = Math.round(110 * scale);
	const seeds = makeSeeds(count, S, 202);
	return {
		name: "embers",
		count,
		write(out, at, show) {
			const k = (0.5 * show.ember) / scale;
			for (let j = 0, s = 0; j < count; j++, s += S) {
				const pulse = 0.55 + 0.45 * Math.sin(TAU * (show.phase * perLoop(4 + Math.floor(seeds[s + 3] * 9)) + seeds[s + 4]));
				const e = k * pulse * (0.4 + 0.6 * seeds[s + 4]);
				put(
					out,
					at + j,
					FIRE[0] + (seeds[s] - 0.5) * 0.66,
					0.11 + 0.14 * seeds[s + 1],
					FIRE[2] + (seeds[s + 2] - 0.5) * 0.26,
					e,
					e * 0.3,
					e * 0.04,
					0.028,
				);
			}
		},
	};
}
