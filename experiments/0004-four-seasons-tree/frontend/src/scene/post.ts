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
	DepthTexture,
	HalfFloatType,
	type IUniform,
	type PerspectiveCamera,
	RawShaderMaterial,
	RGBFormat,
	ShaderMaterial,
	type Scene,
	UnsignedInt101111Type,
	Vector2,
	type WebGLRenderer,
	WebGLRenderTarget,
} from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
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
	/** Grade, after tone mapping: −1 cool to 1 warm; 1 = unchanged saturation and contrast. */
	warmth: number;
	saturation: number;
	contrast: number;
	/** Film grain: strength (0 = none), and the frame it belongs to (a number from the clock). */
	grain: number;
	grainFrame: number;
};

export const defaultPost: PostSettings = {
	bloomThreshold: 1,
	bloomKnee: 1,
	bloomStrength: 0.7,
	bloomRadius: 0.5,
	exposure: 1,
	vignette: 0.22,
	warmth: 0,
	saturation: 1,
	contrast: 1,
	grain: 0,
	grainFrame: 0,
};

export type Post = {
	render: () => void;
	/**
	 * Depth of field: focus distance in metres, and the blur of a point at infinity as a share of the frame's height.
	 * Aperture 0 turns the pass off (free mode).
	 */
	setFocus: (focus: number, aperture: number) => void;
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
			uWarmth: { value: 0 },
			uSaturation: { value: 1 },
			uContrast: { value: 1 },
			uGrain: { value: 0 },
			uGrainFrame: { value: 0 },
			uGrainPixel: { value: 1 },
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
			uniform float uWarmth;
			uniform float uSaturation;
			uniform float uContrast;
			uniform float uGrain;
			uniform float uGrainFrame;
			uniform float uGrainPixel;
			varying vec2 vUv;
			float hash(vec2 p) {
				vec3 q = fract(vec3(p.xyx) * 0.1031);
				q += dot(q, q.yzx + 33.33);
				return fract((q.x + q.y) * q.z);
			}
			#include <tonemapping_pars_fragment>
			#include <colorspace_pars_fragment>
			void main() {
				vec4 color = texture2D(tDiffuse, vUv);
				color.rgb = ACESFilmicToneMapping(color.rgb);
				// White balance and saturation in display-linear light.
				color.rgb *= vec3(1.0 + 0.1 * uWarmth, 1.0, 1.0 - 0.12 * uWarmth);
				float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
				color.rgb = max(mix(vec3(luma), color.rgb, uSaturation), 0.0);
				// After tone mapping, in display-linear light: the corners darken by the same share at any exposure.
				vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
				float r = length(p) / length(vec2(uAspect, 1.0) * 0.5);
				color.rgb *= 1.0 - uVignette * smoothstep(0.35, 1.0, r);
				color = sRGBTransferOETF(vec4(color.rgb, 1.0));
				// Contrast as an S-curve in display values: above 1 toward smoothstep, below 1 toward flat.
				color.rgb = clamp(color.rgb, 0.0, 1.0);
				color.rgb = mix(color.rgb, color.rgb * color.rgb * (3.0 - 2.0 * color.rgb), uContrast - 1.0);
				// Grain: new every frame of the clock, in CSS pixels, strongest in the mid-tones.
				vec2 cell = floor(gl_FragCoord.xy / uGrainPixel);
				vec2 frame = uGrainFrame * vec2(17.31, 91.73);
				float grain = hash(cell + frame) + hash(cell * 1.7 + frame.yx) - 1.0;
				float display = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
				color.rgb += grain * uGrain * (0.3 + 2.8 * display * (1.0 - display));
				// A fixed dither of ±half a level against banding in the sky (R11F keeps 6 bits of mantissa).
				// The same in every frame: a still is still a function of the clock.
				float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
				gl_FragColor = vec4(color.rgb + (noise - 0.5) / 255.0, 1.0);
			}
		`,
	});

/**
 * Rows the blur is computed at when the picture has more than 1080 (DPR 2 on a laptop): 720. At up to 1080 rows (DPR
 * 1, a 1080p video) it runs at full size. Playing film mode at DPR 2, frames over 20 ms of 600 went from 74 to 109
 * down to 0 to 17 (NOTES, film stage 3). Only the blurred parts are softer; the sharp picture stays full size.
 */
const DOF_ROWS = 720;
/** The widest blur, and the step of the sampling spiral, in pixels of a 1080-pixel-high frame. */
const DOF_MAX = 14;
const DOF_STEP = 1.2;

/**
 * Depth of field in one pass, gathering along a spiral (after Dennis Gustafsson, "Bokeh depth of field in a single
 * pass"). Blur from a thin lens: |1 − focus / depth| × the blur at infinity, so the background levels off and the
 * foreground grows. A sample behind the pixel may blur onto it at most twice the pixel's own blur: a sharp subject
 * is not washed over by the background, while a blurred foreground spreads over what is behind it. Depth comes from
 * the scene's own render (a DepthTexture on its target): three.js's BokehPass renders depth again with an override
 * material, which would lose every leaf's and petal's motion (it is in their vertex shaders).
 */
const dofMaterial = () =>
	new ShaderMaterial({
		name: "DepthOfField",
		uniforms: {
			tScene: { value: null },
			tDepth: { value: null },
			uFocus: { value: 10 },
			uCocAtInfinity: { value: 0 },
			uNear: { value: 0.1 },
			uFar: { value: 1000 },
			uPixel: { value: new Vector2() },
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			#include <packing>
			uniform sampler2D tScene;
			uniform sampler2D tDepth;
			uniform float uFocus;
			uniform float uCocAtInfinity;
			uniform float uNear;
			uniform float uFar;
			uniform vec2 uPixel; // one pixel of a 1080-high frame, in uv
			varying vec2 vUv;
			const float GOLDEN_ANGLE = 2.39996323;
			// Alpha: how far blur reaches this pixel (its own, or a blurred foreground spreading over it), as a share
			// of MAX_BLUR; the composite takes the sharp full-size picture where it is near zero.
			const float MAX_BLUR = ${DOF_MAX.toFixed(1)};
			const float STEP = ${DOF_STEP.toFixed(2)};
			float depthAt(vec2 uv) {
				return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
			}
			// Radius of the blur disc, in 1080p pixels.
			float blur(float depth) {
				return min(0.5 * uCocAtInfinity * abs(1.0 - uFocus / depth), MAX_BLUR);
			}
			void main() {
				float centerDepth = depthAt(vUv);
				float centerBlur = blur(centerDepth);
				vec3 color = texture2D(tScene, vUv).rgb;
				float total = 1.0;
				float reach = centerBlur;
				float radius = STEP;
				float angle = 0.0;
				for (int i = 0; i < 128; i++) {
					if (radius >= MAX_BLUR) break;
					vec2 uv = vUv + vec2(cos(angle), sin(angle)) * uPixel * radius;
					vec3 sampled = texture2D(tScene, uv).rgb;
					float sampleDepth = depthAt(uv);
					float sampleBlur = blur(sampleDepth);
					if (sampleDepth > centerDepth) sampleBlur = min(sampleBlur, centerBlur * 2.0);
					float m = smoothstep(radius - 0.5, radius + 0.5, sampleBlur);
					color += mix(color / total, sampled, m);
					reach = max(reach, m * radius);
					total += 1.0;
					radius += STEP * STEP / radius;
					angle += GOLDEN_ANGLE;
				}
				gl_FragColor = vec4(color / total, reach / MAX_BLUR);
			}
		`,
	});

