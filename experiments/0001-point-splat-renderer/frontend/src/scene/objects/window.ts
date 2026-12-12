// Window: frame, mullions and sill; curtains on a rod; and what is seen through the glass
// (night sky, snowy ground, a distant house). The falling snow is a particle system.

import { type V3, hash2 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { ROOM, WINDOW } from "@/scene/layout";
import { CH_MOON } from "@/scene/lighting";

const FRAME: V3 = [0.5, 0.46, 0.4];
const CURTAIN: V3 = [0.42, 0.07, 0.08];

export function buildWindow(b: PointBuilder): void {
	const { x0, x1, y0, y1, bar } = WINDOW;
	const w = x1 - x0;
	const h = y1 - y0;
	const cx = (x0 + x1) / 2;
	const cy = (y0 + y1) / 2;
	const z = ROOM.zBack + 0.02;
	b.object("window", () => {
		b.density = 1600;
		const front: V3 = [0, 0, 1];
		b.quad([x0 - bar, y0 - bar, z], [w + 2 * bar, 0, 0], [0, bar, 0], front, FRAME);
		b.quad([x0 - bar, y1, z], [w + 2 * bar, 0, 0], [0, bar, 0], front, FRAME);
		b.quad([x0 - bar, y0, z], [bar, 0, 0], [0, h, 0], front, FRAME);
		b.quad([x1, y0, z], [bar, 0, 0], [0, h, 0], front, FRAME);
		b.quad([cx - bar / 2, y0, z], [bar, 0, 0], [0, h, 0], front, FRAME);
		b.quad([x0, cy - bar / 2, z], [w, 0, 0], [0, bar, 0], front, FRAME);
		b.box([x0 - 0.12, y0 - bar - 0.04, ROOM.zBack], [x1 + 0.12, y0 - bar, ROOM.zBack + 0.14], FRAME, ["y+", "z+"]);
	});
	b.object("curtains", () => {
		b.density = 1200;
		const top = y1 + 0.22;
		const bottom = 0.3;
		const cz = ROOM.zBack + 0.1;
		// Folds: brightness follows a sine across the cloth, a little irregular.
		const folds = (x: number, y: number) => 0.55 + 0.45 * Math.sin(x * 46 + 0.6 * Math.sin(y * 3)) ** 2;
		b.quad([x0 - 0.42, bottom, cz], [0.4, 0, 0], [0, top - bottom, 0], [0, 0, 1], CURTAIN, { tint: folds });
		b.quad([x1 + 0.02, bottom, cz], [0.4, 0, 0], [0, top - bottom, 0], [0, 0, 1], CURTAIN, { tint: folds });
		b.tube([x0 - 0.52, top, cz], [x1 + 0.52, top, cz], 0.02, 0.02, [0.5, 0.36, 0.16], { density: 3000 });
	});
	// Outside. Not lit by anything in the room: these surfaces only "emit" on the moon channel.
	b.object("outside", () => {
		b.density = 90;
		const moon = (color: V3) => ({ channel: CH_MOON, color });
		const black: V3 = [0, 0, 0];
		// Sky: darker towards the top.
		b.quad([-2.2, -0.4, -10], [4.8, 0, 0], [0, 3.9, 0], [0, 0, 1], black, {
			unlit: true,
			emission: moon([0.012, 0.022, 0.06]),
			tint: (_x, y) => 1.5 - 0.22 * y,
		});
		// Snow on the ground, with drifts.
		b.quad([-2.2, -0.2, -10], [4.8, 0, 0], [0, 0, 7.6], [0, 1, 0], black, {
			unlit: true,
			density: 25,
			emission: moon([0.07, 0.1, 0.17]),
			tint: (x, _y, zz) => 0.7 + 0.5 * hash2(Math.floor(x * 3), Math.floor(zz * 2)),
		});
		// A house: wall, roof with snow on it. Its lit windows are in particles/glows.ts.
		b.density = 300;
		b.box([0.55, -0.2, -8.6], [1.75, 0.5, -8.5], black, ["z+"], { unlit: true, emission: moon([0.016, 0.018, 0.028]) });
		b.quad([0.45, 0.5, -8.5], [1.4, 0, 0], [-0.25, 0.38, 0], [0, 0, 1], black, {
			unlit: true,
			emission: moon([0.09, 0.12, 0.19]),
			reject: (x, y) => x > 1.85 - (y - 0.5) * 0.9 || x < 0.45 + (y - 0.5) * 0.1,
		});
	});
}
