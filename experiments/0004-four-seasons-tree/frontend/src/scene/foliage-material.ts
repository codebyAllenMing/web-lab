// Leaves, blossoms and petals: instanced quads with a canvas-drawn picture, cut out by its alpha.
//
// The vertex shader works out each item's state from the year and its timetable (timetable.ts): not yet open, on the
// twig moving in the wind, falling, lying on the ground, gone. The fragment shader lights it with a model of its own:
// a normal leaning to the crown's, light reduced by what lies between the item and the sun or sky (crown-light.ts),
// light bounced off its neighbours, and sunlight coming through the blade.

import {
	type CanvasTexture,
	Color,
	DoubleSide,
	PlaneGeometry,
	ShaderMaterial,
	UniformsLib,
	UniformsUtils,
	Vector2,
	Vector3,
} from "three";
import { DRIFT_DIRECTION, YEAR_SECONDS } from "@/scene/calendar";

/**
 * A quad of the given size in metres. "base": its bottom edge at the origin (a leaf on its petiole, a petal);
 * "center": centred (a bunch of blossoms).
 */
export function createQuad(width: number, height: number, anchor: "base" | "center"): PlaneGeometry {
	const geometry = new PlaneGeometry(width, height);
	if (anchor === "base") geometry.translate(0, height / 2, 0);
	return geometry;
}

export type FoliageKind = {
	/** How far the shading normal leans to the crown's normal (aCrown), 0 to 1. */
	crownMix: number;
	/** Sunlight that comes through when looking toward the sun: strength, and colour relative to the item's. */
	translucency: number;
	throughColor: [number, number, number];
	/** Share of the sunlight on its far side that comes through, seen from any angle. */
	diffuseTransmission: number;
	/** Brightness of the skylight that arrives after bouncing off neighbours, where the sky is hidden. */
	bounce: number;
	/** Years to open, to turn colour, to vanish. */
	openLength: number;
	turnLength: number;
	goneLength: number;
	/** Metres per second that the wind carries it sideways while it falls. */
	drift: number;
	/** Petals are not seen on the twig: only from the moment they let go. */
	hiddenOnTwig: boolean;
	/** Brightness of the colour once it lies on the ground. */
	groundDarken: number;
};

/** The timetable: shared by the material and its shadow, so the shadow falls with the leaf. */
const timetableVertex = /* glsl */ `
	uniform float uYear;
	uniform vec3 uWind;
	uniform vec2 uDriftDirection;
	uniform float uDrift;
	uniform float uOpenLength;
	uniform float uTurnLength;
	uniform float uGoneLength;
	uniform float uHiddenOnTwig;
	uniform float uLightBlend;
	attribute vec4 aTimes;
	attribute vec4 aFall;
	attribute vec4 aLight;
	attribute vec2 aLightGround;
	attribute vec3 aCrown;

	const float YEAR_SECONDS = ${YEAR_SECONDS.toFixed(1)};
	const float TAU = 6.28318530718;

	mat3 rotation(vec3 axis, float angle) {
		float c = cos(angle);
		float s = sin(angle);
		float t = 1.0 - c;
		vec3 a = axis;
		return mat3(
			t * a.x * a.x + c,       t * a.x * a.y + s * a.z, t * a.x * a.z - s * a.y,
			t * a.x * a.y - s * a.z, t * a.y * a.y + c,       t * a.y * a.z + s * a.x,
			t * a.x * a.z + s * a.y, t * a.y * a.z - s * a.x, t * a.z * a.z + c
		);
	}

	struct Item {
		vec3 world;
		vec3 normal;
		vec3 crown;
		vec2 light;
		float ground;
	};

	Item animate(vec3 local) {
		Item item;
		vec3 anchor = instanceMatrix[3].xyz;
		mat3 basis = mat3(instanceMatrix);
		float size = length(basis[0]);

		float scale = smoothstep(aTimes.x, aTimes.x + uOpenLength, uYear)
			* (1.0 - smoothstep(aTimes.w, aTimes.w + uGoneLength, uYear));
		// Seconds since it let go; negative while it hangs.
		float s = (uYear - aTimes.z) * YEAR_SECONDS;
		if (uHiddenOnTwig > 0.5 && s < 0.0) scale = 0.0;

		// Falling: down at its own speed, carried by the wind, swinging from side to side (starting at zero).
		// timetable.ts computes the landing point with the same formula.
		float fallTime = max(anchor.y, 0.0) / aFall.x;
		float t = clamp(s, 0.0, fallTime);
		float a = (aFall.w - 0.5) * 1.2;
		vec2 drift = vec2(
			cos(a) * uDriftDirection.x - sin(a) * uDriftDirection.y,
			sin(a) * uDriftDirection.x + cos(a) * uDriftDirection.y
		);
		vec2 side = vec2(-drift.y, drift.x);
		vec2 xz = drift * uDrift * t + side * aFall.y * sin(TAU * aFall.z * t);
		vec3 position = anchor;
		mat3 m = basis;
		float onGround = 0.0;
		if (s >= 0.0) {
			position = anchor + vec3(xz.x, -aFall.x * t, xz.y);
			// Tumbling about an axis of its own, turned flat for the last half second before it lands.
			float spin = aFall.w * TAU * 7.0;
			vec3 axis = normalize(vec3(sin(spin * 1.3), 0.6, cos(spin * 0.7)));
			mat3 tumble = rotation(axis, TAU * 0.8 * t) * basis;
			mat3 lying = mat3(vec3(cos(spin), 0.0, sin(spin)), vec3(sin(spin), 0.0, -cos(spin)), vec3(0.0, 1.0, 0.0))
				* size;
			float settle = smoothstep(fallTime - 0.5, fallTime, t);
			m = mat3(
				mix(tumble[0], lying[0], settle),
				mix(tumble[1], lying[1], settle),
				mix(tumble[2], lying[2], settle)
			);
			if (s >= fallTime) {
				onGround = 1.0;
				position.y = 0.004 + aFall.w * 0.006;
			}
		} else {
			// On the twig: swaying with the wind, a whole number of cycles per year so the loop has no seam.
			float phase = dot(anchor, vec3(0.9, 0.4, 0.7));
			float sway = sin(TAU * 40.0 * uYear + phase) + 0.4 * sin(TAU * 97.0 * uYear + phase * 2.3);
			position += uWind * (0.05 * sway * clamp(anchor.y / 6.0, 0.2, 1.0));
		}

		item.world = position + m * (local * scale);
		item.normal = normalize(m * vec3(0.0, 0.0, 1.0));
		// From the crown's normal to the ground's over the first half second: switched at once, every leaf blinked.
		item.crown = normalize(mix(aCrown, vec3(0.0, 1.0, 0.0), smoothstep(0.0, 0.5, s)));
		vec2 onTree = mix(aLight.xy, aLight.zw, uLightBlend);
		item.light = s < 0.0 ? onTree : mix(onTree, aLightGround, fallTime > 0.0 ? t / fallTime : 1.0);
		item.ground = onGround;
		return item;
	}
`;

