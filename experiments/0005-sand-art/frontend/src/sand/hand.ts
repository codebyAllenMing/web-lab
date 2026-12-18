import { PLATE_W, type Gesture } from "@/sand/strokes";

/**
 * A right hand over the lightbox, as the viewer above sees it: a silhouette against the light. A pose is data (the
 * live pointer drives it now; the opening performance will drive the same pose), turned into capsules on the plate
 * (mm) that the lightbox shader draws as one smooth shape.
 */
export interface HandPose {
	gesture: Gesture;
	/** Contact point on the plate, mm. */
	x: number;
	y: number;
	/** Gesture width (palm width, blade length, ...), mm. */
	width: number;
	/** Direction the fingers point, radians (0 = +x, plate y up). */
	angle: number;
	/** Side of the hand only: +1 or -1, the side the thumb (and the palm) faces. */
	thumb: number;
	/** Touching the sand: a crisp edge; lifted: softer. */
	down: boolean;
}

/** One capsule: segment a-b, radius r, plate mm. */
export interface Capsule {
	ax: number;
	ay: number;
	bx: number;
	by: number;
	r: number;
}

export const MAX_CAPSULES = 10;

/** Where the performer's right shoulder is (below the plate's bottom edge, right of centre), plate mm. */
export const SHOULDER = { x: PLATE_W * 0.62, y: -260 };

/** Direction the fingers point when the hand reaches from the shoulder to (x, y). */
export function reachAngle(x: number, y: number) {
	return Math.atan2(y - SHOULDER.y, x - SHOULDER.x);
}

type Local = [number, number, number, number, number];

/**
 * Local frame: origin at the contact point, +y along the fingers, +x toward the little finger (right hand, palm down).
 */
function localCapsules(pose: HandPose): Local[] {
	switch (pose.gesture) {
		case "fingertip":
			// Index finger pointing down to the sand, the others curled into a loose fist.
			return [
				[0, -5, -3, -60, 8],
				[-6, -70, 32, -78, 15],
				[2, -96, 24, -100, 30],
				[-26, -92, -19, -64, 10],
				[14, -124, 34, -260, 30],
				[34, -260, 50, -480, 36],
			];
		case "palm": {
			// Flat hand, fingers together; scaled so the palm is as wide as the gesture.
			const k = pose.width / 80;
			const list: Local[] = [
				[-17, -30, -15, 22, 22],
				[15, -30, 13, 20, 20],
				[-25, 38, -27, 98, 9],
				[-8, 42, -8, 108, 9.5],
				[9, 40, 11, 102, 9],
				[25, 32, 29, 84, 8],
				[-36, -26, -52, 14, 11],
				[0, -52, 8, -260, 31],
				[8, -260, 16, -480, 36],
			];
			return list.map(([ax, ay, bx, by, r]) => [ax * k, ay * k, bx * k, by * k, r * k]);
		}
		case "side": {
			// On its edge: from above, a narrow shape along the blade, the thumb on the side the palm faces.
			const h = pose.width / 2;
			const t = pose.thumb;
			return [
				[0, -h + 6, 0, h - 6, 13],
				[t * 7, -h + 12, t * 11, -h + 34, 11],
				[0, -h - 4, 6, -h - 220, 30],
				[6, -h - 220, 14, -h - 440, 35],
			];
		}
		case "sprinkle":
			// A fist pinching sand; the grains fall from its little-finger end, over the contact point.
			return [
				[-40, 22, 4, 18, 16],
				[-26, 0, 0, -6, 26],
				[-48, 4, -36, 30, 10],
				[-8, -30, 12, -250, 31],
				[12, -250, 28, -470, 36],
			];
	}
}

/** The pose as capsules on the plate. */
export function handCapsules(pose: HandPose): Capsule[] {
	const fx = Math.cos(pose.angle);
	const fy = Math.sin(pose.angle);
	// Local +x (toward the little finger) is the finger direction turned clockwise.
	const rx = fy;
	const ry = -fx;
	const at = (x: number, y: number) => [pose.x + x * rx + y * fx, pose.y + x * ry + y * fy];
	return localCapsules(pose)
		.slice(0, MAX_CAPSULES)
		.map(([ax, ay, bx, by, r]) => {
			const [wax, way] = at(ax, ay);
			const [wbx, wby] = at(bx, by);
			return { ax: wax, ay: way, bx: wbx, by: wby, r };
		});
}
