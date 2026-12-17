// Renderer, camera, the clock and the render loop. One number, `year`, decides everything drawn in a frame: every
// frame only sets uniforms from it. A new tree first grows (the opening), then the year runs and repeats.
// The tree is built here; every timetable is built in a worker while the tree grows.

import {
	ACESFilmicToneMapping,
	type BufferGeometry,
	Color,
	DataUtils,
	DirectionalLight,
	Fog,
	Group,
	HalfFloatType,
	HemisphereLight,
	InstancedBufferAttribute,
	InstancedMesh,
	LineSegments,
	Mesh,
	MeshStandardMaterial,
	PCFShadowMap,
	PerspectiveCamera,
	Scene,
	type ShaderMaterial,
	Vector2,
	Vector3,
	WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createBark, GROW_TIP } from "@/scene/bark";
import {
	DRIFT_DIRECTION,
	leafLightBlend,
	smoothstep,
	snowfall as snowfallAt,
	snowOnWood,
	timing,
	YEAR_SECONDS,
} from "@/scene/calendar";
import {
	createFoliageDepthMaterial,
	createFoliageMaterial,
	createQuad,
	type FoliageKind,
	updateFoliage,
} from "@/scene/foliage-material";
import { createSkyEnvironment } from "@/scene/environment";
import { filmCuts, placeFilmCamera } from "@/scene/film";
import { AUREOLE, createGround, createSky } from "@/scene/landscape";
import { createPost } from "@/scene/post";
import { createEnvironment, environmentAt } from "@/scene/seasons";
import { quads, SNOWFLAKES } from "@/scene/sizes";
import { createSnowfall, type Snowfall } from "@/scene/snowfall";
import {
	createBlossomTexture,
	createFlakeTexture,
	createLeafTexture,
	createPetalTexture,
} from "@/scene/textures";
import type { TimedSet } from "@/scene/timetable";
import type { TimetableRequest, TimetableResult } from "@/scene/timetable.worker";
import { growTree } from "@/scene/tree";
import { buildTubes, buildTwigs } from "@/scene/tree-geometry";

export type StageStats = {
	seed: number;
	branches: number;
	leaves: number;
	blossoms: number;
	petals: number;
	/** Milliseconds to grow the tree and build its geometry. */
	treeMs: number;
	/** Milliseconds the worker took for the timetables; null until they arrive. */
	timetableMs: number | null;
	drawCalls: number;
	triangles: number;
};

export type BenchResult = {
	year: number;
	frames: number;
	width: number;
	height: number;
	/** Draw calls and triangles of one frame, the shadow pass included. */
	drawCalls: number;
	triangles: number;
	/** Milliseconds to set the uniforms and hand the frame to WebGL, without waiting for the GPU. */
	submitMedian: number;
	/** Milliseconds per frame waiting for the GPU to finish (a 1-pixel readPixels after each): the real cost. */
	fullMedian: number;
	fullP95: number;
	/** Rendering the environment from the sky: keys per year, and milliseconds per render (GPU finished). */
	envKeys: number;
	envMedian: number;
};

export type FilmSample = {
	seconds: number;
	shot: string;
	position: [number, number, number];
	/** Unit vector the camera looks along. */
	direction: [number, number, number];
	fov: number;
	focus: number;
	aperture: number;
	/** The subject in normalised device coordinates (−1 to 1), and whether it is in front of the camera. */
	subject: [number, number];
	inFront: boolean;
	/** The points this shot keeps in the safe area, the same way. */
	keep: { at: [number, number]; inFront: boolean }[];
};

export type HdrResult = {
	/** Linear-light luminance of the current frame before tone mapping. */
	max: number;
	p999: number;
	/** Share of the pixels above 1, which the bloom takes. */
	overOne: number;
};

/** Free: the camera turns with the year and follows the mouse. Film: the shot list decides it (scene/film.ts). */
export type CameraMode = "free" | "film";

