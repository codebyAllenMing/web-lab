// Post-processing: the scene is rendered in HDR → bloom of what is brighter than 1 → ACES tone mapping → vignette →
// sRGB. Tone mapping moved here from the renderer: rendering into a render target, three.js skips the materials' own
// tone mapping and colour space chunks, so the target holds linear light.
//
// Cost (NOTES, "Film, stage 1"): the scene goes into its own 4× MSAA target in R11F_G11F_B10F, 4 bytes a pixel; half
// float, 8 bytes, cost 9 ms more a frame at DPR 2 on an M2. It is resolved once and copied into the composer's plain
// buffer: UnrealBloomPass adds its result back onto its input, and onto an MSAA target that is another full-screen
// pass and resolve (30 ms a frame at DPR 2).
//
// Bloom takes only real lights: it starts at 1.0 in linear light, which lit surfaces do not reach (measured: the
// brightest, snow, is just under 1), and is full at 2. Above that: the sun's disc and the glow of the growing tips.
// Snowflakes are just over 1, so that ACES leaves them white against a winter sky; they bloom only a little.

import {
	type Camera,
	type IUniform,
	RawShaderMaterial,
	RGBFormat,
	type Scene,
	UnsignedInt101111Type,
	Vector2,
	type WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { TexturePass } from "three/addons/postprocessing/TexturePass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

export type PostSettings = {
	/** Linear-light luminance at which a pixel starts to bloom; fully at threshold + knee. */
	bloomThreshold: number;
	bloomKnee: number;
	bloomStrength: number;
	/** 0 to 1: how far the bloom spreads. */
	bloomRadius: number;
	exposure: number;
	/** How much darker the corners are, 0 to 1. */
	vignette: number;
};

export const defaultPost: PostSettings = {
	bloomThreshold: 1,
	bloomKnee: 1,
	bloomStrength: 0.7,
	bloomRadius: 0.5,
	exposure: 1,
	vignette: 0.22,
};

export type Post = {
	render: () => void;
	setSize: (width: number, height: number, pixelRatio: number) => void;
	/** Every value may change per frame (the film mode drives them from the clock). */
	apply: (settings: PostSettings) => void;
	dispose: () => void;
};

const finishMaterial = () =>
	new RawShaderMaterial({
		name: "Finish",
		defines: { ACES_FILMIC_TONE_MAPPING: "", SRGB_TRANSFER: "" },
		uniforms: {
			tDiffuse: { value: null },
			toneMappingExposure: { value: 1 },
			uVignette: { value: 0 },
			uAspect: { value: 1 },
		},
		vertexShader: /* glsl */ `
			precision highp float;
			uniform mat4 modelViewMatrix;
			uniform mat4 projectionMatrix;
			attribute vec3 position;
			attribute vec2 uv;
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			precision highp float;
			uniform sampler2D tDiffuse;
			uniform float uVignette;
			uniform float uAspect;
			varying vec2 vUv;
			#include <tonemapping_pars_fragment>
			#include <colorspace_pars_fragment>
			void main() {
				vec4 color = texture2D(tDiffuse, vUv);
				color.rgb = ACESFilmicToneMapping(color.rgb);
				// After tone mapping, in display-linear light: the corners darken by the same share at any exposure.
				vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
				float r = length(p) / length(vec2(uAspect, 1.0) * 0.5);
				color.rgb *= 1.0 - uVignette * smoothstep(0.35, 1.0, r);
				color = sRGBTransferOETF(vec4(color.rgb, 1.0));
				// A fixed dither of ±half a level against banding in the sky (R11F keeps 6 bits of mantissa). The same in
				// every frame: a still is still a function of the clock.
				float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
				gl_FragColor = vec4(color.rgb + (noise - 0.5) / 255.0, 1.0);
			}
		`,
	});

export function createPost(renderer: WebGLRenderer, scene: Scene, camera: Camera): Post {
	// Linear light above 1 in 4 bytes: 11- and 10-bit floats, no alpha.
	const hdr = { type: UnsignedInt101111Type, format: RGBFormat };
	// The scene alone, antialiased; resolved once, then copied into the composer's plain buffer.
	const sceneTarget = new WebGLRenderTarget(1, 1, { ...hdr, samples: 4 });
	const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false }));
	composer.addPass(new TexturePass(sceneTarget.texture));
	const bloom = new UnrealBloomPass(new Vector2(1, 1), defaultPost.bloomStrength, defaultPost.bloomRadius, 1);
	composer.addPass(bloom);
	const finish = new ShaderPass(finishMaterial());
	composer.addPass(finish);

	const apply = (s: PostSettings) => {
		bloom.threshold = s.bloomThreshold;
		// UnrealBloomPass sets 0.01: a hard edge, where anything just over the threshold blooms at full strength.
		(bloom.highPassUniforms as Record<string, IUniform>).smoothWidth.value = s.bloomKnee;
		bloom.strength = s.bloomStrength;
		bloom.radius = s.bloomRadius;
		finish.uniforms.toneMappingExposure.value = s.exposure;
		finish.uniforms.uVignette.value = s.vignette;
	};
	apply(defaultPost);

	return {
		render: () => {
			renderer.setRenderTarget(sceneTarget);
			renderer.render(scene, camera);
			composer.render();
		},
		setSize: (width, height, pixelRatio) => {
			composer.setPixelRatio(pixelRatio);
			composer.setSize(width, height);
			sceneTarget.setSize(width * pixelRatio, height * pixelRatio);
			finish.uniforms.uAspect.value = width / Math.max(height, 1);
		},
		apply,
		dispose: () => {
			bloom.dispose();
			finish.dispose();
			composer.dispose();
			sceneTarget.dispose();
		},
	};
}
