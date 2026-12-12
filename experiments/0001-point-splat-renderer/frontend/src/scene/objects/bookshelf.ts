// Bookshelf at the right edge: one painted front face (boards, books of different heights and
// colours, dark gaps) and a wooden side.

import { type V3, fract, hash2 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { ROOM, SHELF } from "@/scene/layout";

const WOOD: V3 = [0.26, 0.15, 0.08];
const GAP: V3 = [0.035, 0.025, 0.02];
const SPINES: V3[] = [
	[0.5, 0.1, 0.08],
	[0.12, 0.25, 0.42],
	[0.55, 0.42, 0.16],
	[0.14, 0.33, 0.2],
	[0.5, 0.46, 0.38],
	[0.3, 0.12, 0.3],
];
const SHELF_STEP = 0.43;
const BOOK_WIDTH = 0.055;

export function buildBookshelf(b: PointBuilder): void {
	const { x0, x1, y1, z } = SHELF;
	b.object("bookshelf", () => {
		b.density = 1200;
		b.quad([x0, 0, z], [x1 - x0, 0, 0], [0, y1, 0], [0, 0, 1], WOOD, {
			paint: (x, y) => {
				const row = Math.floor(y / SHELF_STEP);
				const inShelf = fract(y / SHELF_STEP) * SHELF_STEP;
				if (inShelf < 0.04 || x - x0 < 0.05 || y > y1 - 0.04) return WOOD;
				const col = Math.floor((x - x0) / BOOK_WIDTH);
				const h = hash2(col, row);
				// Book height varies; a few slots are empty.
				if (h > 0.9 || inShelf > 0.24 + 0.14 * hash2(col, row + 9)) return GAP;
				if (fract((x - x0) / BOOK_WIDTH) < 0.14) return GAP;
				return SPINES[Math.floor(h * 10 * SPINES.length) % SPINES.length];
			},
		});
		b.quad([x0, 0, ROOM.zBack], [0, 0, z - ROOM.zBack], [0, y1, 0], [-1, 0, 0], WOOD);
		b.quad([x0, y1, ROOM.zBack], [x1 - x0, 0, 0], [0, 0, z - ROOM.zBack], [0, 1, 0], WOOD);
	});
}
