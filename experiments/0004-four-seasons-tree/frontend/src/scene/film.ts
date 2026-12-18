// Film mode: the camera as a function of the clock. A list of shots, each a move from one pose to another over a
// window of the opening growth (seconds) or of the year; between shots, a cut. Nothing is kept from frame to frame,
// so the slider, `?year=` and a video frame all land on the same picture.
//
// The loop: the shot that holds the seam runs from late winter across year 0 into the first blossoms, one move, so the
// seam is inside a shot. The growth ends on that shot's pose at year 0, so the opening runs into the year without a
// cut.

import { type PerspectiveCamera, Vector3 } from "three";
import { DRIFT_DIRECTION, dusk, smoothstep, summerEvening, YEAR_SECONDS } from "@/scene/calendar";
import { createEnvironment, environmentAt } from "@/scene/seasons";
import { type FollowedItem, itemPosition } from "@/scene/timetable";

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
	/**
	 * The shot's light and grade, applied after the scene is rendered: exposure in stops, warmth (−1 cool to 1
	 * warm), saturation and contrast (1 = unchanged), bloom strength. The sun and sky stay the clock's (free mode
	 * shares them); a shot lights its picture the way a film is graded, shot by shot.
	 */
	exposure: number;
	warmth: number;
	saturation: number;
	contrast: number;
	bloom: number;
};

/**
 * Points that must stay inside the safe area during a shot: the foot of the trunk, the top of the tree, the leaf
 * being followed.
 */
type Keep = "base" | "top" | "leaf";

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
	/** Follows the chosen leaf (setFollowedLeaf) instead of moving from pose to pose; the poses give lens and look. */
	follow?: boolean;
};

/** Height of the tree the poses were set for (seed 1). */
const REFERENCE_HEIGHT = 7;

const pose = (p: Partial<Pose> & Pick<Pose, "azimuth" | "distance" | "height">): Pose => ({
	lookHeight: 3.2,
	lookSide: 0,
	fov: 40,
	aperture: 0.003,
	focusNear: 0,
	exposure: 0,
	warmth: 0,
	saturation: 1,
	contrast: 1.05,
	bloom: 0.7,
	...p,
});

type Camera = Partial<Pose> & Pick<Pose, "azimuth" | "distance" | "height">;
type Look = Partial<Pick<Pose, "exposure" | "warmth" | "saturation" | "contrast" | "bloom">>;

/** A shot: the camera's move, and one light and grade for both ends of it. */
const shot = (name: string, start: number, end: number, from: Camera, to: Camera, look: Look, keep: Keep[]): Shot => ({
	name,
	start,
	end,
	from: pose({ ...from, ...look }),
	to: pose({ ...to, ...look }),
	keep,
});

/** The shot across the seam: snow melting, bare wood, buds opening. */
const seamShot = shot(
	"thaw",
	0.93,
	1.07,
	{ azimuth: -14, distance: 22, height: 1.8, lookHeight: 3.4 },
	{ azimuth: 8, distance: 16.5, height: 2.6, lookHeight: 3.6 },
	{ warmth: -0.25, saturation: 0.9 },
	["base", "top"],
);

