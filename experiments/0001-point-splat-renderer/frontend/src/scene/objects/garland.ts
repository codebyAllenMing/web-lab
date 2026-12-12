// Garland of greenery along the front edge of the mantel, with berries and a tail hanging down
// at each end. The first stretch of the light string is wound into it (../string.ts): bulbs are
// additive, so against lit brick they only make a bright pixel paler, and against greenery they
// keep their colour. Unlit, it has to read as a decoration in its own right.

import { type V3, hash2 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { GARLAND_RADIUS, garlandPoint } from "@/scene/string";

const SEGMENTS = 30;
const TAIL = 0.38;

export function buildGarland(b: PointBuilder): void {
	b.object("garland", () => {
		b.density = 2600;
		const green: V3 = [0.07, 0.24, 0.1];
		const berry: V3 = [0.75, 0.06, 0.06];
		const opts = {
			paint: (x: number, y: number) => (hash2(Math.floor(x * 19), Math.floor(y * 19)) > 0.93 ? berry : green),
			tint: (x: number, y: number) => 0.55 + 0.9 * hash2(Math.floor(x * 40), Math.floor(y * 40)),
		};
		// Uneven thickness from segment to segment, so the outline is ragged like fir, not a hose.
		const radius = (i: number) => GARLAND_RADIUS * (0.72 + 0.5 * hash2(i, 7));
		b.part("swags", () => {
			for (let i = 0; i < SEGMENTS; i++) {
				b.tube(garlandPoint(i / SEGMENTS), garlandPoint((i + 1) / SEGMENTS), radius(i), radius(i + 1), green, opts);
			}
		});
		b.part("tails", () => {
			for (const end of [garlandPoint(0), garlandPoint(1)]) {
				const mid: V3 = [end[0], end[1] - TAIL * 0.55, end[2]];
				const tip: V3 = [end[0], end[1] - TAIL, end[2]];
				b.tube(end, mid, GARLAND_RADIUS, GARLAND_RADIUS * 0.75, green, opts);
				b.tube(mid, tip, GARLAND_RADIUS * 0.75, GARLAND_RADIUS * 0.3, green, opts);
			}
		});
	});
}