export type StageOptions = {
	/** HDR rendering with bloom, tone mapping and vignette at the end, and the sky's environment light. */
	post: boolean;
};

export type Stage = {
	/** A new tree; it grows first unless `grow` is false. */
	setSeed: (seed: number, grow: boolean) => void;
	/** Grow the current tree again from nothing, then start the year at 0. */
	regrow: () => void;
	/** Jumps to a moment; ends a growth in progress. */
	setYear: (year: number) => void;
	setPlaying: (playing: boolean) => void;
	/** The camera turns once around the tree per year. */
	setTurning: (turning: boolean) => void;
	setMode: (mode: CameraMode) => void;
	/** Years at which film mode cuts, for measuring. */
	filmCuts: () => number[];
	/** Measurement: film mode's camera at moments of the timeline (seconds), without drawing. */
	filmTrack: (seconds: number[]) => FilmSample[];
	/**
	 * One timeline for a video: seconds from the first growth, `GROW_SECONDS` of growth and then the year. Pauses
	 * the clock, so every frame of an export is exactly the moment asked for.
	 */
	setTimeline: (seconds: number) => void;
	/** True once the timetables of the current tree have arrived from the worker. */
	isReady: () => boolean;
	/** Measurement (step 6): renders frames back to back at a moment of the year; see BenchResult. */
	bench: (year: number, frames: number) => BenchResult;
	/** Measurement: the HDR luminance of the frame as it is now. */
	hdr: () => HdrResult;
	dispose: () => void;
};

/** Seconds of the opening growth, from the root to the farthest twig. */
export const GROW_SECONDS = 9;
/** Seconds over which the glow of new growth fades once the tree is grown. */
const GLOW_FADE_SECONDS = 1.5;
/** Brightness of the growing tips in HDR: above the bloom's threshold of 1. */
const GLOW_HDR = 3;
/** Radiance of the sun's disc relative to the sunlight: far above 1, so it blooms. */
const SUN_DISC = 12;
/** Snowflakes in HDR: white enough after ACES to stand out against a winter sky, and only just over the threshold. */
const FLAKE_HDR = 1.25;

const kinds = {
	leaf: {
		crownMix: 0.65,
		translucency: 0.9,
		throughColor: [1, 1.15, 0.45],
		diffuseTransmission: 0.2,
		bounce: 0.3,
		openLength: timing.leaf.openLength,
		turnLength: timing.leaf.turnLength,
		goneLength: timing.leaf.goneLength,
		drift: timing.leaf.drift,
		hiddenOnTwig: false,
		groundDarken: 0.8,
	},
	blossom: {
		crownMix: 0.55,
		translucency: 0.7,
		throughColor: [1, 0.92, 0.95],
		diffuseTransmission: 0.5,
		bounce: 0.45,
		openLength: timing.blossom.openLength,
		turnLength: 0.01,
		goneLength: timing.blossom.dropLength,
		drift: 0,
		hiddenOnTwig: false,
		groundDarken: 1,
	},
	petal: {
		crownMix: 0.6,
		translucency: 0.6,
		throughColor: [1, 0.92, 0.95],
		diffuseTransmission: 0.4,
		bounce: 0.35,
		openLength: 0.002,
		turnLength: 0.01,
		goneLength: timing.petal.goneLength,
		drift: timing.petal.drift,
		hiddenOnTwig: true,
		groundDarken: 0.95,
	},
} satisfies Record<string, FoliageKind>;