/** The year, in order; the last one ends where the seam shot starts. */
const yearShots: Shot[] = [
	seamShot,
	shot(
		"blossom",
		0.07,
		0.14,
		{ azimuth: -22, distance: 9.5, height: 4.4, lookHeight: 4.8, lookSide: -1.5, fov: 30, aperture: 0.008 },
		{ azimuth: -48, distance: 8.5, height: 4.8, lookHeight: 5, lookSide: -1, fov: 30, aperture: 0.008 },
		{ exposure: 0.15, warmth: 0.12, saturation: 1.05 },
		[],
	),
	// Focus pulled from the petals falling near the camera back to the tree. Looking up, but not so far that the foot
	// of the trunk leaves the safe area (it did at 3.6 to 3.8).
	shot(
		"petals",
		0.14,
		0.24,
		{ azimuth: 20, distance: 12, height: 0.9, lookHeight: 3.3, fov: 38, aperture: 0.01, focusNear: 7 },
		{ azimuth: 48, distance: 11, height: 1.1, lookHeight: 3.2, fov: 38, aperture: 0.01 },
		{ exposure: 0.1, warmth: 0.12, saturation: 1.05 },
		["base"],
	),
	shot(
		"leaves",
		0.24,
		summerEvening.falls[0],
		{ azimuth: 70, distance: 15, height: 3, lookHeight: 3.5 },
		{ azimuth: 100, distance: 14, height: 3.4, lookHeight: 3.7 },
		{ saturation: 1.05 },
		["base", "top"],
	),
	shot(
		"into the light",
		summerEvening.falls[0],
		summerEvening.falls[1],
		{ azimuth: 112, distance: 6.5, height: 1.1, lookHeight: 6, fov: 52, aperture: 0.006 },
		{ azimuth: 130, distance: 6, height: 1.1, lookHeight: 6.6, fov: 52, aperture: 0.006 },
		{ warmth: 0.25, contrast: 1.12, bloom: 0.8 },
		[],
	),
	// Summer evening (summerEvening in calendar.ts): low, into the setting sun, fireflies near the camera out of focus.
	// It ends with this shot: the next opens on day.
	shot(
		"fireflies",
		summerEvening.falls[1],
		summerEvening.ends,
		{ azimuth: 96, distance: 9, height: 0.8, lookHeight: 1.9, fov: 42, aperture: 0.012 },
		{ azimuth: 110, distance: 8, height: 0.9, lookHeight: 2.1, fov: 42, aperture: 0.012 },
		{ warmth: 0.2, contrast: 1.1, saturation: 1.05, bloom: 0.9 },
		["base"],
	),
	shot(
		"turning",
		summerEvening.ends,
		0.55,
		{ azimuth: -82, distance: 20, height: 2.6, lookHeight: 3.3 },
		{ azimuth: -44, distance: 18, height: 2.8, lookHeight: 3.4 },
		{ warmth: 0.3 },
		["base", "top"],
	),
	// Focus pulled from the leaves lying near the camera to the trunk.
	shot(
		"leaves fall",
		0.55,
		0.64,
		{ azimuth: 96, distance: 10.5, height: 0.5, lookHeight: 2.4, fov: 36, aperture: 0.008, focusNear: 5 },
		{ azimuth: 112, distance: 9.5, height: 0.6, lookHeight: 2.6, fov: 36, aperture: 0.008 },
		{ warmth: 0.4, contrast: 1.1, saturation: 1.1 },
		["base"],
	),
	// One leaf, followed from its twig to the ground (placeFollowCamera). Without a leaf (before the timetables
	// arrive), these poses: low, at the edge of the crown. Shallow focus, as a close lens: at 0.014 the leaves around
	// it were as sharp as it and it was lost among them.
	{
		...shot(
			"one leaf",
			0.64,
			0.7,
			{ azimuth: 60, distance: 7, height: 0.6, lookHeight: 1.5, fov: 34, aperture: 0.045 },
			{ azimuth: 70, distance: 6.5, height: 0.5, lookHeight: 1, fov: 34, aperture: 0.045 },
			{ warmth: 0.4, contrast: 1.1, saturation: 1.1 },
			["leaf"],
		),
		follow: true,
	},
	// Focus on the tree: the flakes near the camera are discs.
	shot(
		"first snow",
		0.7,
		0.8,
		{ azimuth: 200, distance: 13, height: 2, lookHeight: 3, fov: 36, aperture: 0.016 },
		{ azimuth: 226, distance: 12.5, height: 2.3, lookHeight: 3.2, fov: 36, aperture: 0.016 },
		{ warmth: -0.35, saturation: 0.85 },
		["base"],
	),
	shot(
		"winter sun",
		0.8,
		0.93,
		{ azimuth: 128, distance: 19, height: 1.4, lookHeight: 4 },
		{ azimuth: 146, distance: 17, height: 1.6, lookHeight: 4.2 },
		{ exposure: 0.1, warmth: -0.2, contrast: 1.08, saturation: 0.85, bloom: 0.8 },
		["base", "top"],
	),
];

/**
 * Stops the camera opens up by as the summer evening falls, on top of each shot's own exposure: the scene's light
 * drops 3.5 stops, and "into the light", which sees the evening fall, ended almost black. Before, the fireflies shot
 * had a fixed 0.6 of its own.
 */
const EVENING_EXPOSURE = 0.8;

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
const growthStart = pose({
	azimuth: 28,
	distance: 4.5,
	height: 0.6,
	lookHeight: 1.6,
	fov: 50,
	aperture: 0.005,
	warmth: -0.1,
});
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
	/** The light and grade of the moment (see Pose). */
	look: Pick<Pose, "exposure" | "warmth" | "saturation" | "contrast" | "bloom">;
};
const frame: FilmFrame = {
	focus: 1,
	aperture: 0,
	subject: new Vector3(),
	keep: [],
	shot: "",
	look: { exposure: 0, warmth: 0, saturation: 1, contrast: 1, bloom: 0.7 },
};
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
	const followShot = !growing && shotAt(year).shot.follow && followed !== null;
	if (followShot && followed) return placeFollowCamera(camera, followed, year, keep, treeHeight);
	const scale = treeHeight / REFERENCE_HEIGHT;
	const a = (current.azimuth * Math.PI) / 180;
	right.set(Math.cos(a), 0, -Math.sin(a));
	target.set(0, current.lookHeight * scale, 0).addScaledVector(right, current.lookSide * scale);
	const d = current.distance * scale;
	camera.position.set(Math.sin(a) * d, current.height * scale, Math.cos(a) * d);
	camera.lookAt(target);
	applyLens(camera);
	frame.subject.subVectors(camera.position, target).normalize().multiplyScalar(current.focusNear * scale).add(target);
	frame.focus = camera.position.distanceTo(frame.subject);
	applyLook(year);
	treeTop.set(0, treeHeight, 0);
	frame.keep.length = 0;
	for (const k of keep) if (k !== "leaf") frame.keep.push(k === "base" ? treeBase : treeTop);
	return frame;
}

