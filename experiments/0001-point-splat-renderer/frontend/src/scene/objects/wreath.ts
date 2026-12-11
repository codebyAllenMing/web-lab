// Wreath on the chimney breast: a torus of greenery with berries and a bow.

import { type V3, TAU, hash2 } from "../../renderer/math";
import type { PointBuilder } from "../builder";
import { HEARTH } from "../layout";

export function buildWreath(b: PointBuilder): void {
	b.object("wreath", () => {
		b.density = 2600;
		const c: V3 = [(HEARTH.x0 + HEARTH.x1) / 2, 1.92, HEARTH.z + 0.07];
		const green: V3 = [0.07, 0.24, 0.1];
		const berry: V3 = [0.75, 0.06, 0.06];
		b.part("ring", () => {
			b.torusArc(c, [1, 0, 0], [0, 1, 0], 0.27, 0.075, 0, TAU, green, {
				paint: (x, y) => (hash2(Math.floor(x * 22), Math.floor(y * 22)) > 0.9 ? berry : green),
				tint: (x, y) => 0.6 + 0.8 * hash2(Math.floor(x * 40), Math.floor(y * 40)),
			});
		});
		b.part("bow", () => {
			const red: V3 = [0.7, 0.07, 0.08];
			const z = c[2] + 0.085;
			b.quad([c[0] - 0.13, c[1] - 0.34, z], [0.26, 0, 0], [0, 0.11, 0], [0, 0, 1], red, {
				reject: (x, y) => Math.abs(y - (c[1] - 0.285)) > 0.02 + Math.abs(x - c[0]) * 0.35,
			});
			b.quad([c[0] - 0.09, c[1] - 0.5, z], [0.18, 0, 0], [0, 0.2, 0], [0, 0, 1], red, {
				reject: (x, y) => Math.abs(Math.abs(x - c[0]) - (c[1] - 0.29 - y) * 0.35) > 0.022,
			});
		});
	});
}
