// Wood, with snow where it faces up, and the opening growth.
//
// Snow: the amount is a uniform set every frame from the year. Tubes have normals: snow by the upward part of the
// normal. Twigs are lines without normals: snow by how level each segment lies (`aLevel`, computed once per tree).
//
// Growth is a reveal: the finished tree is on the GPU from the start, and every vertex carries its distance from the
// root along the branches (`aPath`, 0 to 1). A front (`uGrow`) moves out; nothing beyond it is drawn, the tube
// narrows to a point just behind it (vertices pulled toward `aCenter`), and a band behind it glows as new growth.
// The shadow uses the same rule, so it grows with the tree.

import {
	BufferAttribute,
	type BufferGeometry,
	Color,
	LineBasicMaterial,
	MeshDepthMaterial,
	MeshStandardMaterial,
	RGBADepthPacking,
} from "three";

const SNOW = new Color("#eef2f6");
const snowGlsl = `vec3(${SNOW.r}, ${SNOW.g}, ${SNOW.b})`;
/** Linear RGB of the glow at the growing front: the green-yellow of new shoots. */
const GLOW = new Color("#c8e070");
const glowGlsl = `vec3(${GLOW.r}, ${GLOW.g}, ${GLOW.b})`;

/** Length of the pointed tip, and of the glowing band, as shares of the longest path. */
export const GROW_TIP = 0.025;
const GROW_BAND = 0.06;

export type Bark = {
	material: MeshStandardMaterial;
	twigMaterial: LineBasicMaterial;
	depthMaterial: MeshDepthMaterial;
	/** Adds `aLevel` to a twig geometry: 1 for a level segment, 0 for an upright one. */
	prepareTwigs: (twigs: BufferGeometry) => void;
	setSnow: (amount: number) => void;
	/** Position of the growing front (0 = nothing, 1 + GROW_TIP = all) and the strength of its glow. */
	setGrowth: (front: number, glow: number) => void;
	dispose: () => void;
};

const growVertex = /* glsl */ `
	// Behind the front: full radius; toward the front: pulled to the centre of the ring, a pointed tip.
	vPath = aPath;
	transformed = mix(aCenter, transformed, smoothstep(uGrow, uGrow - ${GROW_TIP.toFixed(4)}, aPath));
`;

const growDeclarations = /* glsl */ `
	uniform float uGrow;
	uniform float uGlow;
	uniform float uGlowIntensity;
	varying float vPath;
`;

/** 1 in the band just behind the front, fading to 0 behind it. */
const glowAmount = `uGlow * (1.0 - smoothstep(0.0, ${GROW_BAND.toFixed(4)}, uGrow - vPath))`;
/** The glow's light: its colour times an intensity, above 1 with post-processing so that the bloom takes it. */
const glowLight = `${glowGlsl} * uGlowIntensity`;

/** `#include <common>` of a tube's vertex shader, with what growth needs. */
const tubeCommon = `#include <common>\nattribute float aPath;\nattribute vec3 aCenter;\n${growDeclarations}`;
/** Nothing beyond the growing front is drawn. */
const cutAtFront = "if (vPath > uGrow) discard;\n#include <clipping_planes_fragment>";

