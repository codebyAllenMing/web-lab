// Falling snow: point sprites in a box around the tree. Each flake falls a whole number of times through the box per
// year and sways a whole number of cycles, so the loop has no seam. How many show depends on the year: each flake has
// a fixed random number and shows while it is below the amount of snowfall.

import {
	BufferGeometry,
	type CanvasTexture,
	Float32BufferAttribute,
	Points,
	ShaderMaterial,
	UniformsLib,
	UniformsUtils,
} from "three";
import { createRandom } from "@/scene/random";

const BOX = { half: 20, height: 14 };
/** Falls through the box this many times per year: 14 m four times in 60 s is about 0.9 m/s. */
const FALLS_PER_YEAR = 4;

export type Snowfall = {
	points: Points;
	/** `maxPixels`: the cap on a flake's size; left out, 6 px × the pixel ratio. */
	update: (year: number, amount: number, pixelsPerUnit: number, maxPixels?: number) => void;
	dispose: () => void;
};

/**
 * `brightness`: 1 on a tone-mapped canvas (the flakes skip tone mapping there); above 1 in HDR, or ACES maps white
 * to the grey of a winter sky and the flakes vanish.
 */
export function createSnowfall(count: number, seed: number, map: CanvasTexture, brightness = 1): Snowfall {
	const random = createRandom(seed, "snowfall");
	const positions = new Float32Array(count * 3);
	const randoms = new Float32Array(count);
	for (let i = 0; i < count; i++) {
		positions[i * 3] = random.range(-BOX.half, BOX.half);
		positions[i * 3 + 1] = random.range(0, BOX.height);
		positions[i * 3 + 2] = random.range(-BOX.half, BOX.half);
		randoms[i] = random.next();
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geometry.setAttribute("aRandom", new Float32BufferAttribute(randoms, 1));

	const material = new ShaderMaterial({
		transparent: true,
		// Written, so the depth of field blurs a flake by its own distance and not by what lies behind it. Where the
		// sprite is faint it is discarded and writes nothing.
		depthWrite: true,
		fog: true,
		uniforms: UniformsUtils.merge([
			UniformsLib.fog,
			{
				uMap: { value: null },
				uYear: { value: 0 },
				uAmount: { value: 0 },
				uSize: { value: 0.06 },
				uBrightness: { value: brightness },
				uPixelsPerUnit: { value: 1 },
				uMaxPixels: { value: 0 },
			},
		]),
		vertexShader: /* glsl */ `
			uniform float uYear;
			uniform float uAmount;
			uniform float uSize;
			uniform float uPixelsPerUnit;
			uniform float uMaxPixels;
			attribute float aRandom;
			varying float vShow;
			#include <fog_pars_vertex>
			const float TAU = 6.28318530718;
			void main() {
				vec3 p = position;
				p.y = mod(p.y - ${(BOX.height * FALLS_PER_YEAR).toFixed(1)} * uYear, ${BOX.height.toFixed(1)});
				p.x += 0.3 * sin(TAU * (30.0 * uYear + aRandom * 7.0));
				p.z += 0.3 * cos(TAU * (23.0 * uYear + aRandom * 5.0));
				vShow = step(aRandom, uAmount);
				vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
				gl_Position = projectionMatrix * mvPosition;
				// Capped: flakes next to the camera grew into white discs.
				gl_PointSize = vShow * min(uSize * uPixelsPerUnit / -mvPosition.z, uMaxPixels);
				#include <fog_vertex>
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			uniform float uBrightness;
			varying float vShow;
			#include <fog_pars_fragment>
			void main() {
				float a = texture2D(uMap, gl_PointCoord).a * vShow;
				if (a < 0.35) discard;
				gl_FragColor = vec4(vec3(uBrightness), a);
				#include <fog_fragment>
			}
		`,
	});
	material.uniforms.uMap.value = map;
	const points = new Points(geometry, material);
	points.frustumCulled = false;

	return {
		points,
		update: (year, amount, pixelsPerUnit, maxPixels = 6 * Math.min(window.devicePixelRatio, 2)) => {
			material.uniforms.uMaxPixels.value = maxPixels;
			material.uniforms.uYear.value = year;
			material.uniforms.uAmount.value = amount;
			material.uniforms.uPixelsPerUnit.value = pixelsPerUnit;
		},
		dispose: () => {
			geometry.dispose();
			material.dispose();
		},
	};
}
