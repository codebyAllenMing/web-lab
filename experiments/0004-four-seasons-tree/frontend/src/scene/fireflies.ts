// Fireflies on a summer evening: points low under and around the crown, drifting and blinking. Each comes out and goes
// home at a time of its own (timing.firefly in calendar.ts), so they appear one by one once it is dark.
//
// Like everything else, a function of the year alone, and seamless: each firefly drifts around a home of its own along
// three sines and blinks on a sine of its own, each a whole number of cycles per year, so every one is back where it
// started when the year comes round (they are only out at dusk, but the loop does not rely on that).
//
// Light: far brighter than 1, so the bloom takes them. They write depth, so the depth of field blurs each by its own
// distance (a firefly near the camera becomes a disc), not by what lies behind it.

import {
	AdditiveBlending,
	BufferGeometry,
	Color,
	Float32BufferAttribute,
	Points,
	ShaderMaterial,
} from "three";
import { timing } from "@/scene/calendar";
import { createRandom } from "@/scene/random";

/** Linear light at the top of a blink: green-yellow, far above the bloom's threshold. */
const GLOW = new Color("#d8ff6a").multiplyScalar(14);
/** Drift: whole cycles per year (one cycle every 4 to 7 s). Blink: whole cycles per year (one every 1.4 to 2.5 s). */
const DRIFT_CYCLES: [number, number] = [9, 16];
const BLINK_CYCLES: [number, number] = [24, 44];

export type Fireflies = {
	points: Points;
	/** `evening`: whether the year has a summer evening (film mode); `pixelsPerUnit` as for the snowflakes. */
	update: (year: number, evening: boolean, pixelsPerUnit: number, pixelRatio: number) => void;
	dispose: () => void;
};

export function createFireflies(count: number, seed: number, treeSpread: number): Fireflies {
	const random = createRandom(seed, "fireflies");
	const home = new Float32Array(count * 3);
	// Per firefly: cycles per year of the three drift sines and of the blink, and four phases.
	const cycles = new Float32Array(count * 4);
	const phases = new Float32Array(count * 4);
	const radius = new Float32Array(count);
	// When each comes out and goes home. Out: more of them later (the square root), as more show as it gets darker.
	const times = new Float32Array(count * 2);
	const T = timing.firefly;
	const lerp = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;
	const whole = (range: [number, number]) => Math.round(random.range(range[0], range[1]));
	for (let i = 0; i < count; i++) {
		// Under and just beyond the crown, more of them near its edge.
		const r = treeSpread * Math.sqrt(random.range(0.08, 1));
		const a = random.range(0, Math.PI * 2);
		home.set([Math.sin(a) * r, random.range(0.3, 2.6), Math.cos(a) * r], i * 3);
		cycles.set([whole(DRIFT_CYCLES), whole(DRIFT_CYCLES), whole(DRIFT_CYCLES), whole(BLINK_CYCLES)], i * 4);
		phases.set([random.next(), random.next(), random.next(), random.next()], i * 4);
		radius[i] = random.range(0.4, 1.2);
		times.set([lerp(T.out, Math.sqrt(random.next())), lerp(T.home, random.next())], i * 2);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(home, 3));
	geometry.setAttribute("aCycles", new Float32BufferAttribute(cycles, 4));
	geometry.setAttribute("aPhases", new Float32BufferAttribute(phases, 4));
	geometry.setAttribute("aRadius", new Float32BufferAttribute(radius, 1));
	geometry.setAttribute("aTimes", new Float32BufferAttribute(times, 2));

	const material = new ShaderMaterial({
		transparent: true,
		blending: AdditiveBlending,
		depthWrite: true,
		// No fog: blended additively, fog would add its own colour instead of fading them. They are near anyway.
		uniforms: {
			uYear: { value: 0 },
			uFade: { value: T.fadeLength },
			uGlow: { value: GLOW },
			uSize: { value: 0.035 },
			uPixelsPerUnit: { value: 1 },
			uMinPixels: { value: 2 },
			uMaxPixels: { value: 10 },
		},
		vertexShader: /* glsl */ `
			uniform float uYear;
			uniform float uFade;
			uniform float uSize;
			uniform float uPixelsPerUnit;
			uniform float uMinPixels;
			uniform float uMaxPixels;
			attribute vec4 aCycles;
			attribute vec4 aPhases;
			attribute float aRadius;
			attribute vec2 aTimes;
			varying float vLight;
			const float TAU = 6.28318530718;
			void main() {
				vec3 p = position;
				// fract() first: the year times up to 44 cycles, kept small for float precision.
				p.x += aRadius * sin(TAU * (fract(aCycles.x * uYear) + aPhases.x));
				p.y += 0.35 * aRadius * sin(TAU * (fract(aCycles.y * uYear) + aPhases.y));
				p.z += aRadius * cos(TAU * (fract(aCycles.z * uYear) + aPhases.z));
				// A blink: on for about a fifth of its cycle.
				float wave = 0.5 + 0.5 * sin(TAU * (fract(aCycles.w * uYear) + aPhases.w));
				float shown = smoothstep(aTimes.x, aTimes.x + uFade, uYear)
					* (1.0 - smoothstep(aTimes.y, aTimes.y + uFade, uYear));
				vLight = smoothstep(0.72, 1.0, wave) * shown;
				vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
				gl_Position = projectionMatrix * mvPosition;
				gl_PointSize = vLight > 0.001
					? clamp(uSize * uPixelsPerUnit / -mvPosition.z, uMinPixels, uMaxPixels)
					: 0.0;
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec3 uGlow;
			varying float vLight;
			void main() {
				vec2 c = gl_PointCoord - 0.5;
				float d = dot(c, c) * 4.0;
				// A round point; the faint rim is not drawn (it would write depth).
				if (d > 1.0 || vLight < 0.001) discard;
				gl_FragColor = vec4(uGlow * vLight * (1.0 - d * 0.6), 1.0);
			}
		`,
	});
	const points = new Points(geometry, material);
	points.frustumCulled = false;

	return {
		points,
		update: (year, evening, pixelsPerUnit, pixelRatio) => {
			const u = material.uniforms;
			u.uYear.value = year;
			u.uPixelsPerUnit.value = pixelsPerUnit;
			u.uMinPixels.value = 2 * pixelRatio;
			u.uMaxPixels.value = 10 * pixelRatio;
			points.visible = evening && year > T.out[0] && year < T.home[1] + T.fadeLength;
		},
		dispose: () => {
			geometry.dispose();
			material.dispose();
		},
	};
}
