// The room itself: back wall (with the window opening), side walls, floor, ceiling and beams.
// Four objects so each can be toggled on its own.

import { type V3, fract, hash2 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { HEARTH, ROOM, RUG, WINDOW } from "@/scene/layout";

const PLASTER: V3 = [0.5, 0.43, 0.34];
const PANEL: V3 = [0.3, 0.18, 0.1];
const RAIL: V3 = [0.4, 0.25, 0.14];
const WAINSCOT = 0.82;

function wallPaint(_x: number, y: number): V3 {
	if (y > WAINSCOT + 0.06) return PLASTER;
	return y > WAINSCOT ? RAIL : PANEL;
}

export function buildWalls(b: PointBuilder): void {
	b.object("walls", () => {
		b.density = 700;
		const w = ROOM.x1 - ROOM.x0;
		// Only the first half metre of the side walls is inside the view.
		const depth = 0.5;
		b.quad([ROOM.x0, 0, ROOM.zBack], [w, 0, 0], [0, ROOM.height, 0], [0, 0, 1], PLASTER, {
			reject: (x, y) =>
				(x > WINDOW.x0 && x < WINDOW.x1 && y > WINDOW.y0 && y < WINDOW.y1) || (x > HEARTH.x0 && x < HEARTH.x1),
			paint: wallPaint,
			// Vertical grooves in the wood panelling.
			tint: (x, y) => (y < WAINSCOT && fract(x / 0.3) < 0.1 ? 0.55 : 1),
		});
		b.quad([ROOM.x0, 0, ROOM.zBack], [0, 0, depth], [0, ROOM.height, 0], [1, 0, 0], PLASTER, { paint: wallPaint });
		b.quad([ROOM.x1, 0, ROOM.zBack], [0, 0, depth], [0, ROOM.height, 0], [-1, 0, 0], PLASTER, { paint: wallPaint });
	});
}

export function buildFloor(b: PointBuilder): void {
	b.object("floor", () => {
		b.density = 550;
		const plank = 0.24;
		b.quad([ROOM.x0, 0, ROOM.zBack], [ROOM.x1 - ROOM.x0, 0, 0], [0, 0, ROOM.zFront - ROOM.zBack], [0, 1, 0], [0.4, 0.25, 0.14], {
			// Nothing under the rug and the hearth slab: two nearly coincident point sets z-fight.
			reject: (x, _y, z) =>
				(x > RUG.x0 && x < RUG.x1 && z > RUG.z0 && z < RUG.z1) ||
				(x > HEARTH.slab.x0 && x < HEARTH.slab.x1 && z < HEARTH.slab.z),
			// Planks run towards the camera: a dark gap between planks, a shade per plank, a faint grain.
			tint: (x, _y, z) => {
				const u = x / plank;
				if (fract(u) < 0.07) return 0.45;
				return 0.75 + 0.3 * hash2(Math.floor(u), 1) + 0.06 * Math.sin(z * 30 + 4 * hash2(Math.floor(u), 2));
			},
		});
	});
}

export function buildCeiling(b: PointBuilder): void {
	b.object("ceiling", () => {
		b.density = 450;
		b.quad([ROOM.x0, ROOM.height, ROOM.zBack], [ROOM.x1 - ROOM.x0, 0, 0], [0, 0, 1.6], [0, -1, 0], [0.46, 0.4, 0.33]);
	});
}

export function buildBeams(b: PointBuilder): void {
	b.object("beams", () => {
		b.density = 550;
		const wood: V3 = [0.22, 0.13, 0.07];
		const y0 = ROOM.height - 0.2;
		for (const x of [-2.75, -0.9, 0.9, 2.75]) {
			b.box([x - 0.1, y0, ROOM.zBack], [x + 0.1, ROOM.height, ROOM.zBack + 1.6], wood, ["x-", "x+", "y-"]);
		}
		// A cross beam where the ceiling meets the back wall.
		b.box([ROOM.x0, y0 - 0.02, ROOM.zBack], [ROOM.x1, ROOM.height, ROOM.zBack + 0.14], wood, ["y-", "z+"]);
	});
}
