// One leaf: a quad with a leaf drawn on a canvas, cut out by its alpha, shaded by a lighting model of its own:
// the crown's normal more than the leaf's, light reduced by what lies between the leaf and the sun or sky, and
// sunlight shining through when the leaf is between the camera and the sun.

import {
	CanvasTexture,
	Color,
	DoubleSide,
	MeshDepthMaterial,
	NoColorSpace,
	PlaneGeometry,
	RGBADepthPacking,
	ShaderMaterial,
	UniformsLib,
	UniformsUtils,
	Vector3,
} from "three";

/** Size of the quad in metres; a cherry leaf is 8 to 13 cm long. */
export const LEAF_WIDTH = 0.065;
export const LEAF_LENGTH = 0.12;

export function createLeafGeometry(): PlaneGeometry {
	const geometry = new PlaneGeometry(LEAF_WIDTH, LEAF_LENGTH);
	geometry.translate(0, LEAF_LENGTH / 2, 0); // the petiole at the origin
	return geometry;
}

/** Brightness pattern (veins) in RGB, the outline in alpha. The colour comes from each leaf's tint. */
export function createLeafTexture(): CanvasTexture {
	const w = 64;
	const h = 128;
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d")!;

	// Tip at the top (flipY puts the canvas top at v = 1, the far end of the quad), petiole at the bottom.
	const outline = new Path2D();
	outline.moveTo(w / 2, 2);
	outline.bezierCurveTo(w * 0.78, h * 0.18, w * 0.98, h * 0.45, w * 0.9, h * 0.68);
	outline.bezierCurveTo(w * 0.82, h * 0.86, w * 0.62, h * 0.95, w / 2, h - 3);
	outline.bezierCurveTo(w * 0.38, h * 0.95, w * 0.18, h * 0.86, w * 0.1, h * 0.68);
	outline.bezierCurveTo(w * 0.02, h * 0.45, w * 0.22, h * 0.18, w / 2, 2);

	const fill = ctx.createLinearGradient(0, 0, w, 0);
	fill.addColorStop(0, "#c8c8c8");
	fill.addColorStop(0.5, "#f2f2f2");
	fill.addColorStop(1, "#c8c8c8");
	ctx.fillStyle = fill;
	ctx.fill(outline);

	ctx.save();
	ctx.clip(outline);
	ctx.strokeStyle = "#ffffff";
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(w / 2, h);
	ctx.lineTo(w / 2, 4);
	ctx.stroke();
	ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
	ctx.lineWidth = 1;
	for (let k = 1; k <= 6; k++) {
		const y = h - k * h * 0.13;
		ctx.beginPath();
		ctx.moveTo(w / 2, y);
		ctx.lineTo(w * 0.12, y - h * 0.1);
		ctx.moveTo(w / 2, y);
		ctx.lineTo(w * 0.88, y - h * 0.1);
		ctx.stroke();
	}
	ctx.restore();

	const texture = new CanvasTexture(canvas);
	texture.colorSpace = NoColorSpace;
	texture.anisotropy = 4;
	return texture;
}

export type LeafLight = {
	sunDirection: Vector3;
	sunColor: Color;
	sunIntensity: number;
	skyColor: Color;
	groundColor: Color;
	hemiIntensity: number;
};

export function createLeafMaterial(map: CanvasTexture): ShaderMaterial {
	const material = new ShaderMaterial({
		side: DoubleSide,
		fog: true,
		uniforms: UniformsUtils.merge([
			UniformsLib.fog,
			{
				uMap: { value: null },
				uSunDirection: { value: new Vector3(0, 1, 0) },
				uSunColor: { value: new Color() },
				uSkyColor: { value: new Color() },
				uGroundColor: { value: new Color() },
				uCrownMix: { value: 0.65 },
				uTranslucency: { value: 0.9 },
			},
		]),
		vertexShader: /* glsl */ `
			attribute vec3 aTint;
			attribute vec3 aCrown;
			attribute vec2 aLight;
			varying vec2 vUv;
			varying vec3 vNormal;
			varying vec3 vCrown;
			varying vec3 vTint;
			varying vec2 vLight;
			varying vec3 vWorldPos;
			#include <fog_pars_vertex>
			void main() {
				vUv = uv;
				vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
				vWorldPos = world.xyz;
				vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0));
				vCrown = aCrown;
				vTint = aTint;
				vLight = aLight;
				vec4 mvPosition = viewMatrix * world;
				gl_Position = projectionMatrix * mvPosition;
				#include <fog_vertex>
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			uniform vec3 uSunDirection;
			uniform vec3 uSunColor;
			uniform vec3 uSkyColor;
			uniform vec3 uGroundColor;
			uniform float uCrownMix;
			uniform float uTranslucency;
			varying vec2 vUv;
			varying vec3 vNormal;
			varying vec3 vCrown;
			varying vec3 vTint;
			varying vec2 vLight;
			varying vec3 vWorldPos;
			#include <fog_pars_fragment>
			void main() {
				vec4 tex = texture2D(uMap, vUv);
				// A hard cut. Alpha to coverage drew a pale rim around every dark leaf (Chrome, ANGLE on Metal).
				if (tex.a < 0.5) discard;

				vec3 own = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
				vec3 n = normalize(mix(own, normalize(vCrown), uCrownMix));
				vec3 view = normalize(cameraPosition - vWorldPos);
				float sun = vLight.x;
				// Light bounced inside the crown keeps the deepest leaves from going black.
				float sky = mix(0.3, 1.0, vLight.y);

				float wrap = clamp((dot(n, uSunDirection) + 0.4) / 1.4, 0.0, 1.0);
				vec3 ambient = mix(uGroundColor, uSkyColor, n.y * 0.5 + 0.5) * sky;
				vec3 albedo = vTint * tex.rgb;

				// Light through the blade: the sun behind the leaf, seen from the camera.
				float back = pow(clamp(dot(-view, uSunDirection), 0.0, 1.0), 3.0);
				vec3 through = albedo * vec3(1.0, 1.15, 0.45) * back * uTranslucency;

				vec3 color = albedo * (uSunColor * wrap * sun + ambient) + uSunColor * through * sun;
				gl_FragColor = vec4(color, 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
				#include <fog_fragment>
			}
		`,
	});
	material.uniforms.uMap.value = map;
	return material;
}

/** Same units as MeshStandardMaterial: irradiance × albedo / π. */
export function setLeafLight(material: ShaderMaterial, light: LeafLight) {
	const u = material.uniforms;
	u.uSunDirection.value.copy(light.sunDirection).normalize();
	u.uSunColor.value.copy(light.sunColor).multiplyScalar(light.sunIntensity / Math.PI);
	u.uSkyColor.value.copy(light.skyColor).multiplyScalar(light.hemiIntensity / Math.PI);
	u.uGroundColor.value.copy(light.groundColor).multiplyScalar(light.hemiIntensity / Math.PI);
}

/** For the shadow map: the same cut-out, so the shadow has the leaves' shape. */
export function createLeafDepthMaterial(map: CanvasTexture): MeshDepthMaterial {
	return new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.5, side: DoubleSide });
}
