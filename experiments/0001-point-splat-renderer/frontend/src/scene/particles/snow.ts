// Snow falling outside. It is only seen through the window because emissive points are depth
// tested against the opaque wall. Each flake completes an integer number of falls per loop.

import { TAU, fract } from "@/renderer/math";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";
import { perLoop } from "@/score/score";

const S = 6;

export function createSnow(scale: number): ParticleSystem {
	const count = Math.round(420 * scale);
	const seeds = makeSeeds(count, S, 404);
	return {
		name: "snow",
		count,
		write(out, at, show) {
			const k = 1 / scale;
			for (let j = 0, s = 0; j < count; j++, s += S) {
				const cycles = perLoop(3 + Math.floor(seeds[s] * 5)); // one fall takes 10 s .. 4.3 s
				const age = fract(show.phase * cycles + seeds[s + 1]);
				const z = -2.25 - 5.2 * seeds[s + 3];
				const drift = 0.14 * Math.sin(TAU * (show.phase * perLoop(4 + Math.floor(seeds[s + 4] * 6)) + seeds[s + 5]));
				const x = -1.9 + 4.3 * seeds[s + 2] + drift + 0.25 * age;
				const y = 3.3 - 3.7 * age;
				const e = k * 1.5 * (0.45 + 0.55 * seeds[s + 5]);
				put(out, at + j, x, y, z, e * 0.72, e * 0.84, e, 0.021);
			}
		},
	};
}
