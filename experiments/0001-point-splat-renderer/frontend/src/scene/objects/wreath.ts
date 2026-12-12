// Wreath on the chimney breast: a thick ring of greenery with gold baubles, two bells under
// holly at the top and a large bow at the bottom. Real volumes lit by the room, like everything
// else in the scene; the arrangement follows a picture the user chose.
//
// About 30 pixels across at 256x144, so the parts are larger than life (a bow half as wide as
// the ring) and there are few of them.

import { type V3, TAU, hash2 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { HEARTH } from "@/scene/layout";

const R = 0.3;
const THICK = 0.1;
const CENTER_Y = 2.02;
const TUFTS = 36;
/**
 * The breast is dim at this height (lighting.ts, breastFalloff), and the wreath is the one thing
 * hanging there: its colours are stronger than a real surface's so that it does not sink into
 * the bricks.
 */
const BRIGHT = 1.9;

export function buildWreath(b: PointBuilder): void {
	b.object("wreath", () => {
		b.density = 3000;
		const cx = (HEARTH.x0 + HEARTH.x1) / 2;
		const c: V3 = [cx, CENTER_Y, HEARTH.z + THICK];
		const front = c[2] + THICK;
		const plain = { tint: () => BRIGHT };

		b.part("ring", () => {
			const green: V3 = [0.07, 0.3, 0.1];
			// Fine, low-contrast needles: enough to break up the surface, not enough to look dirty.
			const needles = { tint: (x: number, y: number) => BRIGHT * (0.82 + 0.36 * hash2(Math.floor(x * 45), Math.floor(y * 45))) };
			b.torusArc(c, [1, 0, 0], [0, 1, 0], R, THICK, 0, TAU, green, needles);
			// Sprigs leaning out of the ring so the outline is not a perfect circle.
			for (let i = 0; i < TUFTS; i++) {
				const a = (TAU * (i + 0.5 * hash2(i, 3))) / TUFTS;
				const inward = i % 4 === 0;
				const slant = a + (inward ? Math.PI : 0) + (hash2(i, 5) - 0.5) * 1.2;
				const r0 = R + (inward ? -1 : 1) * THICK * 0.7;
				const len = inward ? 0.05 : 0.07 + 0.04 * hash2(i, 9);
				const from: V3 = [c[0] + r0 * Math.cos(a), c[1] + r0 * Math.sin(a), c[2] + 0.02];
				const to: V3 = [from[0] + len * Math.cos(slant), from[1] + len * Math.sin(slant), c[2]];
				b.tube(from, to, 0.035, 0.01, green, needles);
			}
		});

		b.part("baubles", () => {
			const gold: V3 = [1.0, 0.74, 0.16];
			for (const deg of [0, 38, 142, 180, 218, 322]) {
				const a = (deg * Math.PI) / 180;
				const r = deg % 180 === 0 ? R + 0.03 : R - 0.02;
				b.ellipsoid([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), front], [0.028, 0.028, 0.028], gold, plain);
			}
		});

		b.part("top", () => {
			const gold: V3 = [0.95, 0.66, 0.12];
			const holly: V3 = [0.3, 0.62, 0.12];
			const berry: V3 = [0.9, 0.07, 0.06];
			const y = c[1] + R;
			for (const s of [-1, 1]) {
				// Bell: a body and a wider rim below it.
				b.ellipsoid([c[0] + s * 0.1, y + 0.005, front + 0.02], [0.048, 0.058, 0.045], gold, plain);
				b.ellipsoid([c[0] + s * 0.105, y - 0.048, front + 0.02], [0.062, 0.022, 0.05], gold, plain);
				// Holly leaf, flat against the ring and tilted up and out.
				b.ellipsoid([c[0] + s * 0.13, y + 0.105, front], [0.095, 0.045, 0.02], holly, plain);
			}
			b.ellipsoid([c[0] - 0.028, y + 0.085, front + 0.04], [0.03, 0.03, 0.03], berry, plain);
			b.ellipsoid([c[0] + 0.03, y + 0.1, front + 0.04], [0.03, 0.03, 0.03], berry, plain);
		});

		b.part("bow", () => {
			const red: V3 = [0.84, 0.08, 0.08];
			const deep: V3 = [0.42, 0.03, 0.05];
			const tail: V3 = [0.62, 0.05, 0.07];
			const y = c[1] - R - 0.07;
			const z = front + 0.03;
			const knot: V3 = [c[0], y, z];
			for (const s of [-1, 1]) {
				// Loop: narrow at the knot, flaring to a rounded end that lifts a little. The two
				// together make the bow-tie outline that still reads at a few pixels.
				const end: V3 = [c[0] + s * 0.235, y + 0.05, z];
				b.tube(knot, end, 0.02, 0.105, red, {
					// Darker in the fold next to the knot.
					tint: (x) => BRIGHT * (0.5 + 0.5 * Math.min(1, Math.abs(x - c[0]) / 0.14)),
				});
				b.ellipsoid(end, [0.05, 0.105, 0.105], red, plain);
				// Tail, widening as it falls away from the knot. A shade darker than the loops: it
				// hangs behind them, and the difference keeps the notch under the knot visible.
				b.tube([c[0] + s * 0.02, y - 0.03, z - 0.04], [c[0] + s * 0.16, y - 0.33, z - 0.05], 0.02, 0.042, tail, plain);
			}
			b.ellipsoid([c[0], y, z + 0.05], [0.042, 0.05, 0.045], deep, plain);
		});
	});
}
