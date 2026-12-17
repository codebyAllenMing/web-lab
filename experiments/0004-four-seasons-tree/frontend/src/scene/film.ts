// Film mode: the camera as a function of the clock. A list of shots, each a move from one pose to another over a
// window of the opening growth (seconds) or of the year; between shots, a cut. Nothing is kept from frame to frame,
// so the slider, `?year=` and a video frame all land on the same picture.
//
// The loop: the shot that holds the seam runs from late winter across year 0 into the first blossoms, one move, so the
// seam is inside a shot. The growth ends on that shot's pose at year 0, so the opening runs into the year without a
// cut.

import { type PerspectiveCamera, Vector3 } from "three";
import { smoothstep, YEAR_SECONDS } from "@/scene/calendar";

/**
 * Where the camera stands and looks, for a tree of the reference height (scaled to the tree shown). Azimuth in degrees
 * around the trunk, 0 = +z (where the free camera starts), the sun's azimuth convention of seasons.ts: a camera at
 * the sun's azimuth + 180 looks into the light.
 */
export type Pose = {
	azimuth: number;
	distance: number;
	height: number;
	/** Height of the point looked at, on the trunk's axis... */
	lookHeight: number;
	/** ...moved this far to the camera's right. */
	lookSide: number;
	/** Vertical field of view, degrees. */
	fov: number;
	/**
	 * Depth of field: blur of a point at infinity, as a share of the frame's height (0 = all sharp). The focus is
	 * on the subject: the point looked at, moved `focusNear` metres toward the camera. Moving `focusNear` within a
	 * shot pulls focus.
	 */
	aperture: number;
	focusNear: number;
};

/** Points of the tree that must stay inside the safe area during a shot: the foot of the trunk, the top. */
type Keep = "base" | "top";

type Shot = {
	name: string;
	/**
	 * Window in years. A shot lasts until the next one starts; `end` (which may pass 1, across the seam) only sets
	 * the pace of the move and must equal the next start.
	 */
	start: number;
	end: number;
	from: Pose;
	to: Pose;
	keep: Keep[];
};

/** Height of the tree the poses were set for (seed 1). */
const REFERENCE_HEIGHT = 7;

const pose = (p: Partial<Pose> & Pick<Pose, "azimuth" | "distance" | "height">): Pose => ({
	lookHeight: 3.2,
	lookSide: 0,
	fov: 40,
	aperture: 0.003,
	focusNear: 0,
	...p,
});

/** The shot across the seam: snow melting, bare wood, buds opening. */
const seamShot: Shot = {
	name: "thaw",
	start: 0.93,
	end: 1.07,
	from: pose({ azimuth: -14, distance: 22, height: 1.8, lookHeight: 3.4 }),
	to: pose({ azimuth: 8, distance: 16.5, height: 2.6, lookHeight: 3.6 }),
	keep: ["base", "top"],
};

/** The year, in order; the last one ends where the seam shot starts. */
const yearShots: Shot[] = [
	seamShot,
	{
		name: "blossom",
		start: 0.07,
		end: 0.14,
		from: pose({
			azimuth: -22,
			distance: 9.5,
			height: 4.4,
			lookHeight: 4.8,
			lookSide: -1.5,
			fov: 30,
			aperture: 0.008,
		}),
		to: pose({ azimuth: -48, distance: 8.5, height: 4.8, lookHeight: 5, lookSide: -1, fov: 30, aperture: 0.008 }),
		keep: [],
	},
	{
		name: "petals",
		start: 0.14,
		end: 0.24,
		// Focus pulled from the petals falling near the camera back to the tree.
		// Looking up, but not so far that the foot of the trunk leaves the safe area (it did at 3.6 to 3.8).
		from: pose({ azimuth: 20, distance: 12, height: 0.9, lookHeight: 3.3, fov: 38, aperture: 0.01, focusNear: 7 }),
		to: pose({ azimuth: 48, distance: 11, height: 1.1, lookHeight: 3.2, fov: 38, aperture: 0.01 }),
		keep: ["base"],
	},
	{
		name: "leaves",
		start: 0.24,
		end: 0.31,
		from: pose({ azimuth: 70, distance: 15, height: 3, lookHeight: 3.5 }),
		to: pose({ azimuth: 100, distance: 14, height: 3.4, lookHeight: 3.7 }),
		keep: ["base", "top"],
	},
	{
		name: "into the light",
		start: 0.31,
		end: 0.42,
		from: pose({ azimuth: 112, distance: 6.5, height: 1.1, lookHeight: 6, fov: 52, aperture: 0.006 }),
		to: pose({ azimuth: 130, distance: 6, height: 1.1, lookHeight: 6.6, fov: 52, aperture: 0.006 }),
		keep: [],
	},
	{
		name: "turning",
		start: 0.42,
		end: 0.55,
		from: pose({ azimuth: -82, distance: 20, height: 2.6, lookHeight: 3.3 }),
		to: pose({ azimuth: -44, distance: 18, height: 2.8, lookHeight: 3.4 }),
		keep: ["base", "top"],
	},
	{
		name: "leaves fall",
		start: 0.55,
		end: 0.7,
		// Focus pulled from the leaves lying near the camera to the trunk.
		from: pose({
			azimuth: 96,
			distance: 10.5,
			height: 0.5,
			lookHeight: 2.4,
			fov: 36,
			aperture: 0.008,
			focusNear: 5,
		}),
		to: pose({ azimuth: 112, distance: 9.5, height: 0.6, lookHeight: 2.6, fov: 36, aperture: 0.008 }),
		keep: ["base"],
	},
	{
		name: "first snow",
		start: 0.7,
		end: 0.8,
		// Focus on the tree: the flakes near the camera are discs.
		from: pose({ azimuth: 200, distance: 13, height: 2, lookHeight: 3, fov: 36, aperture: 0.016 }),
		to: pose({ azimuth: 226, distance: 12.5, height: 2.3, lookHeight: 3.2, fov: 36, aperture: 0.016 }),
		keep: ["base"],
	},
	{
		name: "winter sun",
		start: 0.8,
		end: 0.93,
		from: pose({ azimuth: 128, distance: 19, height: 1.4, lookHeight: 4 }),
		to: pose({ azimuth: 146, distance: 17, height: 1.6, lookHeight: 4.2 }),
		keep: ["base", "top"],
	},
];

