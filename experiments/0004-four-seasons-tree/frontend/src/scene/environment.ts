// The sky as light: `scene.environment` rendered from the sky's own shader (landscape.ts) through PMREMGenerator.
//
// Rendering it costs milliseconds, so it is not redone every frame, only when the sky has changed by more than a
// threshold. To keep every frame a function of the year alone (a jump with the slider, a video frame), the moments
// at which it is redone are fixed once: walking through the year, a new key starts wherever the sky differs from
// the last key by more than the threshold. A frame uses the environment of the last key at or before its year.
//
// Brightness and colour: the foliage keeps its own light model, tuned against the hemisphere light (a pale sky-light
// colour, not the zenith: see KNOWLEDGE.md). The environment replaces that hemisphere light for the wood and the
// ground, so it is scaled per colour channel until light from it on an upward face equals the hemisphere's. What it
// adds is direction: a brighter horizon, a glow on the side of the sun, the ground's colour from below.

import {
	Color,
	CubeCamera,
	HalfFloatType,
	Mesh,
	PMREMGenerator,
	Scene,
	type ShaderMaterial,
	SphereGeometry,
	SRGBColorSpace,
	Vector3,
	WebGLCubeRenderTarget,
	type WebGLRenderer,
	type WebGLRenderTarget,
} from "three";
import { summerEvening } from "@/scene/calendar";
import { AUREOLE, createSkyMaterial, skyRadiance } from "@/scene/landscape";
import { createEnvironment, type Environment, environmentAt } from "@/scene/seasons";

/** Largest change of any sky colour (gamma-encoded, 0 to 1) or of the sun's direction (radians) within one key. */
const THRESHOLD = 1.5 / 255;
/** Steps through the year when placing the keys. */
const STEPS = 6000;

export type SkyEnvironment = {
	/** Sets `scene.environment` for `year`; renders a new one only when the key changes. */
	update: (year: number, withEvening: boolean) => void;
	/** Number of keys in a year (with the evening, film mode), and how many times one was rendered since the start. */
	keys: number;
	renders: () => number;
	/** Milliseconds of the last render (CPU side, the GPU work is not waited for). */
	lastMs: () => number;
	/** Renders the environment of `year` again regardless of the key; for measuring. */
	force: (year: number, withEvening?: boolean) => void;
	dispose: () => void;
};

/** Up to which colours and which direction one key stands for. */
function signature(env: Environment): number[] {
	const values: number[] = [];
	for (const c of [env.zenith, env.horizon, env.ground, env.skyLight, env.sunColor]) {
		const g = c.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
		values.push(g.r, g.g, g.b);
	}
	values.push(env.sunIntensity / 4, env.hemiIntensity / 4);
	return values;
}

/**
 * One set of keys per mode: free mode has no evening. The evening ends at once (calendar.ts); a key is put exactly
 * there, or the frames between that moment and the next step of the walk kept the evening's light.
 */
function placeKeys(withEvening: boolean): number[] {
	const env = createEnvironment();
	const keys = [0];
	let key = signature(environmentAt(0, env, withEvening));
	let keyDirection = env.sunDirection.clone();
	for (let i = 1; i < STEPS; i++) {
		const year = i / STEPS;
		const now = signature(environmentAt(year, env, withEvening));
		let change = env.sunDirection.angleTo(keyDirection);
		for (let k = 0; k < now.length; k++) change = Math.max(change, Math.abs(now[k] - key[k]));
		if (change > THRESHOLD) {
			keys.push(year);
			key = now;
			keyDirection = env.sunDirection.clone();
		}
	}
	if (withEvening && !keys.includes(summerEvening.ends)) {
		keys.push(summerEvening.ends);
		keys.sort((a, b) => a - b);
	}
	return keys;
}

