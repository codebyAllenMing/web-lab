// Sky dome and ground. Their colours are set every frame from the environment of the year (see seasons.ts).

import {
	BackSide,
	CircleGeometry,
	Color,
	Mesh,
	MeshStandardMaterial,
	ShaderMaterial,
	SphereGeometry,
} from "three";

export function createSky(): Mesh {
	const material = new ShaderMaterial({
		side: BackSide,
		depthWrite: false,
		uniforms: {
			uZenith: { value: new Color() },
			uHorizon: { value: new Color() },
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
			varying vec3 vDir;
			void main() {
				float h = clamp(vDir.y, 0.0, 1.0);
				gl_FragColor = vec4(mix(uHorizon, uZenith, pow(h, 0.45)), 1.0);
				#include <tonemapping_fragment>
				#include <colorspace_fragment>
			}
		`,
	});
	const sky = new Mesh(new SphereGeometry(400, 32, 16), material);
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
