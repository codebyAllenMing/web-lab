// The 88 bulbs (a core and a halo each) and the spark that runs along the string lighting them.
// Brightness per bulb comes straight from show.bulb[i], i.e. from the timetable.

import { BULBS } from "@/score/timetable";
import { STRING_BULBS, stringPoint } from "@/scene/string";
import { type ParticleSystem, put } from "@/scene/particles/types";

const TRAIL = 7;
const p = new Float32Array(3);

export function createBulbs(): ParticleSystem {
	return {
		name: "bulbs",
		count: BULBS * 2 + TRAIL + 1,
		write(out, at, show) {
			let i = at;
			for (let j = 0; j < BULBS; j++) {
				const { pos, color } = STRING_BULBS[j];
				// Bright enough to bloom, not so bright that the tone map bleaches every colour to white.
				const core = 1.9 * show.bulb[j];
				const halo = 0.17 * show.bulb[j];
				put(out, i++, pos[0], pos[1], pos[2], color[0] * core, color[1] * core, color[2] * core, 0.042);
				put(out, i++, pos[0], pos[1], pos[2], color[0] * halo, color[1] * halo, color[2] * halo, 0.17);
			}
			// Runner: a white-hot head with a fading tail behind it, and a soft halo.
			const g = show.runnerGlow;
			for (let k = 0; k < TRAIL; k++) {
				stringPoint(show.runner - k * 0.45, p);
				const e = (g * 3.2) / (1 + k * k * 0.6);
				put(out, i++, p[0], p[1], p[2], e, e * 0.85, e * 0.55, 0.04 - 0.003 * k);
			}
			stringPoint(show.runner, p);
			put(out, i++, p[0], p[1], p[2], 0.3 * g, 0.24 * g, 0.14 * g, 0.3);
		},
	};
}
