// Sky dome and ground. Their colours are set every frame from the environment of the year (see seasons.ts).
// The sky's shader also lights the scene: environment.ts renders it into `scene.environment`.

import {
	BackSide,
	CircleGeometry,
	Color,
	Mesh,
	MeshStandardMaterial,
	ShaderMaterial,
	SphereGeometry,
	Vector3,
} from "three";

/** Angular radius of the sun disc, radians: about twice the real sun, so it reads at 1080p. */
const SUN_RADIUS = 0.009;
/** Brightness of the glow around the sun, relative to the sunlight's radiance. */
export const AUREOLE = 0.12;
const AUREOLE_POWER = 8;
/** Cosines of the disc's soft edge, outside to inside. */
const discEdge = [Math.cos(SUN_RADIUS * 1.25), Math.cos(SUN_RADIUS)].map((c) => c.toFixed(7));

/**
 * The sky's radiance above the horizon before `uScale`, in a direction `y` up and at cosine `toSun` from the sun:
 * the same formula as the shader, for integrating the sky on the CPU (environment.ts).
 */
export function skyRadiance(out: Color, zenith: Color, horizon: Color, aureole: Color, y: number, toSun: number) {
	const t = Math.max(0, Math.min(1, y)) ** 0.45;
	const glow = Math.max(toSun, 0) ** AUREOLE_POWER;
	return out.setRGB(
		horizon.r + (zenith.r - horizon.r) * t + aureole.r * glow,
		horizon.g + (zenith.g - horizon.g) * t + aureole.g * glow,
		horizon.b + (zenith.b - horizon.b) * t + aureole.b * glow,
	);
}

/**
 * The sky: a gradient from the horizon to the zenith, a glow around the sun and the sun's disc, and one colour below
 * the horizon. Used twice: for the visible sky (below = the horizon, hidden by the ground anyway; with the disc, which
 * is brighter than 1 so the bloom takes it) and for the environment light (below = the light off the ground, no disc,
 * scaled to the sky light of the season).
 */
export function createSkyMaterial(): ShaderMaterial {
	return new ShaderMaterial({
		side: BackSide,
		depthWrite: false,
		uniforms: {
			uZenith: { value: new Color() },
			uHorizon: { value: new Color() },
			uBelow: { value: new Color() },
			uAureole: { value: new Color() },
			uDisc: { value: new Color() },
			uSunDirection: { value: new Vector3(0, 1, 0) },
			uScale: { value: new Vector3(1, 1, 1) },
		},
		vertexShader: /* glsl */ `
			varying vec3 vDir;
			void main() {
				vDir = normalize(position);
				vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
				gl_Position = p.xyww; // on the far plane
			}
		`,
		fragmentShader: /* glsl */ `
			uniform vec3 uZenith;
			uniform vec3 uHorizon;
			uniform vec3 uBelow;
			uniform vec3 uAureole;
			uniform vec3 uDisc;
			uniform vec3 uSunDirection;
			uniform vec3 uScale;
			varying vec3 vDir;
			void main() {
				vec3 d = normalize(vDir);
				float toSun = max(dot(d, uSunDirection), 0.0);
				vec3 sky = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.45))
					+ uAureole * pow(toSun, ${AUREOLE_POWER.toFixed(1)});
				sky = sky * uScale + uDisc * smoothstep(${discEdge[0]}, ${discEdge[1]}, toSun);
				gl_FragColor = vec4(mix(uBelow, sky, smoothstep(-0.03, 0.0, d.y)), 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});
}

export function createSky(): Mesh {
	const sky = new Mesh(new SphereGeometry(400, 32, 16), createSkyMaterial());
	sky.frustumCulled = false;
	sky.renderOrder = -1;
	return sky;
}

export function createGround(): Mesh {
	const ground = new Mesh(
		new CircleGeometry(300, 64),
		new MeshStandardMaterial({ color: new Color(), roughness: 1 }),
	);
	ground.rotation.x = -Math.PI / 2;
	ground.receiveShadow = true;
	return ground;
}