export function createFoliageMaterial(map: CanvasTexture, kind: FoliageKind): ShaderMaterial {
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
				uCrownMix: { value: kind.crownMix },
				uTranslucency: { value: kind.translucency },
				uThroughColor: { value: new Vector3(...kind.throughColor) },
				uDiffuseTransmission: { value: kind.diffuseTransmission },
				uBounce: { value: kind.bounce },
				uGroundDarken: { value: kind.groundDarken },
				uYear: { value: 0 },
				uWind: { value: new Vector3() },
				uDriftDirection: { value: new Vector2(...DRIFT_DIRECTION) },
				uDrift: { value: kind.drift },
				uOpenLength: { value: kind.openLength },
				uTurnLength: { value: kind.turnLength },
				uGoneLength: { value: kind.goneLength },
				uHiddenOnTwig: { value: kind.hiddenOnTwig ? 1 : 0 },
				uLightBlend: { value: 0 },
				// Measurement only (Stage.probeLeaf): draw just this instance, as a square on its anchor.
				uProbe: { value: -1 },
				uProbePixels: { value: new Vector2() },
			},
		]),
		vertexShader: /* glsl */ `
			${timetableVertex}
			uniform float uGroundDarken;
			attribute vec3 aTintA;
			attribute vec3 aTintB;
			varying vec2 vUv;
			varying vec3 vNormal;
			varying vec3 vCrown;
			varying vec3 vTint;
			varying vec2 vLight;
			varying vec3 vWorldPos;
			uniform float uProbe;
			uniform vec2 uProbePixels;
			#include <fog_pars_vertex>
			void main() {
				Item item = animate(position);
				vUv = uv;
				vWorldPos = (modelMatrix * vec4(item.world, 1.0)).xyz;
				vNormal = normalize(mat3(modelMatrix) * item.normal);
				vCrown = item.crown;
				vLight = item.light;
				// Turning colour, blended gamma-encoded.
				float turned = smoothstep(aTimes.y, aTimes.y + uTurnLength, uYear);
				vec3 tint = mix(pow(aTintA, vec3(1.0 / 2.2)), pow(aTintB, vec3(1.0 / 2.2)), turned);
				vTint = pow(tint, vec3(2.2)) * mix(1.0, uGroundDarken, item.ground);
				vec4 mvPosition = viewMatrix * vec4(vWorldPos, 1.0);
				gl_Position = projectionMatrix * mvPosition;
				#include <fog_vertex>
				if (uProbe >= 0.0) {
					// Where animate() puts this item's anchor (local 0), drawn as a small square; every other item off
					// screen. The CPU's formula (timetable.ts, itemPosition) is checked against it.
					if (abs(float(gl_InstanceID) - uProbe) > 0.5) {
						gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
					} else {
						Item anchor = animate(vec3(0.0));
						vec4 clip = projectionMatrix * viewMatrix * modelMatrix * vec4(anchor.world, 1.0);
						clip.xy += (uv * 2.0 - 1.0) * uProbePixels * clip.w;
						gl_Position = clip;
					}
				}
			}
		`,
		fragmentShader: /* glsl */ `
			uniform float uProbe;
			uniform sampler2D uMap;
			uniform vec3 uSunDirection;
			uniform vec3 uSunColor;
			uniform vec3 uSkyColor;
			uniform vec3 uGroundColor;
			uniform float uCrownMix;
			uniform float uTranslucency;
			uniform vec3 uThroughColor;
			uniform float uDiffuseTransmission;
			uniform float uBounce;
			varying vec2 vUv;
			varying vec3 vNormal;
			varying vec3 vCrown;
			varying vec3 vTint;
			varying vec2 vLight;
			varying vec3 vWorldPos;
			#include <fog_pars_fragment>
			void main() {
				if (uProbe >= 0.0) {
					gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0);
					return;
				}
				vec4 tex = texture2D(uMap, vUv);
				// A hard cut. Alpha to coverage drew a pale rim around every dark leaf (Chrome, ANGLE on Metal).
				if (tex.a < 0.5) discard;

				vec3 own = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
				vec3 n = normalize(mix(own, normalize(vCrown), uCrownMix));
				vec3 view = normalize(cameraPosition - vWorldPos);
				float sun = vLight.x;
				vec3 albedo = vTint * tex.rgb;
				float wrap = clamp((dot(n, uSunDirection) + 0.4) / 1.4, 0.0, 1.0);
				// Skylight that cannot reach the item directly arrives after bouncing off its neighbours: tinted by
				// their colour, more with every bounce (albedo squared: two bounces), at the fixed brightness uBounce.
				// Without it the shade of a crown was the grey-blue sky light times a pale colour: grey.
				vec3 bounced = albedo * albedo;
				bounced *= uBounce / max(dot(bounced, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
				vec3 hemi = mix(uGroundColor, uSkyColor, n.y * 0.5 + 0.5);
				vec3 ambient = hemi * (vLight.y + (1.0 - vLight.y) * bounced);

				// Light through the blade: the sun behind the item, seen from the camera.
				float back = pow(clamp(dot(-view, uSunDirection), 0.0, 1.0), 3.0);
				// Light through the blade from any angle: the sun on the far side of it, as seen from the camera.
				float behind = clamp(dot(-own, uSunDirection), 0.0, 1.0);
				vec3 through = albedo * uThroughColor * (back * uTranslucency + behind * uDiffuseTransmission);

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

/**
 * For the shadow map, which three.js keeps in a depth texture: only the position and the cut-out matter. Shares the
 * uniforms of `material`, so the shadow moves with the items.
 */
export function createFoliageDepthMaterial(material: ShaderMaterial): ShaderMaterial {
	return new ShaderMaterial({
		side: DoubleSide,
		uniforms: material.uniforms,
		vertexShader: /* glsl */ `
			${timetableVertex}
			varying vec2 vUv;
			void main() {
				Item item = animate(position);
				vUv = uv;
				gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(item.world, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D uMap;
			varying vec2 vUv;
			void main() {
				if (texture2D(uMap, vUv).a < 0.5) discard;
				gl_FragColor = vec4(1.0);
			}
		`,
	});
}

export type FoliageFrame = {
	year: number;
	lightBlend: number;
	/** Wind on the ground plane times its strength. */
	wind: Vector3;
	sunDirection: Vector3;
	sunColor: Color;
	sunIntensity: number;
	skyColor: Color;
	groundColor: Color;
	hemiIntensity: number;
};

/** Per frame. Light in the units of MeshStandardMaterial: irradiance × albedo / π. */
export function updateFoliage(material: ShaderMaterial, frame: FoliageFrame) {
	const u = material.uniforms;
	u.uYear.value = frame.year;
	u.uLightBlend.value = frame.lightBlend;
	u.uWind.value.copy(frame.wind);
	u.uSunDirection.value.copy(frame.sunDirection).normalize();
	u.uSunColor.value.copy(frame.sunColor).multiplyScalar(frame.sunIntensity / Math.PI);
	u.uSkyColor.value.copy(frame.skyColor).multiplyScalar(frame.hemiIntensity / Math.PI);
	// Half way to the sky light: light from a green lawn turned shaded blossoms olive.
	u.uGroundColor.value
		.copy(frame.groundColor)
		.lerp(frame.skyColor, 0.5)
		.multiplyScalar(frame.hemiIntensity / Math.PI);
}
