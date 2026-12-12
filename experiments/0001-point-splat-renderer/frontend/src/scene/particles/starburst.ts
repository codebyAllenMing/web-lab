// The firework at the tree top when the star lights: a round burst, sparks thrown out evenly in
// every direction of a disc that faces the camera, slowed by drag and sagging only slightly, each
// drawn as a short streak. The disc is tilted a little towards the camera so the lower half
// passes in front of the tree. The star sits just under the top of the frame, so the sparks
// thrown straight up leave the picture.
// Position is a closed form of (t - star cue), so the burst can be scrubbed like anything else.

import { TAU } from "@/renderer/math";
import { STAR } from "@/scene/layout";
import { type ParticleSystem, makeSeeds, put } from "@/scene/particles/types";

const S = 6;
const SPARKS = 56;
/** Samples per spark, laid out back along its path so it reads as a streak. */
const TRAIL = 4;
const TRAIL_STEP = 0.04;
/** How far a spark gets (metres) and how quickly it gets there (1 / seconds). */
const REACH = 0.8;
const DRAG = 3.0;
const GRAVITY = 0.3;
const BRIGHTNESS = 7;

/** Warm gold, white, red, green: tints that match the tree's decorations. */
const TINTS = [
	[1.0, 0.72, 0.25],
	[1.0, 0.95, 0.8],
	[1.0, 0.3, 0.22],
	[0.45, 1.0, 0.45],
];

export function createStarburst(): ParticleSystem {
	const seeds = makeSeeds(SPARKS, S, 808);
	return {
		name: "starburst",
		count: SPARKS * TRAIL,
		write(out, at, show) {
			const tau = show.starAge;
			let i = at;
			for (let j = 0, s = 0; j < SPARKS; j++, s += S) {
				const life = 1.0 + 0.8 * seeds[s];
				// Evenly spaced around the circle, with a little jitter so it is not a perfect wheel.
				const az = (TAU * (j + 0.7 * (seeds[s + 1] - 0.5))) / SPARKS;
				const dx = Math.cos(az);
				const dy = Math.sin(az);
				const dz = 0.2 + 0.25 * seeds[s + 2];
				// Two rings: every other spark stops short.
				const reach = REACH * (j % 2 === 0 ? 0.85 + 0.15 * seeds[s + 3] : 0.45 + 0.2 * seeds[s + 3]);
				const tint = TINTS[Math.floor(seeds[s + 4] * TINTS.length)];
				for (let k = 0; k < TRAIL; k++, i++) {
					const age = tau - k * TRAIL_STEP;
					if (age < 0 || age > life) {
						put(out, i, STAR[0], STAR[1], STAR[2], 0, 0, 0, 0.012);
						continue;
					}
					const d = reach * (1 - Math.exp(-DRAG * age));
					const cool = 1 - age / life;
					// Glitter as it dies: the last third flickers.
					const glitter = cool < 0.35 ? 0.55 + 0.45 * Math.sin(TAU * (age * 9 + seeds[s + 5])) : 1;
					const e = (BRIGHTNESS * cool * cool * glitter) / (1 + k * 1.3);
					put(
						out,
						i,
						STAR[0] + dx * d,
						STAR[1] + dy * d - 0.5 * GRAVITY * age * age,
						STAR[2] + dz * d,
						e * tint[0],
						e * tint[1],
						e * tint[2],
						k === 0 ? 0.03 : 0.018,
					);
				}
			}
		},
	};
}