/** The blurred picture (see DOF_ROWS) where there is blur, the sharp full-size one elsewhere. */
const dofCompositeMaterial = () =>
	new ShaderMaterial({
		name: "DepthOfFieldComposite",
		uniforms: {
			tSharp: { value: null },
			tBlur: { value: null },
			uBlurPixels: { value: 1 },
		},
		vertexShader: /* glsl */ `
			varying vec2 vUv;
			void main() {
				vUv = uv;
				gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
			}
		`,
		fragmentShader: /* glsl */ `
			uniform sampler2D tSharp;
			uniform sampler2D tBlur;
			uniform float uBlurPixels; // MAX_BLUR in pixels of the blur target
			varying vec2 vUv;
			void main() {
				vec4 blurred = texture2D(tBlur, vUv);
				float reach = blurred.a * uBlurPixels;
				gl_FragColor = vec4(mix(texture2D(tSharp, vUv).rgb, blurred.rgb, smoothstep(0.5, 1.5, reach)), 1.0);
			}
		`,
	});

export function createPost(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): Post {
	// Linear light above 1 in 4 bytes: 11- and 10-bit floats, no alpha.
	const hdr = { type: UnsignedInt101111Type, format: RGBFormat };
	// The scene alone, antialiased; resolved once, then copied into the composer's plain buffer.
	// Its depth too, resolved from the MSAA buffer, for the depth of field.
	const sceneTarget = new WebGLRenderTarget(1, 1, { ...hdr, samples: 4, depthTexture: new DepthTexture(1, 1) });
	const composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: false }));
	// Either a plain copy or the depth of field, into the composer's buffer.
	const copy = new TexturePass(sceneTarget.texture);
	composer.addPass(copy);
	// The blur runs at fewer rows than a large picture (DOF_ROWS): its cost is per pixel (82 samples each), and at
	// DPR 2 it cost 25 to 35 ms a frame at full size. A 1080p video gets it at full size.
	const dofTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
	const dofBlur = new FullScreenQuad(dofMaterial());
	const dofUniforms = (dofBlur.material as ShaderMaterial).uniforms;
	dofUniforms.tScene.value = sceneTarget.texture;
	dofUniforms.tDepth.value = sceneTarget.depthTexture;
	const dof = new ShaderPass(dofCompositeMaterial());
	dof.uniforms.tSharp.value = sceneTarget.texture;
	dof.uniforms.tBlur.value = dofTarget.texture;
	dof.enabled = false;
	composer.addPass(dof);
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
		const u = finish.uniforms;
		u.toneMappingExposure.value = s.exposure;
		u.uVignette.value = s.vignette;
		u.uWarmth.value = s.warmth;
		u.uSaturation.value = s.saturation;
		u.uContrast.value = s.contrast;
		u.uGrain.value = s.grain;
		u.uGrainFrame.value = s.grainFrame % 4096;
	};
	apply(defaultPost);

	return {
		setFocus: (focus, aperture) => {
			dof.enabled = aperture > 0;
			copy.enabled = !dof.enabled;
			dofUniforms.uFocus.value = focus;
			// Diameter at infinity in 1080p pixels.
			dofUniforms.uCocAtInfinity.value = aperture * 1080;
		},
		render: () => {
			dofUniforms.uNear.value = camera.near;
			dofUniforms.uFar.value = camera.far;
			renderer.setRenderTarget(sceneTarget);
			renderer.render(scene, camera);
			if (dof.enabled) {
				renderer.setRenderTarget(dofTarget);
				dofBlur.render(renderer);
			}
			composer.render();
		},
		setSize: (width, height, pixelRatio) => {
			composer.setPixelRatio(pixelRatio);
			composer.setSize(width, height);
			sceneTarget.setSize(width * pixelRatio, height * pixelRatio);
			// The blur is set in pixels of a 1080-high frame: the same picture at any size.
			dofUniforms.uPixel.value.set(1 / (1080 * (width / Math.max(height, 1))), 1 / 1080);
			const rows = height * pixelRatio > 1080 ? DOF_ROWS : height * pixelRatio;
			dofTarget.setSize(Math.round((width * pixelRatio * rows) / (height * pixelRatio)), Math.round(rows));
			dof.uniforms.uBlurPixels.value = (DOF_MAX * rows) / 1080;
			finish.uniforms.uAspect.value = width / Math.max(height, 1);
			finish.uniforms.uGrainPixel.value = pixelRatio;
		},
		apply,
		dispose: () => {
			bloom.dispose();
			finish.dispose();
			dof.material.dispose();
			dofBlur.material.dispose();
			dofBlur.dispose();
			dofTarget.dispose();
			sceneTarget.depthTexture?.dispose();
			composer.dispose();
			sceneTarget.dispose();
		},
	};
}