export function createStage(
	container: HTMLElement,
	onStats: (stats: StageStats) => void,
	onYear: (year: number, growing: boolean) => void,
	options: StageOptions = { post: true },
): Stage {
	const { post: usePost } = options;
	// With post-processing the scene is antialiased in its HDR target, and tone mapped at the end of the chain.
	const renderer = new WebGLRenderer({ antialias: !usePost });
	renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
	if (!usePost) renderer.toneMapping = ACESFilmicToneMapping;
	// Several renders per frame with post-processing: count them all.
	renderer.info.autoReset = false;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFShadowMap;
	container.appendChild(renderer.domElement);

	const scene = new Scene();
	const fog = new Fog(new Color(), 25, 140);
	scene.fog = fog;
	scene.background = new Color();
	const sky = createSky();
	const ground = createGround();
	scene.add(sky, ground);

	// Without post-processing the hemisphere light, as before; with it the environment from the sky replaces it.
	const hemi = new HemisphereLight();
	if (!usePost) scene.add(hemi);
	const sun = new DirectionalLight();
	sun.castShadow = true;
	sun.shadow.mapSize.set(4096, 4096);
	sun.shadow.camera.left = -13;
	sun.shadow.camera.right = 13;
	sun.shadow.camera.top = 13;
	sun.shadow.camera.bottom = -13;
	sun.shadow.camera.near = 1;
	sun.shadow.camera.far = 50;
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.02;
	scene.add(sun, sun.target);

	const camera = new PerspectiveCamera(40, 1, 0.1, 1000);
	camera.position.set(0, 3.2, 16);
	const controls = new OrbitControls(camera, renderer.domElement);
	controls.target.set(0, 3.2, 0);
	controls.enableDamping = true;
	controls.maxPolarAngle = Math.PI * 0.495;
	controls.minDistance = 2;
	controls.maxDistance = 60;

	const post = usePost ? createPost(renderer, scene, camera) : null;
	const skyEnvironment = usePost ? createSkyEnvironment(renderer, scene) : null;
	const draw = () => {
		renderer.info.reset();
		if (post) post.render();
		else renderer.render(scene, camera);
	};

	const bark = createBark(usePost ? GLOW_HDR : 1);
	const textures = {
		leaf: createLeafTexture(),
		blossom: createBlossomTexture(),
		petal: createPetalTexture(),
		flake: createFlakeTexture(),
	};
	const geometries = {
		leaf: createQuad(quads.leaf[0], quads.leaf[1], "base"),
		blossom: createQuad(quads.blossom[0], quads.blossom[1], "center"),
		petal: createQuad(quads.petal[0], quads.petal[1], "base"),
	};
	const materials = {
		leaf: createFoliageMaterial(textures.leaf, kinds.leaf),
		blossom: createFoliageMaterial(textures.blossom, kinds.blossom),
		petal: createFoliageMaterial(textures.petal, kinds.petal),
	};
	const depths = {
		leaf: createFoliageDepthMaterial(materials.leaf),
		blossom: createFoliageDepthMaterial(materials.blossom),
	};

	const treeGroup = new Group();
	const foliageGroup = new Group();
	scene.add(treeGroup, foliageGroup);
	let snowfall: Snowfall | null = null;

	const clearGroup = (group: Group) => {
		for (const child of group.children) {
			if (child instanceof InstancedMesh) child.dispose();
			(child as Mesh | LineSegments).geometry.dispose();
		}
		group.clear();
	};

	const addTimed = (set: TimedSet, geometry: BufferGeometry, material: ShaderMaterial, depth?: ShaderMaterial) => {
		if (set.count === 0) return;
		// The geometry is shared; the instance data lives on a clone.
		const g = geometry.clone();
		g.setAttribute("aTintA", new InstancedBufferAttribute(set.tintA, 3));
		g.setAttribute("aTintB", new InstancedBufferAttribute(set.tintB, 3));
		g.setAttribute("aCrown", new InstancedBufferAttribute(set.crown, 3));
		g.setAttribute("aTimes", new InstancedBufferAttribute(set.times, 4));
		g.setAttribute("aFall", new InstancedBufferAttribute(set.fall, 4));
		g.setAttribute("aLight", new InstancedBufferAttribute(set.light, 4));
		g.setAttribute("aLightGround", new InstancedBufferAttribute(set.lightGround, 2));
		const mesh = new InstancedMesh(g, material, set.count);
		mesh.instanceMatrix.array.set(set.matrices);
		mesh.instanceMatrix.needsUpdate = true;
		// Items fall and drift away from where the instance matrices put them.
		mesh.frustumCulled = false;
		if (depth) {
			mesh.castShadow = true;
			mesh.customDepthMaterial = depth;
		}
		foliageGroup.add(mesh);
	};

	let ready = false;
	let stats: StageStats | null = null;
	let statsPending = false;

	// Timetables come from a worker; a result for a seed that is no longer shown is dropped.
	const worker = new Worker(new URL("./scene/timetable.worker.ts", import.meta.url), { type: "module" });
	let requestId = 0;
	worker.onmessage = (event: MessageEvent<TimetableResult>) => {
		const result = event.data;
		if (result.id !== requestId) return;
		ready = true;
		clearGroup(foliageGroup);
		addTimed(result.leaves, geometries.leaf, materials.leaf, depths.leaf);
		addTimed(result.blossoms, geometries.blossom, materials.blossom, depths.blossom);
		addTimed(result.petals, geometries.petal, materials.petal);
		if (stats) {
			stats = {
				...stats,
				leaves: result.leaves.count,
				blossoms: result.blossoms.count,
				petals: result.petals.count,
				timetableMs: result.ms,
			};
			statsPending = true;
		}
	};

	// The clock. While the tree grows the year stays at 0, where nothing has opened yet.
	let year = 0;
	let playing = true;
	let turning = true;
	let growing = false;
	let growSeconds = 0;
	let glowSeconds = GLOW_FADE_SECONDS;
	let last: number | null = null;
	let lastReported = -1;
	let lastYearForCamera = 0;
	let mode: CameraMode = "free";
	let treeHeight = 7;
	/** The film shot's aperture this frame (0 in free mode, or without post-processing). */
	let aperture = 0;
	// The free camera while film mode has it, to give back.
	const freeCamera = { position: new Vector3(), target: new Vector3(), fov: 40 };

	const startGrowth = () => {
		growing = true;
		growSeconds = 0;
		glowSeconds = 0;
		year = 0;
	};
	const endGrowth = () => {
		growing = false;
		growSeconds = GROW_SECONDS;
		glowSeconds = GLOW_FADE_SECONDS;
	};

	const setSeed = (seed: number, grow: boolean) => {
		clearGroup(treeGroup);
		clearGroup(foliageGroup);
		if (snowfall) {
			scene.remove(snowfall.points);
			snowfall.dispose();
		}
		const start = performance.now();
		const tree = growTree(seed);
		const tubes = buildTubes(tree);
		const twigs = buildTwigs(tree);
		bark.prepareTwigs(twigs);
		const treeMs = performance.now() - start;
		const trunk = new Mesh(tubes, bark.material);
		trunk.castShadow = true;
		trunk.receiveShadow = true;
		trunk.customDepthMaterial = bark.depthMaterial;
		treeGroup.add(trunk, new LineSegments(twigs, bark.twigMaterial));
		controls.target.set(0, tree.height * 0.45, 0);
		treeHeight = tree.height;

		snowfall = createSnowfall(SNOWFLAKES, seed, textures.flake, usePost ? FLAKE_HDR : 1);
		scene.add(snowfall.points);

		ready = false;
		requestId++;
		worker.postMessage({ id: requestId, seed } satisfies TimetableRequest);
		if (grow) startGrowth();
		else endGrowth();

		stats = {
			seed,
			branches: tree.branches.length,
			leaves: 0,
			blossoms: 0,
			petals: 0,
			treeMs,
			timetableMs: null,
			drawCalls: 0,
			triangles: 0,
		};
		statsPending = true;
	};

	const env = createEnvironment();
	const wind = new Vector3();
	const drawingSize = new Vector2();
	const up = new Vector3(0, 1, 0);
	const offset = new Vector3();
	const frame = {
		year: 0,
		lightBlend: 0,
		wind,
		sunDirection: env.sunDirection,
		sunColor: env.sunColor,
		sunIntensity: 0,
		skyColor: env.skyLight,
		groundColor: env.ground,
		hemiIntensity: 0,
	};

	const applyYear = () => {
		environmentAt(year, env);
		(scene.background as Color).copy(env.horizon);
		fog.color.copy(env.horizon);
		fog.near = env.fogNear;
		fog.far = env.fogFar;
		const skyUniforms = (sky.material as ShaderMaterial).uniforms;
		skyUniforms.uZenith.value.copy(env.zenith);
		skyUniforms.uHorizon.value.copy(env.horizon);
		skyUniforms.uBelow.value.copy(env.horizon);
		skyUniforms.uSunDirection.value.copy(env.sunDirection);
		if (usePost) {
			const sunlight = env.sunIntensity / Math.PI;
			skyUniforms.uAureole.value.copy(env.sunColor).multiplyScalar(AUREOLE * sunlight);
			skyUniforms.uDisc.value.copy(env.sunColor).multiplyScalar(SUN_DISC * env.sunIntensity);
		}
		skyEnvironment?.update(year);
		(ground.material as MeshStandardMaterial).color.copy(env.ground);
		hemi.color.copy(env.skyLight);
		hemi.groundColor.copy(env.ground);
		hemi.intensity = env.hemiIntensity;
		sun.color.copy(env.sunColor);
		sun.intensity = env.sunIntensity;
		sun.position.copy(env.sunDirection).multiplyScalar(25);
		bark.setSnow(snowOnWood(year));

		frame.year = year;
		frame.lightBlend = leafLightBlend(year);
		frame.sunIntensity = env.sunIntensity;
		frame.hemiIntensity = env.hemiIntensity;
		wind.set(DRIFT_DIRECTION[0], 0, DRIFT_DIRECTION[1]).multiplyScalar(env.wind);
		for (const material of Object.values(materials)) updateFoliage(material, frame);

		// Pixels per metre at one metre from the camera, for the size of the snowflakes.
		const pixelsPerUnit = (camera.projectionMatrix.elements[5] * renderer.getDrawingBufferSize(drawingSize).y) / 2;
		// With depth of field the flakes near the camera keep their size and the blur makes discs of them: capped at
		// 6 px they had too little light to show once spread over a disc.
		const height = renderer.getDrawingBufferSize(drawingSize).y;
		snowfall?.update(year, snowfallAt(year), pixelsPerUnit, aperture > 0 ? 0.04 * height : undefined);
	};

	/**
	 * Turning: the camera's angle around the tree follows the year, one turn per year, so the loop still has no seam
	 * and a still of any moment includes the camera. Applied as a change, so a drag by hand adds to it.
	 */
	const turnCamera = () => {
		let change = year - lastYearForCamera;
		change -= Math.round(change); // the shortest way round, across the seam too
		lastYearForCamera = year;
		if (!turning || change === 0) return;
		offset.subVectors(camera.position, controls.target).applyAxisAngle(up, change * Math.PI * 2);
		camera.position.copy(controls.target).add(offset);
	};

	const placeCamera = () => {
		if (mode === "film") {
			const film = placeFilmCamera(camera, treeHeight, growing, growSeconds, GROW_SECONDS, year);
			aperture = film.aperture;
			post?.setFocus(film.focus, film.aperture);
			lastYearForCamera = year;
			return;
		}
		aperture = 0;
		post?.setFocus(0, 0);
		turnCamera();
		controls.update();
	};

	const setMode = (next: CameraMode) => {
		if (next === mode) return;
		if (next === "film") {
			freeCamera.position.copy(camera.position);
			freeCamera.target.copy(controls.target);
			freeCamera.fov = camera.fov;
		} else {
			camera.position.copy(freeCamera.position);
			controls.target.copy(freeCamera.target);
			camera.fov = freeCamera.fov;
			camera.updateProjectionMatrix();
			lastYearForCamera = year;
		}
		mode = next;
		controls.enabled = next === "free";
	};

	const resize = () => {
		const { clientWidth: w, clientHeight: h } = container;
		renderer.setSize(w, h, false);
		post?.setSize(w, h, renderer.getPixelRatio());
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
	};
	const observer = new ResizeObserver(resize);
	observer.observe(container);
	resize();

	renderer.setAnimationLoop((time) => {
		// A sum of frame times: after a hidden tab the clock moves on by at most a quarter of a second.
		const dt = last === null ? 0 : Math.min(time - last, 250) / 1000;
		last = time;
		if (growing) {
			if (playing) growSeconds += dt;
			if (growSeconds >= GROW_SECONDS) {
				growing = false;
				growSeconds = GROW_SECONDS;
			}
		} else {
			// Only while playing, like the year: a paused frame (a still, a video frame) is fully decided by the clock.
			if (playing) glowSeconds = Math.min(GLOW_FADE_SECONDS, glowSeconds + dt);
			if (playing) year = (year + dt / YEAR_SECONDS) % 1;
		}
		// Eased: slow from the root, fast through the limbs, slowing again into the twigs.
		const front = smoothstep(0, 1, growSeconds / GROW_SECONDS) * (1 + GROW_TIP);
		bark.setGrowth(growing || glowSeconds < GLOW_FADE_SECONDS ? front : 2, 1 - glowSeconds / GLOW_FADE_SECONDS);

		placeCamera();
		applyYear();
		draw();
		if (Math.abs(year - lastReported) > 0.002 || growing) {
			lastReported = year;
			onYear(year, growing);
		}
		if (statsPending && stats) {
			onStats({ ...stats, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles });
			statsPending = false;
		}
	});

	// Back to back, as KNOWLEDGE.md advises: the frame time an rAF loop reports at light load says little.
	const bench = (at: number, frames: number): BenchResult => {
		const gl = renderer.getContext();
		const pixel = new Uint8Array(4);
		const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
		const saved = { year, playing };
		playing = false;
		const run = (sync: boolean) => {
			const times: number[] = [];
			for (let i = 0; i < frames; i++) {
				// One frame of time apart (at 80 frames a second), so nothing is cached between them.
				year = (at + i * 0.0002) % 1;
				const start = performance.now();
				// Free mode keeps the camera still while measuring, as in step 6; film mode follows its shots.
				if (mode === "film") placeCamera();
				applyYear();
				draw();
				if (sync) wait();
				times.push(performance.now() - start);
			}
			return times.sort((a, b) => a - b);
		};
		run(true); // warm up: shaders compiled, buffers uploaded
		const submit = run(false);
		wait();
		const full = run(true);
		// Read before measuring the environment, whose renders would be counted too.
		const { calls: drawCalls, triangles } = renderer.info.render;
		const envTimes: number[] = [];
		for (let i = 0; i < 20 && skyEnvironment; i++) {
			const start = performance.now();
			skyEnvironment.force((at + i * 0.01) % 1);
			renderer.setRenderTarget(null);
			wait();
			envTimes.push(performance.now() - start);
		}
		envTimes.sort((a, b) => a - b);
		const size = renderer.getDrawingBufferSize(drawingSize);
		const result: BenchResult = {
			year: at,
			frames,
			width: size.x,
			height: size.y,
			drawCalls,
			triangles,
			submitMedian: submit[Math.floor(frames / 2)],
			fullMedian: full[Math.floor(frames / 2)],
			fullP95: full[Math.floor(frames * 0.95)],
			envKeys: skyEnvironment?.keys ?? 0,
			envMedian: envTimes.length ? envTimes[envTimes.length >> 1] : 0,
		};
		year = saved.year;
		playing = saved.playing;
		return result;
	};

	// The scene alone into a half-float target, read back: what reaches the bloom's threshold.
	const hdr = (): HdrResult => {
		const size = renderer.getDrawingBufferSize(drawingSize);
		const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType });
		renderer.setRenderTarget(target);
		renderer.render(scene, camera);
		const data = new Uint16Array(size.x * size.y * 4);
		renderer.readRenderTargetPixels(target, 0, 0, size.x, size.y, data);
		renderer.setRenderTarget(null);
		target.dispose();
		const luminance = new Float32Array(size.x * size.y);
		let over = 0;
		for (let i = 0; i < luminance.length; i++) {
			const r = DataUtils.fromHalfFloat(data[i * 4]);
			const g = DataUtils.fromHalfFloat(data[i * 4 + 1]);
			const b = DataUtils.fromHalfFloat(data[i * 4 + 2]);
			luminance[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
			if (luminance[i] > 1) over++;
		}
		luminance.sort();
		return {
			max: luminance[luminance.length - 1],
			p999: luminance[Math.floor(luminance.length * 0.999)],
			overOne: over / luminance.length,
		};
	};

	return {
		setSeed,
		regrow: startGrowth,
		setYear: (next) => {
			if (growing) endGrowth();
			year = ((next % 1) + 1) % 1;
			lastReported = -1;
		},
		setPlaying: (next) => {
			playing = next;
		},
		setTurning: (next) => {
			turning = next;
		},
		setMode,
		filmCuts: () => [...filmCuts],
		filmTrack: (list) => {
			const probe = camera.clone();
			const direction = new Vector3();
			const ndc = new Vector3();
			return list.map((seconds) => {
				const inGrowth = seconds < GROW_SECONDS;
				const at = inGrowth ? 0 : ((seconds - GROW_SECONDS) / YEAR_SECONDS) % 1;
				const film = placeFilmCamera(probe, treeHeight, inGrowth, Math.max(0, seconds), GROW_SECONDS, at);
				probe.updateMatrixWorld();
				probe.getWorldDirection(direction);
				const project = (point: Vector3) => {
					ndc.copy(point).project(probe);
					const inFront = point.clone().sub(probe.position).dot(direction) > 0;
					return { at: [ndc.x, ndc.y] as [number, number], inFront };
				};
				const subject = project(film.subject);
				return {
					seconds,
					shot: film.shot,
					position: probe.position.toArray(),
					direction: direction.toArray(),
					fov: probe.fov,
					focus: film.focus,
					aperture: film.aperture,
					subject: subject.at,
					inFront: subject.inFront,
					keep: film.keep.map(project),
				};
			});
		},
		setTimeline: (seconds) => {
			playing = false;
			if (seconds < GROW_SECONDS) {
				growing = true;
				growSeconds = Math.max(0, seconds);
				glowSeconds = 0;
				year = 0;
			} else {
				growing = false;
				growSeconds = GROW_SECONDS;
				glowSeconds = Math.min(GLOW_FADE_SECONDS, seconds - GROW_SECONDS);
				year = ((seconds - GROW_SECONDS) / YEAR_SECONDS) % 1;
			}
			lastReported = -1;
		},
		isReady: () => ready,
		bench,
		hdr,
		dispose: () => {
			renderer.setAnimationLoop(null);
			worker.terminate();
			observer.disconnect();
			controls.dispose();
			clearGroup(treeGroup);
			clearGroup(foliageGroup);
			snowfall?.dispose();
			for (const mesh of [sky, ground]) {
				mesh.geometry.dispose();
				(mesh.material as ShaderMaterial | MeshStandardMaterial).dispose();
			}
			bark.dispose();
			post?.dispose();
			skyEnvironment?.dispose();
			for (const d of [
				...Object.values(textures),
				...Object.values(geometries),
				...Object.values(materials),
				...Object.values(depths),
			]) {
				d.dispose();
			}
			renderer.dispose();
			renderer.domElement.remove();
		},
	};
}
