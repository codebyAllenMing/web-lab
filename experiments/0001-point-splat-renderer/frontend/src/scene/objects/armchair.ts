// Armchair facing the fire, with a plaid blanket over the arm nearest the camera and the back.
// Built in the chair's local frame (seat faces -x); CHAIR in ../layout.ts places it.
// The same local boxes (CHAIR_BLOCKERS) cast the fire's shadow in ../lighting.ts.

import { type V3, fract } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { CHAIR } from "@/scene/layout";

const FABRIC: V3 = [0.2, 0.3, 0.24];
const LEG: V3 = [0.14, 0.08, 0.05];

function plaid(a: number, c: number): V3 {
	const s = fract(a / 0.16) < 0.3;
	const t = fract(c / 0.16) < 0.3;
	if (s && t) return [0.75, 0.68, 0.5];
	if (s || t) return [0.22, 0.26, 0.16];
	return [0.6, 0.1, 0.1];
}

export function buildArmchair(b: PointBuilder): void {
	b.object("armchair", () => {
		b.transform(CHAIR.origin, CHAIR.yaw, () => {
			b.part("frame", () => {
				b.density = 1100;
				b.box([-0.4, 0.06, -0.44], [0.44, 0.2, 0.44], LEG, ["x-", "x+", "z-", "z+"]);
				// Seat cushion, back, far arm.
				b.box([-0.42, 0.2, -0.3], [0.26, 0.46, 0.3], FABRIC, ["x-", "y+"]);
				b.box([0.26, 0.2, -0.42], [0.46, 1.02, 0.42], FABRIC, ["x-", "x+", "z-", "z+", "y+"]);
				b.box([-0.42, 0.2, -0.46], [0.3, 0.64, -0.3], FABRIC, ["x-", "y+", "z-", "z+"]);
				// Near arm: the faces the blanket covers are left out (coincident surfaces z-fight).
				b.box([-0.42, 0.2, 0.3], [0.3, 0.64, 0.46], FABRIC, ["x-", "z-"]);
				b.box([-0.42, 0.2, 0.3], [-0.15, 0.64, 0.46], FABRIC, ["y+", "z+"]);
			});
			b.part("blanket", () => {
				b.density = 1800;
				b.box([-0.15, 0.28, 0.3], [0.3, 0.64, 0.46], FABRIC, ["y+", "z+"], { paint: (x, y, z) => plaid(x, y + z) });
				b.box([-0.15, 0.2, 0.3], [0.3, 0.28, 0.46], FABRIC, ["z+"]);
			});
		});
	});
}