/** The light of the sky on an upward face: the cosine-weighted average of its radiance over the upper half. */
function upwardAverage(out: Color, zenith: Color, horizon: Color, aureole: Color, sun: Vector3): Color {
	const sample = new Color();
	const dir = new Vector3();
	out.setRGB(0, 0, 0);
	let weight = 0;
	const rings = 24;
	const around = 48;
	for (let i = 0; i < rings; i++) {
		// Equal steps in cos² of the angle from up: each ring has the same cosine-weighted share.
		const y = Math.sqrt((i + 0.5) / rings);
		const r = Math.sqrt(1 - y * y);
		for (let j = 0; j < around; j++) {
			const a = ((j + 0.5) / around) * Math.PI * 2;
			dir.set(r * Math.cos(a), y, r * Math.sin(a));
			skyRadiance(sample, zenith, horizon, aureole, y, dir.dot(sun));
			out.r += sample.r;
			out.g += sample.g;
			out.b += sample.b;
			weight++;
		}
	}
	return out.multiplyScalar(1 / weight);
}

export function createSkyEnvironment(renderer: WebGLRenderer, scene: Scene): SkyEnvironment {
	const material = createSkyMaterial();
	const u = material.uniforms;
	const skyScene = new Scene();
	// Small: the cube camera's far plane is 100 m. The shader puts it on the far plane anyway.
	const geometry = new SphereGeometry(10, 32, 16);
	skyScene.add(new Mesh(geometry, material as ShaderMaterial));
	const pmrem = new PMREMGenerator(renderer);
	// Both targets are made once and written again for every key: a new PMREM target per key (what fromScene does)
	// means allocating GPU memory, and a new texture on scene.environment sends every material through a program
	// change. Playing, one frame in 300 took 100 ms.
	const cube = new WebGLCubeRenderTarget(256, { type: HalfFloatType, generateMipmaps: true });
	const cubeCamera = new CubeCamera(0.1, 100, cube);
	let pmremTarget: WebGLRenderTarget | null = null;
	const keySets = { free: placeKeys(false), film: placeKeys(true) };
	const env = createEnvironment();
	const average = new Color();
	const target = new Color();

	let current = -1;
	let currentSet: number[] | null = null;
	let renders = 0;
	let lastMs = 0;

	const render = (year: number, withEvening: boolean) => {
		const start = performance.now();
		environmentAt(year, env, withEvening);
		u.uZenith.value.copy(env.zenith);
		u.uHorizon.value.copy(env.horizon);
		u.uSunDirection.value.copy(env.sunDirection);
		u.uAureole.value.copy(env.sunColor).multiplyScalar((AUREOLE * env.sunIntensity) / Math.PI);
		// Scaled so that an upward face gets what the hemisphere light gave it: sky light × intensity / π.
		upwardAverage(average, env.zenith, env.horizon, u.uAureole.value, env.sunDirection);
		target.copy(env.skyLight).multiplyScalar(env.hemiIntensity / Math.PI);
		u.uScale.value.set(target.r / average.r, target.g / average.g, target.b / average.b);
		// Below the horizon: the ground's colour, as the hemisphere light had it from below.
		u.uBelow.value.copy(env.ground).multiplyScalar(env.hemiIntensity / Math.PI);
		cubeCamera.update(renderer, skyScene);
		// The first call allocates the PMREM target; later calls write into it. (The type declarations ask for a cube
		// target; three.js takes and returns the 2D target it made.)
		pmremTarget = pmrem.fromCubemap(cube.texture, pmremTarget as WebGLCubeRenderTarget | null);
		scene.environment = pmremTarget.texture;
		renders++;
		lastMs = performance.now() - start;
	};

	return {
		update: (year, withEvening) => {
			const keys = withEvening ? keySets.film : keySets.free;
			// The last key at or before the year.
			let lo = 0;
			let hi = keys.length - 1;
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				if (keys[mid] <= year) lo = mid;
				else hi = mid - 1;
			}
			if (lo === current && keys === currentSet) return;
			current = lo;
			currentSet = keys;
			render(keys[lo], withEvening);
		},
		keys: keySets.film.length,
		renders: () => renders,
		lastMs: () => lastMs,
		force: (year, withEvening = true) => {
			current = -1;
			render(year, withEvening);
		},
		dispose: () => {
			pmremTarget?.dispose();
			cube.dispose();
			pmrem.dispose();
			geometry.dispose();
			material.dispose();
		},
	};
}