/** `glowIntensity`: 1 on a tone-mapped canvas; brighter in HDR, where only what exceeds 1 blooms. */
export function createBark(glowIntensity = 1): Bark {
	const snow = { value: 0 };
	const grow = { value: 2 };
	const glow = { value: 0 };
	const intensity = { value: glowIntensity };

	const material = new MeshStandardMaterial({ color: "#6b5a50", roughness: 0.92 });
	material.onBeforeCompile = (shader) => {
		shader.uniforms.uSnow = snow;
		shader.uniforms.uGrow = grow;
		shader.uniforms.uGlow = glow;
		shader.uniforms.uGlowIntensity = intensity;
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", tubeCommon)
			.replace("#include <begin_vertex>", `#include <begin_vertex>\n${growVertex}`);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", `#include <common>\nuniform float uSnow;\n${growDeclarations}`)
			.replace("#include <clipping_planes_fragment>", cutAtFront)
			.replace(
				"#include <normal_fragment_maps>",
				/* glsl */ `#include <normal_fragment_maps>
				{
					// normal is in view space: compare with the view-space up.
					float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
					// More snow reaches further down the sides: the edge moves from near the top toward the flanks.
					float edge0 = mix(0.55, -0.1, uSnow);
					float edge1 = mix(0.85, 0.3, uSnow);
					float lying = smoothstep(edge0, edge1, up) * min(1.0, uSnow * 1.5);
					diffuseColor.rgb = mix(diffuseColor.rgb, ${snowGlsl}, lying);
				}`,
			)
			.replace(
				"#include <emissivemap_fragment>",
				`#include <emissivemap_fragment>\ntotalEmissiveRadiance += ${glowLight} * ${glowAmount};`,
			);
	};

	const twigMaterial = new LineBasicMaterial({ color: "#4e3f38" });
	twigMaterial.onBeforeCompile = (shader) => {
		shader.uniforms.uSnow = snow;
		shader.uniforms.uGrow = grow;
		shader.uniforms.uGlow = glow;
		shader.uniforms.uGlowIntensity = intensity;
		shader.vertexShader = shader.vertexShader
			.replace(
				"#include <common>",
				`#include <common>\nattribute float aLevel;\nvarying float vLevel;\nattribute float aPath;\n` +
					growDeclarations,
			)
			.replace("#include <begin_vertex>", "#include <begin_vertex>\nvLevel = aLevel;\nvPath = aPath;");
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <common>",
				`#include <common>\nuniform float uSnow;\nvarying float vLevel;\n${growDeclarations}`,
			)
			.replace("#include <clipping_planes_fragment>", cutAtFront)
			.replace(
				"#include <color_fragment>",
				/* glsl */ `#include <color_fragment>
				{
					float level = smoothstep(0.4 * (1.0 - uSnow), 0.4 * (1.0 - uSnow) + 0.5, vLevel);
					diffuseColor.rgb = mix(diffuseColor.rgb, ${snowGlsl}, min(1.0, uSnow * 1.2) * level * 0.9);
					diffuseColor.rgb = mix(diffuseColor.rgb, ${glowLight}, ${glowAmount});
				}`,
			);
	};

	// three.js keeps the shadow map in a depth texture: only the position and what is discarded matter.
	const depthMaterial = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
	depthMaterial.onBeforeCompile = (shader) => {
		shader.uniforms.uGrow = grow;
		shader.uniforms.uGlow = glow;
		shader.uniforms.uGlowIntensity = intensity;
		shader.vertexShader = shader.vertexShader
			.replace("#include <common>", tubeCommon)
			.replace("#include <begin_vertex>", `#include <begin_vertex>\n${growVertex}`);
		shader.fragmentShader = shader.fragmentShader
			.replace("#include <common>", `#include <common>\n${growDeclarations}`)
			.replace("#include <clipping_planes_fragment>", cutAtFront);
	};

	const prepareTwigs = (twigs: BufferGeometry) => {
		const position = twigs.getAttribute("position");
		const level = new Float32Array(position.count);
		for (let i = 0; i < position.count; i += 2) {
			const dx = position.getX(i + 1) - position.getX(i);
			const dy = position.getY(i + 1) - position.getY(i);
			const dz = position.getZ(i + 1) - position.getZ(i);
			level[i] = level[i + 1] = 1 - Math.abs(dy) / Math.max(Math.hypot(dx, dy, dz), 1e-6);
		}
		twigs.setAttribute("aLevel", new BufferAttribute(level, 1));
	};

	return {
		material,
		twigMaterial,
		depthMaterial,
		prepareTwigs,
		setSnow: (amount) => {
			snow.value = amount;
		},
		setGrowth: (front, strength) => {
			grow.value = front;
			glow.value = strength;
		},
		dispose: () => {
			material.dispose();
			twigMaterial.dispose();
			depthMaterial.dispose();
		},
	};
}
