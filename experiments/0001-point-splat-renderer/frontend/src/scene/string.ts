// The light string as a path: where the 88 bulbs sit and where the runner is for a position 0..88.
// Three stretches: along the mantel edge, a swag along the back wall, a spiral up the tree.

import { type V3, TAU, lerp } from "@/renderer/math";
import { BULBS } from "@/score/timetable";
import { HEARTH, TREE, treeSurfaceRadius } from "@/scene/layout";

export interface Bulb {
	pos: V3;
	color: V3;
}

type Stretch = { bulbs: number; at: (u: number) => V3 };

const M = HEARTH.mantel;
/** Radius of the garland on the mantel edge (objects/garland.ts) that the first bulbs are wound into. */
export const GARLAND_RADIUS = 0.085;
const GARLAND_Z = M.z + 0.03 + GARLAND_RADIUS;
const MANTEL_X0 = M.x0 + 0.05;
const MANTEL_END: V3 = [M.x1 - 0.03, M.y0 - 0.02, GARLAND_Z + GARLAND_RADIUS + 0.09];

/** Height of the scallops hanging from the front edge of the mantel, u = 0 (left) .. 1 (right). */
function scallop(u: number): number {
	return MANTEL_END[1] - 0.07 * Math.abs(Math.sin(Math.PI * 4 * u));
}

/** Centre line of the garland: the same scallops as the bulbs, behind them. */
export function garlandPoint(u: number): V3 {
	return [lerp(MANTEL_X0, MANTEL_END[0], u), scallop(u), GARLAND_Z];
}
const SPIRAL_Y0 = 0.5;
const SPIRAL_Y1 = 2.24;
const SPIRAL_TURNS = 4.25;
/** How far the tree bulbs stand off the foliage. Closer than this and the branch tips around a bulb hide it. */
const BULB_OFFSET = 0.09;
/** Bulbs on the mantel and on the swag; the spiral gets the rest. */
const MANTEL_BULBS = 9;
const SWAG_BULBS = 12;
if (BULBS <= MANTEL_BULBS + SWAG_BULBS + 1) {
	throw new Error(`BULBS (${BULBS}) leaves no bulbs for the tree spiral`);
}

function spiral(u: number): V3 {
	const y = lerp(SPIRAL_Y0, SPIRAL_Y1, u);
	// Starts on the left of the tree (towards the swag) and ends at the front, under the star.
	const a = Math.PI - TAU * SPIRAL_TURNS * u;
	// On the foliage as it really is at this angle (branch tips bulge and droop), not on a smooth cone.
	const r = treeSurfaceRadius(y, a) + BULB_OFFSET;
	return [TREE.x + r * Math.cos(a), y, TREE.z + r * Math.sin(a)];
}

const SPIRAL_START = spiral(0);

const STRETCHES: Stretch[] = [
	{
		// Scallops hanging from the front edge of the mantel, standing off the garland: bulbs
		// closer than about 9 cm to greenery are hidden by it (same as on the tree).
		bulbs: MANTEL_BULBS,
		at: (u) => [lerp(MANTEL_X0, MANTEL_END[0], u), scallop(u), MANTEL_END[2]],
	},
	{
		// A swag from the mantel to the foot of the tree, sagging and leaning back to the wall.
		bulbs: SWAG_BULBS,
		at: (u) => [
			lerp(MANTEL_END[0], SPIRAL_START[0], u),
			lerp(MANTEL_END[1], SPIRAL_START[1], u) - 0.16 * Math.sin(Math.PI * u),
			lerp(MANTEL_END[2], SPIRAL_START[2], u) - 0.42 * Math.sin(Math.PI * u),
		],
	},
	{ bulbs: BULBS - MANTEL_BULBS - SWAG_BULBS, at: spiral },
];

const PALETTE: V3[] = [
	[1.0, 0.72, 0.36],
	[1.0, 0.22, 0.14],
	[1.0, 0.8, 0.3],
	[0.25, 0.9, 0.35],
	[1.0, 0.72, 0.36],
	[0.3, 0.5, 1.0],
	[1.0, 0.4, 0.7],
];

const STEPS = 400;

/** Dense polyline of the whole string, bulbs placed at equal arc length inside each stretch. */
function layOut(): { bulbs: Bulb[]; polyline: V3[] } {
	const bulbs: Bulb[] = [];
	const polyline: V3[] = [];
	for (const stretch of STRETCHES) {
		const pts: V3[] = [];
		const len = [0];
		for (let i = 0; i <= STEPS; i++) {
			pts.push(stretch.at(i / STEPS));
			if (i > 0) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
		}
		polyline.push(...pts);
		let j = 0;
		for (let b = 0; b < stretch.bulbs; b++) {
			const target = ((b + 0.5) / stretch.bulbs) * len[STEPS];
			while (len[j + 1] < target) j++;
			const f = (target - len[j]) / (len[j + 1] - len[j]);
			const p: V3 = [lerp(pts[j][0], pts[j + 1][0], f), lerp(pts[j][1], pts[j + 1][1], f), lerp(pts[j][2], pts[j + 1][2], f)];
			bulbs.push({ pos: p, color: PALETTE[bulbs.length % PALETTE.length] });
		}
	}
	return { bulbs, polyline };
}

const laidOut = layOut();
export const STRING_BULBS: readonly Bulb[] = laidOut.bulbs;
/** Path samples of the mantel stretch: no wire is drawn there, it is hidden in the garland. */
export const MANTEL_SAMPLES = STEPS + 1;
/** For the wire geometry. */
export const STRING_POLYLINE: readonly V3[] = laidOut.polyline;

/**
 * World position for a runner position p in 0..BULBS (bulb i sits at p = i + 0.5).
 * Straight lines between neighbouring bulbs: close enough at this resolution.
 */
export function stringPoint(p: number, out: Float32Array): void {
	const f = Math.min(BULBS - 1, Math.max(0, p - 0.5));
	const i = Math.min(BULBS - 2, Math.floor(f));
	const a = STRING_BULBS[i].pos;
	const b = STRING_BULBS[i + 1].pos;
	const k = f - i;
	out[0] = a[0] + (b[0] - a[0]) * k;
	out[1] = a[1] + (b[1] - a[1]) * k;
	out[2] = a[2] + (b[2] - a[2]) * k;
}
