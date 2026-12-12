// Composes the scene: which objects and particle systems exist, in which order they are built,
// and what happens every frame. Adding or removing something from the room happens here.
//
//   buildScene(scale)     once: geometry -> tagged opaque points with light responses
//   updateScene(scene, t) per frame: show state from the timetable, deformers, particles
// Relighting is a separate step (lighting.ts) so the engine can time it on its own.

import { GRAIN_HZ, GRAIN_TILES } from "@/renderer/post";
import { type Camera, lookAt } from "@/renderer/raster";
import { score } from "@/score/score";
import { type ShowState, createShowState, lastActivity, sampleShow } from "@/score/show";
import { type Timetable, buildTimetable } from "@/score/timetable";
import { type OpaquePoints, type Range, PointBuilder } from "@/scene/builder";
import { CAMERA } from "@/scene/layout";
import { CHANNELS, createRespond, intensities } from "@/scene/lighting";
import { buildArmchair } from "@/scene/objects/armchair";
import { buildBookshelf } from "@/scene/objects/bookshelf";
import { animateCat, buildCat } from "@/scene/objects/cat";
import { buildFireplace } from "@/scene/objects/fireplace";
import { buildGarland } from "@/scene/objects/garland";
import { buildLights } from "@/scene/objects/lights";
import { buildPresents } from "@/scene/objects/presents";
import { buildRug } from "@/scene/objects/rug";
import { buildBeams, buildCeiling, buildFloor, buildWalls } from "@/scene/objects/shell";
import { buildSideTable } from "@/scene/objects/sideTable";
import { buildTree } from "@/scene/objects/tree";
import { buildWindow } from "@/scene/objects/window";
import { buildWreath } from "@/scene/objects/wreath";
import { createBulbs } from "@/scene/particles/bulbs";
import { createEmbers } from "@/scene/particles/embers";
import { createFire } from "@/scene/particles/fire";
import { createGlows } from "@/scene/particles/glows";
import { createSnow } from "@/scene/particles/snow";
import { createSparks } from "@/scene/particles/sparks";
import { createStarburst } from "@/scene/particles/starburst";
import { createSteam } from "@/scene/particles/steam";
import type { EmissivePoints, ParticleSystem } from "@/scene/particles/types";
import { STRING_BULBS } from "@/scene/string";

const OBJECTS: ((b: PointBuilder) => void)[] = [
	buildWalls,
	buildFloor,
	buildCeiling,
	buildBeams,
	buildFireplace,
	buildGarland,
	buildWreath,
	buildWindow,
	buildTree,
	buildPresents,
	buildLights,
	buildBookshelf,
	buildRug,
	buildArmchair,
	buildSideTable,
	buildCat,
];

function createSystems(scale: number): ParticleSystem[] {
	return [
		createFire(scale),
		createEmbers(scale),
		createSparks(),
		createStarburst(),
		createSnow(scale),
		createSteam(scale),
		createBulbs(),
		createGlows(),
	];
}

export interface Scene {
	scale: number;
	opaque: OpaquePoints;
	/** Opaque point ranges by tag: "cat", "cat.body", "fireplace.logs", ... */
	ranges: Record<string, Range>;
	emissive: EmissivePoints;
	systems: ParticleSystem[];
	/** Emissive point ranges by particle system name. */
	particleRanges: Record<string, Range>;
	timetable: Timetable;
	/** State of the show for the frame being drawn. Rewritten by updateScene(). */
	show: ShowState;
	/** Light channel intensities for the frame being drawn. */
	intensity: Float32Array;
	/** Milliseconds the build took. */
	buildMs: number;
}

export const timetable = buildTimetable(score);
if ((timetable.loop * GRAIN_HZ) % GRAIN_TILES !== 0) {
	console.warn("Loop length: the film grain does not repeat a whole number of times; the seam will flicker.");
}
if (lastActivity(timetable) > timetable.loop) {
	console.warn("Timetable: something is still fading at the end of the loop; the seam will jump.");
}

export function buildScene(scale: number): Scene {
	const t0 = performance.now();
	const b = new PointBuilder(scale, CHANNELS, createRespond(STRING_BULBS));
	for (const build of OBJECTS) build(b);

	const systems = createSystems(scale);
	const particleRanges: Record<string, Range> = {};
	let count = 0;
	for (const s of systems) {
		particleRanges[s.name] = { start: count, end: count + s.count };
		count += s.count;
	}
	return {
		scale,
		opaque: b.finish(),
		ranges: b.ranges,
		emissive: { count, pos: new Float32Array(count * 3), col: new Float32Array(count * 3), radius: new Float32Array(count) },
		systems,
		particleRanges,
		timetable,
		show: createShowState(),
		intensity: new Float32Array(CHANNELS),
		buildMs: performance.now() - t0,
	};
}

/** Everything that depends on time except the relight. `t` is in seconds, any value (wrapped to the loop). */
export function updateScene(scene: Scene, t: number): void {
	const show = scene.show;
	sampleShow(scene.timetable, t, show);
	intensities(show, scene.intensity);
	animateCat(scene.opaque, scene.ranges, show);
	for (const s of scene.systems) s.write(scene.emissive, scene.particleRanges[s.name].start, show);
}

/** The camera does not move. */
export function placeCamera(cam: Camera, w: number, h: number): void {
	const [ex, ey, ez] = CAMERA.eye;
	const [tx, ty, tz] = CAMERA.target;
	lookAt(cam, ex, ey, ez, tx, ty, tz, CAMERA.fovY, w, h);
}
