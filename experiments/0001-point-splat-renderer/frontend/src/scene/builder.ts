// Turns surfaces into opaque sample points (struct-of-arrays, growable typed arrays).
//
// Two things happen per point at build time:
//   1. tagging:  the point index falls inside the [start, end) range of the object (and part)
//                being built; `ranges` maps "cat", "cat.ear", ... to those ranges
//   2. lighting: `respond` returns the irradiance the point would receive from every light
//                channel at full intensity; multiplied by the albedo it is stored per channel.
//                Per frame the renderer only does  colour = sum(intensity[c] * resp[c]).
//
// Callbacks (`reject`, `tint`, `paint`) receive LOCAL coordinates, i.e. before `transform`.

import { type V3, TAU, add, basis, cross, fract, length, mul, normalize } from "../renderer/math";

export interface Range {
	start: number;
	end: number;
}

export interface OpaquePoints {
	count: number;
	/** xyz, stride 3. May be rewritten per frame for animated ranges (see objects/cat.ts). */
	pos: Float32Array;
	/** Positions as built; the source for per-frame deformation. */
	rest: Float32Array;
	/** world-space sample spacing (drives the footprint), stride 1 */
	size: Float32Array;
	/** One array per light channel: rgb the point shows when that channel is at intensity 1, stride 3. */
	resp: Float32Array[];
	/** rgb for the current frame, written by relight(), stride 3. */
	lit: Float32Array;
}

/** Writes rgb irradiance per light channel (stride 3) for a surface point with a normal. */
export type RespondFn = (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float64Array) => void;

export interface SurfaceOptions {
	/** Points per square world unit at scale 1. Defaults to the builder's current `density`. */
	density?: number;
	/** Skip samples for which this returns true (holes). */
	reject?: (x: number, y: number, z: number) => boolean;
	/** Albedo multiplier per sample (cheap texture). */
	tint?: (x: number, y: number, z: number) => number;
	/** Albedo per sample; replaces the albedo argument. */
	paint?: (x: number, y: number, z: number) => V3;
	/** Light the surface gives off itself when `channel` is on (times `tint`). */
	emission?: { channel: number; color: V3 };
	/** Receives no light at all; only `emission` shows. For things outside the room. */
	unlit?: boolean;
	/** Flip the normal (inside of a tube). */
	inward?: boolean;
}

export type Face = "x-" | "x+" | "y-" | "y+" | "z-" | "z+";

export const DEFAULT_DENSITY = 900;

// R2 low-discrepancy sequence: even coverage with far fewer holes than uniform random sampling.
const R2_A = 0.7548776662466927;
const R2_B = 0.5698402909980532;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

