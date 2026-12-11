// Glue: one frame = animate -> project -> splat -> tone map -> dot matrix, with a timer per phase.
// Plain TypeScript, no React.

import { type DotMatrix, type DotMode, createDotMatrix } from "./renderer/dotmatrix";
import { type PointObject, projectObjects, splatOpaqueObjects, toObjects } from "./renderer/naive";
import {
	clear,
	createCamera,
	createRaster,
	project,
	splatEmissive,
	splatOpaque,
	toneMapExact,
	toneMapLut,
} from "./renderer/raster";
import { type Scene, animate, buildScene, placeCamera } from "./scene/desk";

export type Storage = "typed" | "objects";
export type ToneMode = "lut" | "exact";

export interface Options {
	/** Multiplier for the emissive footprint radius. */
	glow: number;
	dotMode: DotMode;
	/** Storage used by the opaque pass ("objects" is the deliberately naive variant). */
	storage: Storage;
	/** Tone map through a lookup table, or the exact exp + pow per channel. */
	tone: ToneMode;
}

/** All times in milliseconds. */
export interface Stats {
	sim: number;
	project: number;
	splat: number;
	tone: number;
	dots: number;
	total: number;
	opaque: number;
	emissive: number;
	taps: number;
}

export interface Engine {
	options: Options;
	setScale(scale: number): void;
	/** Renders the frame for absolute time `t` (seconds). Returns a reused stats object. */
	frame(t: number): Stats;
}

/** Opaque footprint side = spacing in pixels * this. Above 1 so neighbouring samples overlap. */
const OPAQUE_COVER = 1.5;
/** Smallest emissive radius in pixels; below this a moving point flickers between pixels. */
const MIN_GLOW_PX = 1.2;
const EXPOSURE = 1.6;

export function createEngine(
	canvas: HTMLCanvasElement,
	cols: number,
	rows: number,
	cssWidth: number,
	options: Options,
	initialScale: number,
): Engine {
	const raster = createRaster(cols, rows);
	const dots: DotMatrix = createDotMatrix(canvas, cols, rows, cssWidth);
	const cam = createCamera();
	const stats: Stats = { sim: 0, project: 0, splat: 0, tone: 0, dots: 0, total: 0, opaque: 0, emissive: 0, taps: 0 };
	let scene: Scene = buildScene(initialScale);
	let scratch = new Float32Array(Math.max(scene.opaque.count, scene.emissive.count) * 4);
	let objects: PointObject[] | null = null;

	function setScale(scale: number): void {
		if (scale === scene.scale) return;
		scene = buildScene(scale);
		scratch = new Float32Array(Math.max(scene.opaque.count, scene.emissive.count) * 4);
		objects = null;
	}

	function frame(t: number): Stats {
		const { opaque, emissive } = scene;
		const t0 = performance.now();
		const lampOn = animate(scene, t);
		placeCamera(cam, t, cols, rows);
		const t1 = performance.now();

		clear(raster);
		let taps = 0;
		let tProject = 0;
		const t2 = performance.now();
		let t3: number;
		if (options.storage === "typed") {
			project(cam, opaque.pos, opaque.size, opaque.count, OPAQUE_COVER, scratch);
			t3 = performance.now();
			taps += splatOpaque(raster, scratch, opaque.col, opaque.count, lampOn);
		} else {
			objects ??= toObjects(opaque.pos, opaque.col, opaque.size, opaque.count);
			const projected = projectObjects(cam, objects, OPAQUE_COVER);
			t3 = performance.now();
			taps += splatOpaqueObjects(raster, projected, lampOn);
		}
		tProject += t3 - t2;
		const t4 = performance.now();
		project(cam, emissive.pos, emissive.radius, emissive.count, options.glow, scratch);
		const t5 = performance.now();
		tProject += t5 - t4;
		taps += splatEmissive(raster, scratch, emissive.col, emissive.count, MIN_GLOW_PX * options.glow);
		const t6 = performance.now();

		if (options.tone === "lut") toneMapLut(raster, dots.image.data, EXPOSURE);
		else toneMapExact(raster, dots.image.data, EXPOSURE);
		const t7 = performance.now();
		dots.draw(options.dotMode);
		const t8 = performance.now();

		stats.sim = t1 - t0;
		stats.project = tProject;
		stats.splat = t6 - t1 - tProject;
		stats.tone = t7 - t6;
		stats.dots = t8 - t7;
		stats.total = t8 - t0;
		stats.opaque = opaque.count;
		stats.emissive = emissive.count;
		stats.taps = taps;
		return stats;
	}

	return { options, setScale, frame };
}
