// Turns surfaces into opaque sample points (struct-of-arrays, growable typed arrays).
// Lighting is baked per point at build time into two colours:
//   base = albedo * (ambient + window light)      always on
//   lamp = albedo * lamp light (+ self emission)  multiplied by lampOn(t) at render time

import { type V3, TAU, add, basis, cross, fract, length, mul, normalize } from "../renderer/math";

export interface OpaquePoints {
	count: number;
	/** xyz, stride 3 */
	pos: Float32Array;
	/** base rgb + lamp rgb, stride 6 */
	col: Float32Array;
	/** world-space sample spacing (drives the footprint), stride 1 */
	size: Float32Array;
}

/** Writes 6 light multipliers (base rgb, lamp rgb) for a surface point with a normal. */
export type LightFn = (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float64Array) => void;

export interface SurfaceOptions {
	/** Skip samples for which this returns true (holes). */
	reject?: (x: number, y: number, z: number) => boolean;
	/** Albedo multiplier per sample (cheap texture). */
	tint?: (x: number, y: number, z: number) => number;
	/** Self emission added to the lamp colour. */
	emission?: V3;
	/** Flip the normal (inside of a tube). */
	inward?: boolean;
}

// R2 low-discrepancy sequence: even coverage with far fewer holes than uniform random sampling.
const R2_A = 0.7548776662466927;
const R2_B = 0.5698402909980532;

// Surface parameters for sample i. A plain R2 lattice is only even on a square domain: on a long
// thin surface (a lamp shade unrolled is 3:1, a window bar 15:1) it leaves stripes of holes.
// So: a grid whose cell counts follow the aspect ratio, jittered by R2 to break up the rows.
let gridU = 1;
let gridV = 1;
let sampleU = 0;
let sampleV = 0;

/** Chooses the grid for about `n` samples on a domain `aspect` times longer in u than in v. Returns the real count. */
function setGrid(n: number, aspect: number): number {
	gridU = Math.max(1, Math.round(Math.sqrt(n * aspect)));
	gridV = Math.max(1, Math.ceil(n / gridU));
	return gridU * gridV;
}

function sample(i: number): void {
	sampleU = ((i % gridU) + 0.5 + 0.6 * (fract(i * R2_A) - 0.5)) / gridU;
	sampleV = (Math.floor(i / gridU) + 0.5 + 0.6 * (fract(i * R2_B) - 0.5)) / gridV;
}

export class PointBuilder {
	count = 0;
	private pos = new Float32Array(3 * 4096);
	private col = new Float32Array(6 * 4096);
	private size = new Float32Array(4096);
	private lit = new Float64Array(6);
	private scale: number;
	private light: LightFn;

	constructor(scale: number, light: LightFn) {
		this.scale = scale;
		this.light = light;
	}

	private grow(): void {
		const cap = this.size.length * 2;
		const pos = new Float32Array(cap * 3);
		const col = new Float32Array(cap * 6);
		const size = new Float32Array(cap);
		pos.set(this.pos);
		col.set(this.col);
		size.set(this.size);
		this.pos = pos;
		this.col = col;
		this.size = size;
	}

	private n(base: number): number {
		return Math.max(8, Math.round(base * this.scale));
	}

	private put(p: V3, normal: V3, albedo: V3, spacing: number, opts?: SurfaceOptions): void {
		if (opts?.reject?.(p[0], p[1], p[2])) return;
		if (this.count === this.size.length) this.grow();
		const sign = opts?.inward ? -1 : 1;
		const lit = this.lit;
		this.light(p[0], p[1], p[2], normal[0] * sign, normal[1] * sign, normal[2] * sign, lit);
		const tint = opts?.tint ? opts.tint(p[0], p[1], p[2]) : 1;
		const i = this.count++;
		this.pos[i * 3] = p[0];
		this.pos[i * 3 + 1] = p[1];
		this.pos[i * 3 + 2] = p[2];
		const e = opts?.emission;
		for (let c = 0; c < 3; c++) {
			this.col[i * 6 + c] = albedo[c] * tint * lit[c];
			this.col[i * 6 + 3 + c] = albedo[c] * tint * lit[3 + c] + (e ? e[c] : 0);
		}
		this.size[i] = spacing;
	}

	/** Parallelogram `o + a*u + b*v`, a and b in [0, 1]. */
	quad(o: V3, u: V3, v: V3, normal: V3, albedo: V3, baseCount: number, opts?: SurfaceOptions): void {
		const n = setGrid(this.n(baseCount), length(u) / length(v));
		const spacing = Math.sqrt(length(cross(u, v)) / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			this.put(add(o, add(mul(u, sampleU), mul(v, sampleV))), normal, albedo, spacing, opts);
		}
	}

	disc(center: V3, normal: V3, radius: number, albedo: V3, baseCount: number, opts?: SurfaceOptions): void {
		const n = this.n(baseCount);
		const [e1, e2] = basis(normal);
		const spacing = Math.sqrt((Math.PI * radius * radius) / n);
		for (let i = 0; i < n; i++) {
			const r = radius * Math.sqrt(fract(0.5 + i * R2_A));
			const th = TAU * fract(0.5 + i * R2_B);
			const p = add(center, add(mul(e1, r * Math.cos(th)), mul(e2, r * Math.sin(th))));
			this.put(p, normal, albedo, spacing, opts);
		}
	}

	/** Lateral surface of a cylinder / cone frustum from `a` (radius r0) to `b` (radius r1). */
	tube(a: V3, b: V3, r0: number, r1: number, albedo: V3, baseCount: number, opts?: SurfaceOptions): void {
		const axis: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
		const [e1, e2] = basis(normalize(axis));
		// Grid and spacing are sized for the widest ring, so a cone is slightly oversampled at its
		// narrow end instead of leaving holes at the wide one.
		const girth = TAU * Math.max(r0, r1);
		const n = setGrid(this.n(baseCount), length(axis) / girth);
		const spacing = Math.sqrt((girth * length(axis)) / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			const t = sampleU;
			const th = TAU * sampleV;
			const radial = add(mul(e1, Math.cos(th)), mul(e2, Math.sin(th)));
			const p = add(add(a, mul(axis, t)), mul(radial, r0 + (r1 - r0) * t));
			this.put(p, radial, albedo, spacing, opts);
		}
	}

	/** Part of a torus lying in the plane spanned by e1, e2 (major radius R, minor radius r). */
	torusArc(
		center: V3,
		e1: V3,
		e2: V3,
		R: number,
		r: number,
		from: number,
		to: number,
		albedo: V3,
		baseCount: number,
		opts?: SurfaceOptions,
	): void {
		const n = setGrid(this.n(baseCount), (Math.abs(to - from) * R) / (TAU * r));
		const e3 = cross(e1, e2);
		const spacing = Math.sqrt((Math.abs(to - from) * R * TAU * r) / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			const phi = from + (to - from) * sampleU;
			const th = TAU * sampleV;
			const out = add(mul(e1, Math.cos(phi)), mul(e2, Math.sin(phi)));
			const normal = add(mul(out, Math.cos(th)), mul(e3, Math.sin(th)));
			this.put(add(add(center, mul(out, R)), mul(normal, r)), normal, albedo, spacing, opts);
		}
	}

	finish(): OpaquePoints {
		const c = this.count;
		return {
			count: c,
			pos: this.pos.slice(0, c * 3),
			col: this.col.slice(0, c * 6),
			size: this.size.slice(0, c),
		};
	}
}