// Surface parameters for sample i: a grid whose cell counts follow the aspect ratio of the
// surface, jittered by R2 to break up the rows (a plain R2 lattice leaves stripes on long thin surfaces).
let gridU = 1;
let gridV = 1;
let sampleU = 0;
let sampleV = 0;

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
	/** Points per square world unit for the surfaces that follow. Reset at the start of every object. */
	density = DEFAULT_DENSITY;
	/** name -> point range. "object" for a whole object, "object.part" for a named part. */
	readonly ranges: Record<string, Range> = {};

	private pos = new Float32Array(3 * 4096);
	private size = new Float32Array(4096);
	/** Interleaved while building: channels * 3 floats per point. Split per channel in finish(). */
	private resp: Float32Array;
	private irr: Float64Array;
	private currentObject = "";
	private ox = 0;
	private oy = 0;
	private oz = 0;
	private cos = 1;
	private sin = 0;

	private readonly scale: number;
	private readonly channels: number;
	private readonly respond: RespondFn;

	constructor(scale: number, channels: number, respond: RespondFn) {
		this.scale = scale;
		this.channels = channels;
		this.respond = respond;
		this.resp = new Float32Array(channels * 3 * 4096);
		this.irr = new Float64Array(channels * 3);
	}

	/** Everything `fn` adds is tagged as object `name`. */
	object(name: string, fn: () => void): void {
		const start = this.count;
		this.currentObject = name;
		this.density = DEFAULT_DENSITY;
		fn();
		this.currentObject = "";
		this.ranges[name] = { start, end: this.count };
	}

	/** Inside object(): everything `fn` adds is also tagged as "object.name". */
	part(name: string, fn: () => void): void {
		const start = this.count;
		fn();
		this.ranges[`${this.currentObject}.${name}`] = { start, end: this.count };
	}

	/** Surfaces added by `fn` are given in local coordinates: rotated by `yaw` about +y, then moved to `origin`. */
	transform(origin: V3, yaw: number, fn: () => void): void {
		[this.ox, this.oy, this.oz] = origin;
		this.cos = Math.cos(yaw);
		this.sin = Math.sin(yaw);
		fn();
		this.ox = this.oy = this.oz = 0;
		this.cos = 1;
		this.sin = 0;
	}

	private grow(): void {
		const cap = this.size.length * 2;
		const pos = new Float32Array(cap * 3);
		const size = new Float32Array(cap);
		const resp = new Float32Array(cap * this.channels * 3);
		pos.set(this.pos);
		size.set(this.size);
		resp.set(this.resp);
		this.pos = pos;
		this.size = size;
		this.resp = resp;
	}

	private n(area: number, opts?: SurfaceOptions): number {
		return Math.max(4, Math.round(area * (opts?.density ?? this.density) * this.scale));
	}

	/** One sample. `p` and `normal` are local. */
	point(p: V3, normal: V3, albedo: V3, spacing: number, opts?: SurfaceOptions): void {
		if (opts?.reject?.(p[0], p[1], p[2])) return;
		if (this.count === this.size.length) this.grow();
		const { cos, sin } = this;
		const x = this.ox + p[0] * cos + p[2] * sin;
		const y = this.oy + p[1];
		const z = this.oz - p[0] * sin + p[2] * cos;
		const sign = opts?.inward ? -1 : 1;
		const nx = (normal[0] * cos + normal[2] * sin) * sign;
		const ny = normal[1] * sign;
		const nz = (-normal[0] * sin + normal[2] * cos) * sign;
		const tint = opts?.tint ? opts.tint(p[0], p[1], p[2]) : 1;
		const a = opts?.paint ? opts.paint(p[0], p[1], p[2]) : albedo;
		const i = this.count++;
		this.pos[i * 3] = x;
		this.pos[i * 3 + 1] = y;
		this.pos[i * 3 + 2] = z;
		this.size[i] = spacing;
		const irr = this.irr;
		if (opts?.unlit) irr.fill(0);
		else this.respond(x, y, z, nx, ny, nz, irr);
		const o = i * this.channels * 3;
		for (let c = 0; c < this.channels * 3; c++) this.resp[o + c] = a[c % 3] * tint * irr[c];
		const e = opts?.emission;
		if (e) for (let c = 0; c < 3; c++) this.resp[o + e.channel * 3 + c] += e.color[c] * tint;
	}

	/** Parallelogram `o + u*s + v*t`, s and t in [0, 1]. */
	quad(o: V3, u: V3, v: V3, normal: V3, albedo: V3, opts?: SurfaceOptions): void {
		const area = length(cross(u, v));
		const n = setGrid(this.n(area, opts), length(u) / length(v));
		const spacing = Math.sqrt(area / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			this.point(add(o, add(mul(u, sampleU), mul(v, sampleV))), normal, albedo, spacing, opts);
		}
	}

	/** Axis-aligned box (in local coordinates). Only the listed faces are sampled. */
	box(min: V3, max: V3, albedo: V3, faces: readonly Face[], opts?: SurfaceOptions): void {
		const [x0, y0, z0] = min;
		const dx = max[0] - x0;
		const dy = max[1] - y0;
		const dz = max[2] - z0;
		for (const f of faces) {
			if (f === "x-") this.quad([x0, y0, z0], [0, 0, dz], [0, dy, 0], [-1, 0, 0], albedo, opts);
			else if (f === "x+") this.quad([max[0], y0, z0], [0, 0, dz], [0, dy, 0], [1, 0, 0], albedo, opts);
			else if (f === "y-") this.quad([x0, y0, z0], [dx, 0, 0], [0, 0, dz], [0, -1, 0], albedo, opts);
			else if (f === "y+") this.quad([x0, max[1], z0], [dx, 0, 0], [0, 0, dz], [0, 1, 0], albedo, opts);
			else if (f === "z-") this.quad([x0, y0, z0], [dx, 0, 0], [0, dy, 0], [0, 0, -1], albedo, opts);
			else this.quad([x0, y0, max[2]], [dx, 0, 0], [0, dy, 0], [0, 0, 1], albedo, opts);
		}
	}

	disc(center: V3, normal: V3, radius: number, albedo: V3, opts?: SurfaceOptions): void {
		const area = Math.PI * radius * radius;
		const n = this.n(area, opts);
		const [e1, e2] = basis(normal);
		const spacing = Math.sqrt(area / n);
		for (let i = 0; i < n; i++) {
			const r = radius * Math.sqrt(fract(0.5 + i * R2_A));
			const th = TAU * fract(0.5 + i * R2_B);
			const p = add(center, add(mul(e1, r * Math.cos(th)), mul(e2, r * Math.sin(th))));
			this.point(p, normal, albedo, spacing, opts);
		}
	}

	/** Lateral surface of a cylinder / cone frustum from `a` (radius r0) to `b` (radius r1). A cone has r1 = 0. */
	tube(a: V3, b: V3, r0: number, r1: number, albedo: V3, opts?: SurfaceOptions): void {
		const axis: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
		const [e1, e2] = basis(normalize(axis));
		// Grid and spacing are sized for the widest ring, so a cone is slightly oversampled at its
		// narrow end instead of leaving holes at the wide one.
		const girth = TAU * Math.max(r0, r1);
		const area = girth * length(axis);
		const n = setGrid(this.n(area, opts), length(axis) / girth);
		const spacing = Math.sqrt(area / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			const t = sampleU;
			const th = TAU * sampleV;
			const radial = add(mul(e1, Math.cos(th)), mul(e2, Math.sin(th)));
			const p = add(add(a, mul(axis, t)), mul(radial, r0 + (r1 - r0) * t));
			this.point(p, radial, albedo, spacing, opts);
		}
	}

	/**
	 * Any surface given as a function of (u, v) in [0, 1]^2: `at` returns the local position, the
	 * normal and optionally the albedo of that sample. `area` (for the point count) and `aspect`
	 * (extent along u / extent along v) are estimates supplied by the caller.
	 */
	parametric(
		area: number,
		aspect: number,
		albedo: V3,
		at: (u: number, v: number) => { p: V3; normal: V3; albedo?: V3 },
		opts?: SurfaceOptions,
	): void {
		const n = setGrid(this.n(area, opts), aspect);
		const spacing = Math.sqrt(area / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			const s = at(sampleU, sampleV);
			this.point(s.p, s.normal, s.albedo ?? albedo, spacing, opts);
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
		opts?: SurfaceOptions,
	): void {
		const area = Math.abs(to - from) * R * TAU * r;
		const n = setGrid(this.n(area, opts), (Math.abs(to - from) * R) / (TAU * r));
		const e3 = cross(e1, e2);
		const spacing = Math.sqrt(area / n);
		for (let i = 0; i < n; i++) {
			sample(i);
			const phi = from + (to - from) * sampleU;
			const th = TAU * sampleV;
			const out = add(mul(e1, Math.cos(phi)), mul(e2, Math.sin(phi)));
			const normal = add(mul(out, Math.cos(th)), mul(e3, Math.sin(th)));
			this.point(add(add(center, mul(out, R)), mul(normal, r)), normal, albedo, spacing, opts);
		}
	}

	/** Axis-aligned ellipsoid (a sphere when the radii are equal), sampled on a Fibonacci spiral. */
	ellipsoid(center: V3, radii: V3, albedo: V3, opts?: SurfaceOptions): void {
		const [a, b, c] = radii;
		// Knud Thomsen's approximation of the surface area.
		const area = 4 * Math.PI * (((a * b) ** 1.6 + (a * c) ** 1.6 + (b * c) ** 1.6) / 3) ** (1 / 1.6);
		const n = this.n(area, opts);
		const spacing = Math.sqrt(area / n);
		for (let i = 0; i < n; i++) {
			const uy = 1 - (2 * (i + 0.5)) / n;
			const ring = Math.sqrt(1 - uy * uy);
			const th = i * GOLDEN_ANGLE;
			const ux = ring * Math.cos(th);
			const uz = ring * Math.sin(th);
			const p: V3 = [center[0] + ux * a, center[1] + uy * b, center[2] + uz * c];
			this.point(p, normalize([ux / a, uy / b, uz / c]), albedo, spacing, opts);
		}
	}

	finish(): OpaquePoints {
		const n = this.count;
		const K = this.channels;
		const resp: Float32Array[] = [];
		for (let c = 0; c < K; c++) {
			const r = new Float32Array(n * 3);
			for (let i = 0; i < n; i++) {
				const o = (i * K + c) * 3;
				r[i * 3] = this.resp[o];
				r[i * 3 + 1] = this.resp[o + 1];
				r[i * 3 + 2] = this.resp[o + 2];
			}
			resp.push(r);
		}
		const pos = this.pos.slice(0, n * 3);
		return { count: n, pos, rest: pos.slice(), size: this.size.slice(0, n), resp, lit: new Float32Array(n * 3) };
	}
}