/** Eased, but still moving at the cut: half linear, half smoothstep. */
const ease = (t: number) => 0.5 * t + 0.5 * smoothstep(0, 1, t);

function blend(out: Pose, a: Pose, b: Pose, t: number): Pose {
	for (const key of Object.keys(a) as (keyof Pose)[]) out[key] = a[key] + (b[key] - a[key]) * t;
	return out;
}

/**
 * `extend`: before its start, run the move on backwards (at the slope it starts with) instead of holding the first
 * pose; the growth heads for the seam shot that way, and a held pose that suddenly starts moving was a kick of
 * 8.9 m/s² at 4.8 s.
 */
function poseInShot(out: Pose, shot: Shot, at: number, extend = false): Pose {
	const t = (at - shot.start) / (shot.end - shot.start);
	const e = t < 0 && extend ? 0.5 * t : ease(Math.min(1, Math.max(0, t)));
	return blend(out, shot.from, shot.to, e);
}

/** The opening starts at the foot of the trunk. */
const growthStart = pose({ azimuth: 28, distance: 4.5, height: 0.6, lookHeight: 1.6, fov: 50, aperture: 0.005 });
const growthKeep: Keep[] = ["base"];
const seamPose = pose({ azimuth: 0, distance: 0, height: 0 });

/**
 * The shot holding `year`: the last one that starts at or before it, else (early in the year) the one across the seam.
 * Found by starts alone, so there is no gap between shots: comparing with ends left 0.07 − 1e-17 in no shot
 * (0.0699… + 1 rounds to 1.07), and that frame showed the seam shot's first pose.
 */
function shotAt(year: number): { shot: Shot; at: number } {
	let found: Shot | null = null;
	for (const shot of yearShots) if (shot.start <= year && (!found || shot.start > found.start)) found = shot;
	if (found) return { shot: found, at: year };
	return { shot: seamShot, at: year + 1 };
}

/** Years at which a cut falls, for measuring: frames on either side of one are not a smooth change. */
export const filmCuts = yearShots.filter((shot) => shot !== seamShot).map((shot) => shot.start);

export function shotName(growing: boolean, year: number): string {
	return growing ? "growth" : shotAt(year).shot.name;
}

const current = pose({ azimuth: 0, distance: 0, height: 0 });
const target = new Vector3();
const right = new Vector3();

export type FilmFrame = {
	/** Metres from the camera to the subject, and the aperture (see Pose). */
	focus: number;
	aperture: number;
	/** The subject in focus, in world space: what the framing checks keep in the safe area. */
	subject: Vector3;
	/** Points of the tree this shot keeps in the safe area (see Keep). */
	keep: Vector3[];
	shot: string;
};
const frame: FilmFrame = { focus: 1, aperture: 0, subject: new Vector3(), keep: [], shot: "" };
const treeBase = new Vector3();
const treeTop = new Vector3();

/**
 * Sets the camera for a moment: `growSeconds` while the tree grows (of `growTotal`), else the year. Returns the focus
 * (the same object every call).
 */
export function placeFilmCamera(
	camera: PerspectiveCamera,
	treeHeight: number,
	growing: boolean,
	growSeconds: number,
	growTotal: number,
	year: number,
): FilmFrame {
	let keep: Keep[];
	if (growing) {
		// Close to the trunk while it rises, out to the whole tree as the twigs come. It moves toward the seam shot
		// as that shot would be before year 0 (run backwards in time), and arrives at year 0 with the weight flat:
		// position and velocity both those of the seam shot, so the year starts without a jolt.
		poseInShot(seamPose, seamShot, 1 + (growSeconds - growTotal) / YEAR_SECONDS, true);
		blend(current, growthStart, seamPose, smoothstep(0.2, 1, growSeconds / growTotal));
		keep = growthKeep;
	} else {
		const { shot, at } = shotAt(year);
		poseInShot(current, shot, at);
		keep = shot.keep;
	}
	frame.shot = shotName(growing, year);
	const scale = treeHeight / REFERENCE_HEIGHT;
	const a = (current.azimuth * Math.PI) / 180;
	right.set(Math.cos(a), 0, -Math.sin(a));
	target.set(0, current.lookHeight * scale, 0).addScaledVector(right, current.lookSide * scale);
	const d = current.distance * scale;
	camera.position.set(Math.sin(a) * d, current.height * scale, Math.cos(a) * d);
	camera.lookAt(target);
	if (camera.fov !== current.fov) {
		camera.fov = current.fov;
		camera.updateProjectionMatrix();
	}
	frame.subject.subVectors(camera.position, target).normalize().multiplyScalar(current.focusNear * scale).add(target);
	frame.focus = camera.position.distanceTo(frame.subject);
	frame.aperture = current.aperture;
	treeTop.set(0, treeHeight, 0);
	frame.keep.length = 0;
	for (const k of keep) frame.keep.push(k === "base" ? treeBase : treeTop);
	return frame;
}
