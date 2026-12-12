// A cat curled asleep on the rug: ellipsoid body, sphere head, cone ears, a tail wrapped round
// the front. The tabby stripes are a function of the local coordinates.
//
// The cat is also the example of an ANIMATED opaque object: because the builder recorded the
// point range of every part, animateCat() can rewrite just those points each frame from their
// rest positions (breathing for "cat.body", a flick for "cat.earNear").

import { type V3, TAU } from "../../renderer/math";
import type { ShowState } from "../../score/show";
import type { OpaquePoints, PointBuilder, Range } from "../builder";
import { CAT } from "../layout";
import { perLoop } from "../../score/score";

const COAT: V3 = [0.62, 0.34, 0.13];
/** Breaths per 30 seconds (one every 3.75 s); perLoop() turns it into a whole number per loop. */
const BREATHS_PER_30S = 8;
const HEAD: V3 = [-0.38, 0.125, 0.15];
const HEAD_RADIUS = 0.12;
const EAR_HEIGHT = 0.12;
/** Base of the ear nearest the camera (local). The flick pivots here. */
const EAR_NEAR: V3 = [-0.33, HEAD[1] + HEAD_RADIUS * 0.7, 0.215];
const EAR_FAR: V3 = [-0.45, HEAD[1] + HEAD_RADIUS * 0.7, 0.12];

/** Tabby stripes: dark bands across the body, bent by a second sine so they are not rulers. */
function stripes(x: number, y: number, z: number): number {
	const band = Math.sin(x * 52 + 2.2 * Math.sin(y * 24 + z * 9));
	const belly = y < 0.05 ? 1.25 : 1;
	return (band > 0.35 ? 0.42 : 1) * belly;
}

export function buildCat(b: PointBuilder): void {
	b.object("cat", () => {
		b.density = 4200;
		b.transform(CAT.origin, CAT.yaw, () => {
			b.part("body", () => {
				b.ellipsoid([0, CAT.bodyY, 0], CAT.body, COAT, { tint: stripes, reject: (_x, y) => y < 0.005 });
			});
			b.part("head", () => {
				b.ellipsoid(HEAD, [HEAD_RADIUS, HEAD_RADIUS * 0.9, HEAD_RADIUS], COAT, {
					tint: (x, y, z) => (y > HEAD[1] + 0.04 ? 1.3 * stripes(z * 1.4, y, x) : 1.45),
				});
			});
			const ear = (base: V3) => {
				b.tube(base, [base[0], base[1] + EAR_HEIGHT, base[2]], 0.05, 0, COAT, { density: 8000 });
			};
			b.part("earNear", () => ear(EAR_NEAR));
			b.part("earFar", () => ear(EAR_FAR));
			b.part("tail", () => {
				b.torusArc([0.02, 0.05, 0.02], [1, 0, 0], [0, 0, 1], 0.32, 0.046, 0.15, 2.4, COAT, {
					tint: (x, _y, z) => (Math.sin(Math.atan2(z, x) * 16) > 0.2 ? 0.42 : 1),
				});
			});
		});
	});
}

const cos = Math.cos(CAT.yaw);
const sin = Math.sin(CAT.yaw);
// Ear pivot and the direction of the flick (local +z, towards the camera side) in world space.
const PIVOT_Y = CAT.origin[1] + EAR_NEAR[1];
const FLICK_X = sin;
const FLICK_Z = cos;

/** Rewrites the animated parts of the cat from their rest positions. Pure function of the show state. */
export function animateCat(o: OpaquePoints, ranges: Record<string, Range>, show: ShowState): void {
	const { pos, rest } = o;

	// Breathing: the body swells upwards and a little sideways.
	const breath = 0.5 - 0.5 * Math.cos(TAU * perLoop(BREATHS_PER_30S) * show.phase);
	const up = 1 + 0.07 * breath;
	const wide = 1 + 0.025 * breath;
	const body = ranges["cat.body"];
	const [ox, oy, oz] = CAT.origin;
	for (let i = body.start * 3; i < body.end * 3; i += 3) {
		pos[i] = ox + (rest[i] - ox) * wide;
		pos[i + 1] = oy + (rest[i + 1] - oy) * up;
		pos[i + 2] = oz + (rest[i + 2] - oz) * wide;
	}

	// Ear flick: a damped wobble that starts when the log pops. Shear about the ear base.
	const age = show.popAge;
	const angle = age >= 0 && age < 1.2 ? 1.1 * Math.sin(age * 34) * Math.exp(-age * 5.5) : 0;
	const ear = ranges["cat.earNear"];
	for (let i = ear.start * 3; i < ear.end * 3; i += 3) {
		const h = Math.max(0, rest[i + 1] - PIVOT_Y) * angle;
		pos[i] = rest[i] + FLICK_X * h;
		pos[i + 1] = rest[i + 1] - Math.abs(h) * 0.35;
		pos[i + 2] = rest[i + 2] + FLICK_Z * h;
	}
}
