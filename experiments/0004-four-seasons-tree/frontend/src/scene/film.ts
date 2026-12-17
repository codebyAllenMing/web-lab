// Film mode: the camera as a function of the clock. A list of shots, each a move from one pose to another over a
// window of the opening growth (seconds) or of the year; between shots, a cut. Nothing is kept from frame to frame,
// so the slider, `?year=` and a video frame all land on the same picture.
//
// The loop: the shot that holds the seam runs from late winter across year 0 into the first blossoms, one move, so the
// seam is inside a shot. The growth ends on that shot's pose at year 0, so the opening runs into the year without a
// cut.

import { type PerspectiveCamera, Vector3 } from "three";
import { smoothstep } from "@/scene/calendar";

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
};

type Shot = {
	name: string;
	/** Window in years (in seconds for the growth); `end` may pass 1 to run across the seam. */
	start: number;
	end: number;
	from: Pose;
	to: Pose;
};

/** Height of the tree the poses were set for (seed 1). */
const REFERENCE_HEIGHT = 7;

const pose = (p: Partial<Pose> & Pick<Pose, "azimuth" | "distance" | "height">): Pose => ({
	lookHeight: 3.2,
	lookSide: 0,
	fov: 40,
	...p,
});

/** The shot across the seam: snow melting, bare wood, buds opening. */
const seamShot: Shot = {
	name: "thaw",
	start: 0.93,
	end: 1.07,
	from: pose({ azimuth: -14, distance: 22, height: 1.8, lookHeight: 3.4 }),
	to: pose({ azimuth: 8, distance: 16.5, height: 2.6, lookHeight: 3.6 }),
};

/** The year, in order; the last one ends where the seam shot starts. */
const yearShots: Shot[] = [
	seamShot,
	{
		name: "blossom",
		start: 0.07,
		end: 0.14,
		from: pose({ azimuth: -22, distance: 9.5, height: 4.4, lookHeight: 4.8, lookSide: -1.5, fov: 30 }),
		to: pose({ azimuth: -48, distance: 8.5, height: 4.8, lookHeight: 5, lookSide: -1, fov: 30 }),
	},
	{
		name: "petals",
		start: 0.14,
		end: 0.24,
		from: pose({ azimuth: 20, distance: 12, height: 0.9, lookHeight: 3.6, fov: 38 }),
		to: pose({ azimuth: 48, distance: 11, height: 1.1, lookHeight: 3.8, fov: 38 }),
	},
	{
		name: "leaves",
		start: 0.24,
		end: 0.31,
		from: pose({ azimuth: 70, distance: 15, height: 3, lookHeight: 3.5 }),
		to: pose({ azimuth: 100, distance: 14, height: 3.4, lookHeight: 3.7 }),
	},
	{
		name: "into the light",
		start: 0.31,
		end: 0.42,
		from: pose({ azimuth: 112, distance: 6.5, height: 1.1, lookHeight: 6, fov: 52 }),
		to: pose({ azimuth: 130, distance: 6, height: 1.1, lookHeight: 6.6, fov: 52 }),
	},
	{
		name: "turning",
		start: 0.42,
		end: 0.55,
		from: pose({ azimuth: -82, distance: 20, height: 2.6, lookHeight: 3.3 }),
		to: pose({ azimuth: -44, distance: 18, height: 2.8, lookHeight: 3.4 }),
	},
	{
		name: "leaves fall",
		start: 0.55,
		end: 0.7,
		from: pose({ azimuth: 96, distance: 10.5, height: 0.5, lookHeight: 2.4, fov: 36 }),
		to: pose({ azimuth: 112, distance: 9.5, height: 0.6, lookHeight: 2.6, fov: 36 }),
	},
	{
		name: "first snow",
		start: 0.7,
		end: 0.8,
		from: pose({ azimuth: 200, distance: 13, height: 2, lookHeight: 3, fov: 36 }),
		to: pose({ azimuth: 226, distance: 12.5, height: 2.3, lookHeight: 3.2, fov: 36 }),
	},
	{
		name: "winter sun",
		start: 0.8,
		end: 0.93,
		from: pose({ azimuth: 128, distance: 19, height: 1.4, lookHeight: 4 }),
		to: pose({ azimuth: 146, distance: 17, height: 1.6, lookHeight: 4.2 }),
	},
];

/** Eased, but still moving at the cut: half linear, half smoothstep. */
const ease = (t: number) => 0.5 * t + 0.5 * smoothstep(0, 1, t);

function blend(out: Pose, a: Pose, b: Pose, t: number): Pose {
	for (const key of Object.keys(a) as (keyof Pose)[]) out[key] = a[key] + (b[key] - a[key]) * t;
	return out;
}

function poseInShot(out: Pose, shot: Shot, at: number): Pose {
	return blend(out, shot.from, shot.to, ease(Math.min(1, Math.max(0, (at - shot.start) / (shot.end - shot.start)))));
}

/** The opening: from the foot of the trunk, rising with the growth, out to the seam shot at year 0. */
const growthShot = (growSeconds: number): Shot => ({
	name: "growth",
	start: 0,
	end: growSeconds,
	from: pose({ azimuth: 28, distance: 4.5, height: 0.6, lookHeight: 1.6, fov: 50 }),
	to: poseInShot(pose({ azimuth: 0, distance: 0, height: 0 }), seamShot, 1),
});

function shotAt(year: number): { shot: Shot; at: number } {
	for (const shot of yearShots) {
		if (year >= shot.start && year < shot.end) return { shot, at: year };
		if (shot.end > 1 && year + 1 < shot.end) return { shot, at: year + 1 };
	}
	return { shot: seamShot, at: year };
}

/** Years at which a cut falls, for measuring: frames on either side of one are not a smooth change. */
export const filmCuts = yearShots.filter((shot) => shot !== seamShot).map((shot) => shot.start);

export function shotName(growing: boolean, year: number): string {
	return growing ? "growth" : shotAt(year).shot.name;
}

const current = pose({ azimuth: 0, distance: 0, height: 0 });
const target = new Vector3();
const right = new Vector3();

/** Sets the camera for a moment: `growSeconds` while the tree grows (of `growTotal`), else the year. */
export function placeFilmCamera(
	camera: PerspectiveCamera,
	treeHeight: number,
	growing: boolean,
	growSeconds: number,
	growTotal: number,
	year: number,
) {
	if (growing) {
		const shot = growthShot(growTotal);
		// Close to the trunk while it rises, out to the whole tree as the twigs come.
		blend(current, shot.from, shot.to, smoothstep(0.2, 1, growSeconds / growTotal));
	} else {
		const { shot, at } = shotAt(year);
		poseInShot(current, shot, at);
	}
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
}
