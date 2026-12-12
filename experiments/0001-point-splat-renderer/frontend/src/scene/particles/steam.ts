// Steam from the mug: three sine ribbons that travel upwards. Steam has no light of its own;
// it is tinted by the moon (cool) and by the fire (warm).

import { TAU, fract, smoothstep } from "@/renderer/math";
import { MUG, TABLE } from "@/scene/layout";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";
import { perLoop } from "@/score/score";

const S = 6;

export function createSteam(scale: number): ParticleSystem {
	const count = Math.round(260 * scale);
	const seeds = makeSeeds(count, S, 505);
	const y0 = TABLE.top + MUG.height;
	return {
		name: "steam",
		count,
		write(out, at, show) {
			const k = 0.2 / scale;
			const warm = 1.6 * show.fire;
			for (let j = 0, s = 0; j < count; j++, s += S) {
				const cycles = perLoop(5 + Math.floor(seeds[s] * 5)); // lifetime about 6 s .. 3.3 s
				const age = fract(show.phase * cycles + seeds[s + 1]);
				const pick = seeds[s + 2] * 3;
				const strand = Math.floor(pick);
				const a0 = TAU * (pick - strand);
				const r0 = 0.05 * Math.sqrt(seeds[s + 3]) * (1 - 0.5 * age);
				const rise = (0.3 + 0.2 * seeds[s + 4]) * Math.pow(age, 0.9);
				const amp = 0.006 + 0.09 * age;
				const x = MUG.x + r0 * Math.cos(a0) + amp * Math.sin(TAU * (rise * 2.6 - show.phase * perLoop(9) + strand * 0.37));
				const z = MUG.z + r0 * Math.sin(a0) + amp * 0.6 * Math.cos(TAU * (rise * 2 - show.phase * perLoop(5) + strand * 0.61));
				const e = k * smoothstep(0, 0.1, age) * (1 - age) ** 2 * (0.6 + 0.8 * seeds[s + 5]);
				put(out, at + j, x, y0 + 0.01 + rise, z, e * (0.22 + warm), e * (0.28 + warm * 0.7), e * (0.36 + warm * 0.4), 0.014 + 0.03 * age);
			}
		},
	};
}
