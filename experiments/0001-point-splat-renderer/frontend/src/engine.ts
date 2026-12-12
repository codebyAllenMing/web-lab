// Glue: one frame = sim -> relight -> project -> splat -> bloom -> tone map -> grain -> dot matrix,
// with a timer per stage. Plain TypeScript, no React.

import { type DotMatrix, type DotMode, createDotMatrix } from "@/renderer/dotmatrix";
import { GRAIN_HZ, GRAIN_TILES, applyGrain, createBloom } from "@/renderer/post";
import {
	clear,
	createCamera,
	createRaster,
	hide,
	project,
	splatEmissive,
	splatOpaque,
	toneMapExact,
	toneMapLut,
} from "@/renderer/raster";
import { relight } from "@/scene/lighting";
import { type Scene, placeCamera, updateScene } from "@/scene/room";

export type ToneMode = "lut" | "exact";

export interface Options {
	/** Multiplier for the emissive footprint radius. */
	glow: number;
	dotMode: DotMode;
	/** Tone map through a lookup table, or the exact exp + pow per channel. */
	tone: ToneMode;
	bloom: boolean;
	grain: boolean;
	/** Names of opaque objects / parts and particle systems that are not drawn. */
	hidden: Set<string>;
}

/** All times in milliseconds. */
export interface Stats {
	/** Show state, cat deformation and all particle systems. */
	sim: number;
	/** Per-frame lighting: sum of channel intensity x precomputed response for every opaque point. */
	relight: number;
	project: number;
	splat: number;
	bloom: number;
	tone: number;
	grain: number;
	dots: number;
	total: number;
	opaque: number;
	emissive: number;
	taps: number;
	/** Light channels with a non-zero intensity this frame. */
	channels: number;
}

export function emptyStats(): Stats {
	return {
		sim: 0,
		relight: 0,
		project: 0,
		splat: 0,
		bloom: 0,
		tone: 0,
		grain: 0,
		dots: 0,
		total: 0,
		opaque: 0,
		emissive: 0,
		taps: 0,
		channels: 0,
	};
}

export interface Engine {
	scene: Scene;
	/** Renders the frame for time `t` (seconds, wrapped to the loop). Returns a reused stats object. */
	frame(t: number): Stats;
}

/** Opaque footprint side = spacing in pixels * this. Above 1 so neighbouring samples overlap. */
const OPAQUE_COVER = 1.5;
/** Smallest emissive radius in pixels; below this a moving point flickers between pixels. */
const MIN_GLOW_PX = 1.2;
const EXPOSURE = 1.6;
/** Linear brightness above which a pixel blooms, and how much of the blurred excess is added back. */
const BLOOM_THRESHOLD = 0.55;
const BLOOM_STRENGTH = 0.7;
/** Largest grain change in 8-bit levels. */
const GRAIN_AMOUNT = 5;

export function createEngine(
	canvas: HTMLCanvasElement,
	cols: number,
	rows: number,
	cssWidth: number,
	options: Options,
	scene: Scene,
): Engine {
	const raster = createRaster(cols, rows);
	const dots: DotMatrix = createDotMatrix(canvas, cols, rows, cssWidth);
	const bloom = createBloom(cols, rows);
	const cam = createCamera();
	placeCamera(cam, cols, rows);
	const stats = emptyStats();
	const scratch = new Float32Array(Math.max(scene.opaque.count, scene.emissive.count) * 4);

	function frame(t: number): Stats {
		const { opaque, emissive } = scene;
		const hidden = options.hidden;
		const t0 = performance.now();
		updateScene(scene, t);
		const t1 = performance.now();
		stats.channels = relight(opaque, scene.intensity);
		const t2 = performance.now();

		clear(raster);
		let taps = 0;
		const t3 = performance.now();
		project(cam, opaque.pos, opaque.size, opaque.count, OPAQUE_COVER, scratch);
		for (const name of hidden) {
			const r = scene.ranges[name];
			if (r) hide(scratch, r.start, r.end);
		}
		const t4 = performance.now();
		taps += splatOpaque(raster, scratch, opaque.lit, opaque.count);
		const t5 = performance.now();
		project(cam, emissive.pos, emissive.radius, emissive.count, options.glow, scratch);
		for (const name of hidden) {
			const r = scene.particleRanges[name];
			if (r) hide(scratch, r.start, r.end);
		}
		const t6 = performance.now();
		taps += splatEmissive(raster, scratch, emissive.col, emissive.count, MIN_GLOW_PX * options.glow);
		const t7 = performance.now();

		if (options.bloom) bloom.apply(raster, BLOOM_THRESHOLD, BLOOM_STRENGTH);
		const t8 = performance.now();
		if (options.tone === "lut") toneMapLut(raster, dots.image.data, EXPOSURE);
		else toneMapExact(raster, dots.image.data, EXPOSURE);
		const t9 = performance.now();
		// The tile is chosen from the show time, so grain is also a pure function of t.
		if (options.grain) {
			applyGrain(dots.image.data, cols, rows, Math.floor(scene.show.t * GRAIN_HZ) % GRAIN_TILES, GRAIN_AMOUNT);
		}
		const t10 = performance.now();
		dots.draw(options.dotMode);
		const t11 = performance.now();

		stats.sim = t1 - t0;
		stats.relight = t2 - t1;
		stats.project = t4 - t3 + (t6 - t5);
		stats.splat = t3 - t2 + (t5 - t4) + (t7 - t6);
		stats.bloom = t8 - t7;
		stats.tone = t9 - t8;
		stats.grain = t10 - t9;
		stats.dots = t11 - t10;
		stats.total = t11 - t0;
		stats.opaque = opaque.count;
		stats.emissive = emissive.count;
		stats.taps = taps;
		return stats;
	}

	return { scene, frame };
}
