// Patterned rug: border, inner line and a field of diamonds, all from one paint function.

import type { V3 } from "@/renderer/math";
import { fract } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { RUG } from "@/scene/layout";

const NAVY: V3 = [0.08, 0.1, 0.24];
const RED: V3 = [0.5, 0.08, 0.07];
const CREAM: V3 = [0.62, 0.54, 0.4];

export function buildRug(b: PointBuilder): void {
	const { x0, x1, z0, z1, y } = RUG;
	const cx = (x0 + x1) / 2;
	const cz = (z0 + z1) / 2;
	b.object("rug", () => {
		b.density = 1100;
		b.quad([x0, y, z0], [x1 - x0, 0, 0], [0, 0, z1 - z0], [0, 1, 0], RED, {
			paint: (x, _y, z) => {
				const edge = Math.min(x - x0, x1 - x, z - z0, z1 - z);
				if (edge < 0.1) return NAVY;
				if (edge < 0.16) return CREAM;
				// Diamonds: bands of constant |u| + |w| around lattice centres.
				const u = fract((x - cx) / 0.5 + 0.5) - 0.5;
				const w = fract((z - cz) / 0.42 + 0.5) - 0.5;
				const d = Math.abs(u) + Math.abs(w);
				return d < 0.16 ? CREAM : d < 0.3 ? NAVY : RED;
			},
		});
	});
}
