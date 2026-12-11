// Conifer: skirts of branches stacked on a trunk in a pot, baubles hung on the side the camera
// sees, and the star on top.
//   - Each skirt is a cone frustum whose lower edge is cut into branch tips: the radius bulges
//     and the edge droops where a branch is, so the outline is scalloped instead of a smooth
//     triangle. It is shaded dark where it tucks under the skirt above and between branches;
//     there is no real self-shadowing, this gradient stands in for it.
//   - The star is geometry that emits on the "star" channel; its glow is in particles/glows.ts.

import { type V3, TAU, hash2, lerp } from "../../renderer/math";
import type { PointBuilder } from "../builder";
import { CAMERA, STAR, TREE, treeRadiusAt } from "../layout";
import { CH_STAR } from "../lighting";

const NEEDLES: V3 = [0.06, 0.2, 0.09];
/** Branch tips around the lowest skirt; each skirt above has one fewer. */
const BRANCHES = 10;
/** How far a branch tip sticks out (fraction of the radius) and hangs down (metres) at the lower edge. */
const BULGE = 0.42;
const DROOP = 0.15;

const BAUBLES = 46;
/** Radians of the tree's circumference, centred on the camera, over which the baubles are spread. */
const BAUBLE_SPREAD = 2.9;
const BAUBLE_COLORS: V3[] = [
	[0.85, 0.08, 0.07],
	[0.95, 0.68, 0.16],
	[0.2, 0.36, 0.9],
	[0.85, 0.85, 0.88],
	[0.85, 0.08, 0.07],
	[0.8, 0.2, 0.55],
	[0.95, 0.68, 0.16],
];
const STAR_OUTER = 0.16;
const STAR_INNER = 0.065;

/** Is (x, y) inside a five-pointed star centred on the origin, one point up? */
function insideStar(x: number, y: number): boolean {
	const sector = TAU / 5;
	let a = Math.atan2(x, y) % sector;
	if (a < 0) a += sector;
	if (a > sector / 2) a = sector - a;
	// Edge from the outer tip (angle 0) to the inner corner (angle sector / 2), in polar form.
	const half = sector / 2;
	const edge = (STAR_OUTER * STAR_INNER * Math.sin(half)) / (STAR_OUTER * Math.sin(a) + STAR_INNER * Math.sin(half - a));
	return Math.hypot(x, y) < edge;
}

export function buildTree(b: PointBuilder): void {
	const { x, z, tiers } = TREE;
	b.object("tree", () => {
		b.part("trunk", () => {
			b.tube([x, 0.2, z], [x, 0.5, z], 0.07, 0.06, [0.2, 0.12, 0.07]);
			b.tube([x, 0, z], [x, 0.22, z], 0.2, 0.24, [0.45, 0.16, 0.1]);
			b.disc([x, 0.22, z], [0, 1, 0], 0.24, [0.12, 0.08, 0.05]);
		});
		b.part("foliage", () => {
			b.density = 1150;
			// The far side of the tree can never be seen from the fixed camera: do not sample it.
			const hiddenSide = (_px: number, _py: number, pz: number) => pz < z - 0.22;
			tiers.forEach(([y0, y1, r0, r1], tier) => {
				const branches = BRANCHES - tier;
				const turn = tier * 0.37;
				const height = y1 - y0;
				const slant = Math.hypot(height, r0 - r1);
				const girth = TAU * r0;
				b.parametric(
					girth * slant,
					slant / girth,
					NEEDLES,
					(t, v) => {
						const th = TAU * v;
						// 1 on a branch, 0 in the gap between two; strongest at the lower edge.
						const branch = 0.5 + 0.5 * Math.cos(branches * (th + turn));
						const edge = (1 - t) ** 2;
						const r = lerp(r0, r1, t) * (1 + BULGE * edge * (branch - 0.35));
						const y = y0 + height * t - DROOP * edge * branch;
						const patch = 0.7 + 0.6 * hash2(Math.floor(v * branches * 3) + tier * 17, Math.floor(t * 7));
						const shade = lerp(2.0, 0.22, t ** 0.6) * (0.45 + 0.55 * branch) * patch;
						const cos = Math.cos(th);
						const sin = Math.sin(th);
						return {
							p: [x + r * cos, y, z + r * sin],
							normal: [cos * 0.9, 0.44, sin * 0.9],
							albedo: [NEEDLES[0] * shade, NEEDLES[1] * shade, NEEDLES[2] * shade],
						};
					},
					{ reject: hiddenSide },
				);
				b.disc([x, y0 - DROOP * 0.5, z], [0, -1, 0], r0 * 0.9, [0.02, 0.06, 0.03], { density: 500 });
			});
		});
		b.part("baubles", () => {
			b.density = 7000;
			// Towards the camera, as an angle around the trunk.
			const facing = Math.atan2(CAMERA.eye[2] - z, CAMERA.eye[0] - x);
			for (let i = 0; i < BAUBLES; i++) {
				// Even in height, golden-angle steps across the visible side, a little jitter in both.
				const y = lerp(0.52, 2.12, (i + 0.5) / BAUBLES) + 0.03 * (hash2(i, 5) - 0.5);
				const across = ((i * 0.618034) % 1) - 0.5 + 0.08 * (hash2(i, 9) - 0.5);
				const a = facing + across * BAUBLE_SPREAD;
				const size = i % 3 === 0 ? 0.052 : 0.038;
				const r = treeRadiusAt(y) + size * 0.5;
				b.ellipsoid([x + r * Math.cos(a), y - size, z + r * Math.sin(a)], [size, size, size], BAUBLE_COLORS[i % BAUBLE_COLORS.length]);
			}
		});
		b.part("star", () => {
			b.density = 9000;
			const s = STAR_OUTER;
			b.quad([STAR[0] - s, STAR[1] - s, STAR[2]], [2 * s, 0, 0], [0, 2 * s, 0], [0, 0, 1], [0.5, 0.4, 0.15], {
				reject: (px, py) => !insideStar(px - STAR[0], py - STAR[1]),
				emission: { channel: CH_STAR, color: [1.5, 1.15, 0.5] },
			});
		});
	});
}
