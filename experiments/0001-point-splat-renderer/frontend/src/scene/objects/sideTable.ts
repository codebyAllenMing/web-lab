// Small round side table with a mug on it. The steam is particles/steam.ts.

import { type V3, TAU } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { MUG, TABLE } from "@/scene/layout";

export function buildSideTable(b: PointBuilder): void {
	b.object("table", () => {
		b.density = 2200;
		const wood: V3 = [0.33, 0.19, 0.1];
		const { x, z, top, radius } = TABLE;
		b.part("top", () => {
			b.disc([x, top, z], [0, 1, 0], radius, wood);
			b.tube([x, top - 0.035, z], [x, top, z], radius, radius, wood);
		});
		b.part("leg", () => {
			b.tube([x, 0.03, z], [x, top - 0.035, z], 0.03, 0.03, wood);
			b.tube([x, 0, z], [x, 0.03, z], 0.15, 0.13, wood);
			b.disc([x, 0.03, z], [0, 1, 0], 0.13, wood);
		});
		b.part("mug", () => {
			b.density = 7000;
			const glaze: V3 = [0.85, 0.83, 0.76];
			const y0 = top + 0.002;
			const y1 = y0 + MUG.height;
			b.tube([MUG.x, y0, MUG.z], [MUG.x, y1, MUG.z], MUG.radius, MUG.radius, glaze, {
				// A red band around the middle.
				paint: (_x, y) => (Math.abs(y - (y0 + y1) / 2) < 0.018 ? [0.7, 0.1, 0.08] : glaze),
			});
			b.disc([MUG.x, y1 - 0.012, MUG.z], [0, 1, 0], MUG.radius - 0.006, [0.3, 0.13, 0.05]);
			b.torusArc([MUG.x + MUG.radius, y0 + MUG.height * 0.5, MUG.z], [1, 0, 0], [0, 1, 0], 0.032, 0.01, -TAU / 4, TAU / 4, glaze);
		});
	});
}
