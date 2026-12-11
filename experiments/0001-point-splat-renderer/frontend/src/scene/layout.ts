// Where everything is. One place to edit when the room is rearranged.
// World: y up, floor at y = 0, back wall at z = ROOM.zBack, camera on +z looking towards -z.
// The fireplace, the window, the tree and the bookshelf stand along the back wall, left to right.

import type { V3 } from "../renderer/math";

export const ROOM = { x0: -3.7, x1: 3.7, height: 2.7, zBack: -2, zFront: 0.7 };

export const CAMERA = { eye: [0, 1.6, 3.2] as V3, target: [0, 1.0, -2] as V3, fovY: 46 };

/** Chimney breast (x0..x1, front face at z) with the firebox opening and the mantel shelf. */
export const HEARTH = {
	x0: -3.15,
	x1: -1.35,
	z: -1.55,
	open: { x0: -2.7, x1: -1.8, y0: 0.08, y1: 0.95 },
	mantel: { x0: -3.3, x1: -1.2, y0: 1.2, y1: 1.29, z: -1.3 },
	slab: { x0: -3.3, x1: -1.2, y1: 0.07, z: -1.1 },
};
/** Base of the flames (on the logs) and the point light that stands for the fire. */
export const FIRE: V3 = [-2.25, 0.24, -1.74];
export const FIRE_LIGHT: V3 = [-2.25, 0.5, -1.38];

export const WINDOW = { x0: -0.6, x1: 0.8, y0: 0.95, y1: 2.15, bar: 0.07 };
/** Unit vector from the room towards the moon. Sets where the moonlit patch falls on the floor. */
export const TO_MOON: V3 = [-0.22, 0.72, -0.66];

/** Conifer: stacked frustums [y0, y1, radius at y0, radius at y1]. */
export const TREE = {
	x: 2.05,
	z: -0.95,
	/** Skirts of branches, bottom to top: [y of the lower edge, y of the upper edge, radius at each]. */
	tiers: [
		[0.38, 0.95, 0.82, 0.42],
		[0.72, 1.28, 0.7, 0.33],
		[1.05, 1.6, 0.58, 0.25],
		[1.36, 1.88, 0.46, 0.17],
		[1.64, 2.12, 0.34, 0.09],
		[1.9, 2.3, 0.22, 0],
	] as const,
};
export const STAR: V3 = [TREE.x, 2.4, TREE.z];

/** Tree silhouette radius at height y (0 outside the foliage). */
export function treeRadiusAt(y: number): number {
	let r = 0;
	for (const [y0, y1, r0, r1] of TREE.tiers) {
		if (y >= y0 && y <= y1) r = Math.max(r, r0 + ((r1 - r0) * (y - y0)) / (y1 - y0));
	}
	return r;
}

/** Armchair, local frame: seat faces -x, origin on the floor under the middle of the seat. */
export const CHAIR = { origin: [-0.15, 0, -0.45] as V3, yaw: -0.45 };
/** Chair-local boxes that block the fire light (seat block with arms, and the back). */
export const CHAIR_BLOCKERS: readonly { min: V3; max: V3 }[] = [
	{ min: [-0.42, 0, -0.46], max: [0.45, 0.62, 0.46] },
	{ min: [0.24, 0, -0.42], max: [0.46, 1.02, 0.42] },
];

export const TABLE = { x: 0.95, z: -0.2, top: 0.5, radius: 0.21 };
export const MUG = { x: 0.98, z: -0.15, radius: 0.075, height: 0.15 };

export const RUG = { x0: -3.0, x1: -0.75, z0: -1.05, z1: 0.3, y: 0.012 };

/** Cat, local frame: head towards -x, origin on the rug under the middle of the body. */
export const CAT = { origin: [-1.25, RUG.y, -0.4] as V3, yaw: 0.2, body: [0.34, 0.15, 0.25] as V3, bodyY: 0.14 };

export const SHELF = { x0: 2.9, x1: 3.7, y1: 2.25, z: -1.62 };
