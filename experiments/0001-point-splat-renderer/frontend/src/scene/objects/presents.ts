// A few wrapped boxes under the tree. Wrapping paper with a ribbon cross, painted procedurally.

import type { V3 } from "@/renderer/math";
import type { Face, PointBuilder } from "@/scene/builder";
import { TREE } from "@/scene/layout";

const FACES: Face[] = ["x-", "x+", "y+", "z+"];

export function buildPresents(b: PointBuilder): void {
	b.object("presents", () => {
		b.density = 1600;
		const present = (dx: number, dz: number, yaw: number, size: V3, paper: V3, ribbon: V3) => {
			const [w, h, d] = size;
			b.transform([TREE.x + dx, 0, TREE.z + dz], yaw, () => {
				b.box([-w / 2, 0, -d / 2], [w / 2, h, d / 2], paper, FACES, {
					paint: (x, _y, z) => (Math.abs(x) < w * 0.09 || Math.abs(z) < d * 0.09 ? ribbon : paper),
				});
			});
		};
		present(-0.75, 0.55, 0.3, [0.42, 0.28, 0.36], [0.55, 0.06, 0.07], [0.85, 0.7, 0.3]);
		present(-0.2, 0.8, -0.25, [0.5, 0.2, 0.34], [0.1, 0.25, 0.5], [0.8, 0.8, 0.82]);
		present(0.42, 0.62, 0.5, [0.3, 0.36, 0.3], [0.1, 0.4, 0.2], [0.75, 0.12, 0.1]);
		present(-0.42, 0.42, -0.1, [0.26, 0.42, 0.26], [0.7, 0.62, 0.5], [0.5, 0.08, 0.1]);
	});
}
