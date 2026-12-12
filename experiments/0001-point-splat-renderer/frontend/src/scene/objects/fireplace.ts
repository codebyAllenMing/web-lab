// Brick chimney breast with a firebox, a hearth slab, a mantel shelf and three logs.
// The flames, embers and sparks are particle systems (../particles); the light they give is
// the "fire" channel in ../lighting.ts.

import { type V3, fract, hash2 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { FIRE, HEARTH, ROOM } from "@/scene/layout";
import { CH_FIRE } from "@/scene/lighting";

const BRICK: V3 = [0.42, 0.2, 0.14];
const SOOT: V3 = [0.022, 0.018, 0.016];
const STONE: V3 = [0.4, 0.38, 0.35];
const MANTEL_WOOD: V3 = [0.3, 0.17, 0.09];
const BARK: V3 = [0.16, 0.1, 0.06];

/** Running-bond brick pattern: mortar lines darker and greyer, each brick its own shade. */
function brick(u: number, y: number): number {
	const row = Math.floor(y / 0.11);
	const col = u / 0.26 + (row % 2) * 0.5;
	if (fract(y / 0.11) < 0.14 || fract(col) < 0.07) return 0.45;
	return 0.75 + 0.5 * hash2(Math.floor(col), row);
}

export function buildFireplace(b: PointBuilder): void {
	const { x0, x1, z, open, mantel, slab } = HEARTH;
	const back = ROOM.zBack + 0.04;
	b.object("fireplace", () => {
		b.part("breast", () => {
			b.quad([x0, 0, z], [x1 - x0, 0, 0], [0, ROOM.height, 0], [0, 0, 1], BRICK, {
				reject: (x, y) => x > open.x0 && x < open.x1 && y > open.y0 && y < open.y1,
				tint: (x, y) => brick(x, y),
			});
			b.quad([x1, 0, ROOM.zBack], [0, 0, z - ROOM.zBack], [0, ROOM.height, 0], [1, 0, 0], BRICK, { tint: (_x, y, zz) => brick(zz, y) });
		});
		b.part("firebox", () => {
			const w = open.x1 - open.x0;
			const h = open.y1 - open.y0;
			const d = z - back;
			b.quad([open.x0, open.y0, back], [w, 0, 0], [0, h, 0], [0, 0, 1], SOOT);
			b.quad([open.x0, open.y0, back], [0, 0, d], [0, h, 0], [1, 0, 0], SOOT);
			b.quad([open.x1, open.y0, back], [0, 0, d], [0, h, 0], [-1, 0, 0], SOOT);
			b.quad([open.x0, open.y1, back], [w, 0, 0], [0, 0, d], [0, -1, 0], SOOT);
			b.quad([open.x0, open.y0, back], [w, 0, 0], [0, 0, d], [0, 1, 0], SOOT);
		});
		b.part("slab", () => {
			b.box([slab.x0, 0, z], [slab.x1, slab.y1, slab.z], STONE, ["y+", "z+", "x+"], {
				tint: (x, _y, zz) => 0.8 + 0.25 * hash2(Math.floor(x / 0.35), Math.floor(zz / 0.2)),
			});
		});
		b.part("mantel", () => {
			b.box([mantel.x0, mantel.y0, z], [mantel.x1, mantel.y1, mantel.z], MANTEL_WOOD, ["y-", "y+", "z+", "x-", "x+"]);
		});
		b.part("logs", () => {
			b.density = 2500;
			// Bark that glows from within once the fire is on (self emission on the fire channel).
			const glow = { channel: CH_FIRE, color: [0.5, 0.14, 0.03] as V3 };
			const log = (x: number, y: number, zz: number, half: number, tilt: number, r: number) => {
				const a: V3 = [x - half, y - tilt, zz - tilt * 0.6];
				const c: V3 = [x + half, y + tilt, zz + tilt * 0.6];
				b.tube(a, c, r, r, BARK, { emission: glow, tint: (px, py) => 0.6 + 0.8 * hash2(Math.floor(px * 30), Math.floor(py * 40)) });
				b.disc(c, [1, 0, 0], r, [0.45, 0.33, 0.2]);
				b.disc(a, [-1, 0, 0], r, [0.45, 0.33, 0.2]);
			};
			log(FIRE[0] - 0.02, 0.15, FIRE[2] + 0.07, 0.36, 0.0, 0.065);
			log(FIRE[0] + 0.03, 0.15, FIRE[2] - 0.09, 0.34, 0.0, 0.07);
			log(FIRE[0], 0.26, FIRE[2], 0.3, 0.035, 0.06);
		});
	});
}