function applyLens(camera: PerspectiveCamera) {
	if (camera.fov !== current.fov) {
		camera.fov = current.fov;
		camera.updateProjectionMatrix();
	}
}

function applyLook(year: number) {
	frame.aperture = current.aperture;
	frame.look.exposure = current.exposure + EVENING_EXPOSURE * dusk(year);
	frame.look.warmth = current.warmth;
	frame.look.saturation = current.saturation;
	frame.look.contrast = current.contrast;
	frame.look.bloom = current.bloom;
}

let followed: FollowedItem | null = null;

/** The leaf the "one leaf" shot follows (chosen by the stage when the timetables arrive), or none. */
export function setFollowedLeaf(leaf: FollowedItem | null) {
	followed = leaf;
}

const environment = createEnvironment();
const wind = new Vector3();
const path = new Vector3();
const leaf = new Vector3();
const outward = new Vector3();
/**
 * Metres from the leaf's path to the camera, outward from the trunk; and the camera's height against the leaf: below
 * it on the twig (the leaf against the sky), above it on the ground.
 */
const FOLLOW_DISTANCE = 2.4;
const FOLLOW_BELOW = -0.8;
/** On the ground: from above, the leaf lying flat; at 0.35 m it was edge-on, a line. */
const FOLLOW_ABOVE = 1;
/** How much of the leaf's swing the camera turns with: none was a leaf 240 px off centre, all of it a shaking view. */
const FOLLOW_SWING = 0.5;
/** Share of a fall over which the look eases in at the let-go and out at the landing. */
const SOFT = 0.12;

/** The leaf's wind at a moment, as the shader gets it (stage.ts: uWind). */
export function windAt(out: Vector3, year: number): Vector3 {
	environmentAt(year, environment, true);
	return out.set(DRIFT_DIRECTION[0], 0, DRIFT_DIRECTION[1]).multiplyScalar(environment.wind);
}

/**
 * Following a falling leaf. The camera looks at the leaf's path and half its swing from side to side (following all
 * of it shook the picture), and moves along that path a little behind and ahead of
 * it: starting about a third of a fall before the leaf lets go and settling after it lands, so it neither starts nor
 * stops at once. It stands outward from the trunk, so the crown is behind the leaf. Focus is on the leaf itself.
 */
function placeFollowCamera(
	camera: PerspectiveCamera,
	item: FollowedItem,
	year: number,
	keep: Keep[],
	treeHeight: number,
): FilmFrame {
	windAt(wind, year);
	const fallTime = Math.max(item.anchor.y, 0) / item.speed;
	const u = ((year - item.letGo) * YEAR_SECONDS) / fallTime;
	const progress = smoothstep(-0.3, 1.3, u);
	itemPosition(path, item, item.letGo + (progress * fallTime) / YEAR_SECONDS, wind, false);
	outward.set(item.anchor.x, 0, item.anchor.z).normalize();
	camera.position.copy(path).addScaledVector(outward, FOLLOW_DISTANCE);
	camera.position.y += FOLLOW_BELOW + (FOLLOW_ABOVE - FOLLOW_BELOW) * progress;
	// The leaf starts falling at full speed and stops dead (a time-lapse timetable); a camera turning with it turned
	// with a jolt at both moments (2656 °/s² at the landing). So the camera looks at where the leaf is at a softened
	// time: still before it lets go, easing into the fall and out of it at the ground. Half the swing, none of the
	// sway on the twig (the leaf jumps by that sway, a few centimetres, when animate() switches formula).
	const soft = (x: number) => (x <= -SOFT ? 0 : x >= SOFT ? x : (x + SOFT) ** 2 / (4 * SOFT));
	const looked = item.letGo + ((soft(u) - soft(u - 1)) * fallTime) / YEAR_SECONDS;
	itemPosition(target, item, looked, wind, false);
	itemPosition(leaf, item, looked, wind, true);
	target.lerp(leaf, FOLLOW_SWING);
	itemPosition(leaf, item, year, wind, true);
	camera.lookAt(target);
	applyLens(camera);
	frame.subject.copy(leaf);
	frame.focus = camera.position.distanceTo(leaf);
	applyLook(year);
	treeTop.set(0, treeHeight, 0);
	frame.keep.length = 0;
	for (const k of keep) frame.keep.push(k === "leaf" ? leaf : k === "base" ? treeBase : treeTop);
	return frame;
}
