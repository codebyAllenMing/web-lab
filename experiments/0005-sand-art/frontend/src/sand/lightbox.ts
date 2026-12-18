import * as THREE from "three";
import { handCapsules, MAX_CAPSULES, type HandPose } from "@/sand/hand";
import { lightboxFragment, quadVertex } from "@/sand/shaders";
import { PLATE_H, PLATE_W } from "@/sand/strokes";

export interface LightboxLook {
	/** Absorption per millimetre of sand. */
	k: number;
	/** Relative absorption per channel, green = 1: sand absorbs blue most, so thin sand glows amber. */
	sigma: [number, number, number];
	/** 0..1 */
	grain: number;
	/** Grain diameter, mm. */
	grainMm: number;
	room: number;
	exposure: number;
}

/** Plate rectangle in CSS pixels, origin top-left. */
export interface PlateRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Fit the 16:10 plate into the view with a margin, centred. */
export function plateRect(viewW: number, viewH: number): PlateRect {
	const margin = Math.max(16, Math.min(viewW, viewH) * 0.04);
	const aspect = PLATE_W / PLATE_H;
	let w = viewW - 2 * margin;
	let h = w / aspect;
	if (h > viewH - 2 * margin) {
		h = viewH - 2 * margin;
		w = h * aspect;
	}
	return { x: (viewW - w) / 2, y: (viewH - h) / 2, w, h };
}

/** Draws the lightbox and the sand on it to the canvas. */
export class Lightbox {
	readonly look: LightboxLook = {
		k: 7,
		sigma: [0.6, 1, 1.8],
		grain: 0.8,
		grainMm: 0.18,
		room: 0.015,
		exposure: 2.2,
	};
	private readonly scene = new THREE.Scene();
	private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
	private readonly material: THREE.RawShaderMaterial;

	constructor() {
		this.material = new THREE.RawShaderMaterial({
			glslVersion: THREE.GLSL3,
			vertexShader: quadVertex,
			fragmentShader: lightboxFragment,
			uniforms: {
				uH: { value: null },
				uGrid: { value: new THREE.Vector2(1, 1) },
				uDx: { value: 1 },
				uPlate: { value: new THREE.Vector4() },
				uPlateMm: { value: new THREE.Vector2(PLATE_W, PLATE_H) },
				uK: { value: 0 },
				uSigma: { value: new THREE.Vector3() },
				uGrain: { value: 0 },
				uGrainMm: { value: 0.2 },
				uRoom: { value: 0 },
				uExposure: { value: 1 },
				uHandN: { value: 0 },
				uCapAB: { value: Array.from({ length: MAX_CAPSULES }, () => new THREE.Vector4()) },
				uCapR: { value: new Array<number>(MAX_CAPSULES).fill(0) },
				uHandBox: { value: new THREE.Vector4() },
				uHandSoft: { value: 0.6 },
			},
			depthTest: false,
			depthWrite: false,
		});
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
		mesh.frustumCulled = false;
		this.scene.add(mesh);
	}

	/** The hand drawn over the plate, or null for none. */
	hand: HandPose | null = null;

	private setHand() {
		const u = this.material.uniforms;
		if (!this.hand) {
			u.uHandN.value = 0;
			return;
		}
		const caps = handCapsules(this.hand);
		u.uHandN.value = caps.length;
		let x0 = Infinity;
		let y0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		caps.forEach((c, i) => {
			u.uCapAB.value[i].set(c.ax, c.ay, c.bx, c.by);
			u.uCapR.value[i] = c.r;
			x0 = Math.min(x0, c.ax - c.r, c.bx - c.r);
			y0 = Math.min(y0, c.ay - c.r, c.by - c.r);
			x1 = Math.max(x1, c.ax + c.r, c.bx + c.r);
			y1 = Math.max(y1, c.ay + c.r, c.by + c.r);
		});
		const m = 4;
		u.uHandBox.value.set(x0 - m, y0 - m, x1 + m, y1 + m);
		// Lifted, the hand is nearer the camera than the plate it is focused on: a softer edge.
		u.uHandSoft.value = this.hand.down ? 0.6 : 1.6;
	}

	/** `rect` in CSS pixels (top-left origin); `dpr` converts to device pixels. */
	render(
		renderer: THREE.WebGLRenderer,
		field: THREE.Texture,
		gridW: number,
		gridH: number,
		dx: number,
		rect: PlateRect,
		canvasCssH: number,
		dpr: number,
	) {
		const u = this.material.uniforms;
		u.uH.value = field;
		u.uGrid.value.set(gridW, gridH);
		u.uDx.value = dx;
		u.uPlate.value.set(rect.x * dpr, (canvasCssH - rect.y - rect.h) * dpr, rect.w * dpr, rect.h * dpr);
		u.uK.value = this.look.k;
		u.uSigma.value.fromArray(this.look.sigma);
		u.uGrain.value = this.look.grain;
		u.uGrainMm.value = this.look.grainMm;
		u.uRoom.value = this.look.room;
		u.uExposure.value = this.look.exposure;
		this.setHand();
		renderer.setRenderTarget(null);
		renderer.render(this.scene, this.camera);
	}
}
