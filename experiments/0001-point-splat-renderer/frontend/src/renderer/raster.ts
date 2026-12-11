// CPU point-splat rasterizer. No DOM, no React: only typed arrays.
//
// Pipeline per frame:
//   project()        world points -> screen scratch buffer (sx, sy, viewZ, sizePx)
//   hide()           optional: drop a range of projected points (object toggles)
//   clear()
//   splatOpaque()    depth-tested, nearest point wins, writes colour
//   splatEmissive()  depth-tested against the opaque depth (read only), additive, soft falloff
//   toneMap()        Float32 RGB accumulation -> 8-bit RGBA

export interface Camera {
	ex: number;
	ey: number;
	ez: number;
	rx: number;
	ry: number;
	rz: number;
	ux: number;
	uy: number;
	uz: number;
	fx: number;
	fy: number;
	fz: number;
	focal: number;
	cx: number;
	cy: number;
}

export function createCamera(): Camera {
	return { ex: 0, ey: 0, ez: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, focal: 1, cx: 0, cy: 0 };
}

/** Mutates `cam` in place (no per-frame allocation). World up is +y. */
export function lookAt(
	cam: Camera,
	ex: number,
	ey: number,
	ez: number,
	tx: number,
	ty: number,
	tz: number,
	fovYDeg: number,
	w: number,
	h: number,
): void {
	let fx = tx - ex;
	let fy = ty - ey;
	let fz = tz - ez;
	const fl = 1 / Math.hypot(fx, fy, fz);
	fx *= fl;
	fy *= fl;
	fz *= fl;
	// right = forward x up(0,1,0)
	let rx = -fz;
	let rz = fx;
	const rl = 1 / Math.hypot(rx, rz);
	rx *= rl;
	rz *= rl;
	// up = right x forward (ry is 0)
	cam.ux = -rz * fy;
	cam.uy = rz * fx - rx * fz;
	cam.uz = rx * fy;
	cam.ex = ex;
	cam.ey = ey;
	cam.ez = ez;
	cam.rx = rx;
	cam.ry = 0;
	cam.rz = rz;
	cam.fx = fx;
	cam.fy = fy;
	cam.fz = fz;
	cam.focal = h / 2 / Math.tan((fovYDeg * Math.PI) / 360);
	cam.cx = w / 2;
	cam.cy = h / 2;
}

export interface Raster {
	w: number;
	h: number;
	/** Linear RGB accumulation, 3 floats per pixel. */
	acc: Float32Array;
	/** View-space depth of the nearest opaque point per pixel. */
	depth: Float32Array;
}

export function createRaster(w: number, h: number): Raster {
	return { w, h, acc: new Float32Array(w * h * 3), depth: new Float32Array(w * h) };
}

export function clear(r: Raster): void {
	r.acc.fill(0);
	r.depth.fill(Infinity);
}

const NEAR = 0.05;

/**
 * Perspective-projects `count` points into `scr` (stride 4: sx, sy, viewZ, sizePx).
 * `sizePx = worldSize * focal / z * k`. Points behind the near plane get viewZ = 0.
 */
export function project(
	cam: Camera,
	pos: Float32Array,
	size: Float32Array,
	count: number,
	k: number,
	scr: Float32Array,
): void {
	const { ex, ey, ez, rx, ry, rz, ux, uy, uz, fx, fy, fz, focal, cx, cy } = cam;
	for (let i = 0, p = 0, o = 0; i < count; i++, p += 3, o += 4) {
		const dx = pos[p] - ex;
		const dy = pos[p + 1] - ey;
		const dz = pos[p + 2] - ez;
		const z = dx * fx + dy * fy + dz * fz;
		if (z < NEAR) {
			scr[o + 2] = 0;
			continue;
		}
		const s = focal / z;
		scr[o] = cx + (dx * rx + dy * ry + dz * rz) * s;
		scr[o + 1] = cy - (dx * ux + dy * uy + dz * uz) * s;
		scr[o + 2] = z;
		scr[o + 3] = size[i] * s * k;
	}
}

/** Marks the projected points [start, end) as not drawn (same marker as "behind the near plane"). */
export function hide(scr: Float32Array, start: number, end: number): void {
	for (let o = start * 4 + 2; o < end * 4; o += 4) scr[o] = 0;
}

const MAX_OPAQUE_SIDE = 16;

/**
 * Opaque points: square footprint of `ceil(sizePx)` pixels (at least 1), per-pixel depth test, nearest wins.
 * `col` is the lit colour of the frame (stride 3, see scene/lighting.ts relight()).
 * Returns the number of pixel taps visited.
 */
export function splatOpaque(r: Raster, scr: Float32Array, col: Float32Array, count: number): number {
	const { w, h, acc, depth } = r;
	let taps = 0;
	for (let i = 0, o = 0; i < count; i++, o += 4) {
		const z = scr[o + 2];
		if (z === 0) continue;
		let n = Math.ceil(scr[o + 3]);
		if (n < 1) n = 1;
		else if (n > MAX_OPAQUE_SIDE) n = MAX_OPAQUE_SIDE;
		const half = (n - 1) * 0.5;
		let x0 = Math.floor(scr[o] - half);
		let y0 = Math.floor(scr[o + 1] - half);
		let x1 = x0 + n;
		let y1 = y0 + n;
		if (x0 < 0) x0 = 0;
		if (y0 < 0) y0 = 0;
		if (x1 > w) x1 = w;
		if (y1 > h) y1 = h;
		if (x0 >= x1 || y0 >= y1) continue;
		const c = i * 3;
		const cr = col[c];
		const cg = col[c + 1];
		const cb = col[c + 2];
		for (let y = y0; y < y1; y++) {
			const row = y * w;
			for (let x = x0; x < x1; x++) {
				const idx = row + x;
				if (z < depth[idx]) {
					depth[idx] = z;
					const a = idx * 3;
					acc[a] = cr;
					acc[a + 1] = cg;
					acc[a + 2] = cb;
				}
			}
		}
		taps += (x1 - x0) * (y1 - y0);
	}
	return taps;
}

const MAX_GLOW_RADIUS = 200;

/**
 * Emissive points: round footprint of radius `sizePx` with weight (1 - d^2/r^2)^2, added to the
 * accumulation buffer. Each tap is depth-tested against the opaque depth buffer but never writes
 * depth, so emissive points never hide each other. Returns the number of pixel taps visited.
 *
 * A point smaller than `minPx` is drawn at `minPx` and dimmed by (sizePx / minPx)^2, so it keeps
 * its energy: the image has the same brightness at every internal resolution.
 */
export function splatEmissive(
	r: Raster,
	scr: Float32Array,
	col: Float32Array,
	count: number,
	minPx: number,
): number {
	const { w, h, acc, depth } = r;
	let taps = 0;
	for (let i = 0, o = 0; i < count; i++, o += 4) {
		const z = scr[o + 2];
		if (z === 0) continue;
		let rad = scr[o + 3];
		let gain = 1;
		if (rad < minPx) {
			gain = (rad * rad) / (minPx * minPx);
			rad = minPx;
		} else if (rad > MAX_GLOW_RADIUS) rad = MAX_GLOW_RADIUS;
		// Pixel (x, y) has its centre at (x + 0.5, y + 0.5).
		const sx = scr[o] - 0.5;
		const sy = scr[o + 1] - 0.5;
		let x0 = Math.ceil(sx - rad);
		let x1 = Math.floor(sx + rad);
		let y0 = Math.ceil(sy - rad);
		let y1 = Math.floor(sy + rad);
		if (x0 < 0) x0 = 0;
		if (y0 < 0) y0 = 0;
		if (x1 > w - 1) x1 = w - 1;
		if (y1 > h - 1) y1 = h - 1;
		if (x0 > x1 || y0 > y1) continue;
		const c = i * 3;
		const cr = col[c] * gain;
		const cg = col[c + 1] * gain;
		const cb = col[c + 2] * gain;
		const inv = 1 / (rad * rad);
		for (let y = y0; y <= y1; y++) {
			const dy = y - sy;
			const dy2 = dy * dy;
			const row = y * w;
			for (let x = x0; x <= x1; x++) {
				const dx = x - sx;
				let wgt = 1 - (dx * dx + dy2) * inv;
				const idx = row + x;
				if (wgt > 0 && z < depth[idx]) {
					wgt *= wgt;
					const a = idx * 3;
					acc[a] += cr * wgt;
					acc[a + 1] += cg * wgt;
					acc[a + 2] += cb * wgt;
				}
			}
		}
		taps += (x1 - x0 + 1) * (y1 - y0 + 1);
	}
	return taps;
}

const INV_GAMMA = 1 / 2.2;
/** Unlit LEDs stay faintly visible. */
const FLOOR = 7;

function curve(x: number): number {
	return FLOOR + (255 - FLOOR) * Math.pow(1 - Math.exp(-x), INV_GAMMA);
}

/** Exponential tone map (1 - e^-x) + gamma, into an RGBA byte buffer. Reference version. */
export function toneMapExact(r: Raster, out: Uint8ClampedArray, exposure: number): void {
	const acc = r.acc;
	const n = r.w * r.h;
	for (let i = 0, a = 0, o = 0; i < n; i++, a += 3, o += 4) {
		out[o] = curve(acc[a] * exposure);
		out[o + 1] = curve(acc[a + 1] * exposure);
		out[o + 2] = curve(acc[a + 2] * exposure);
		out[o + 3] = 255;
	}
}

// Same curve through a lookup table. The index is sqrt(x / (1 + x)): it maps [0, inf) to [0, 1)
// and the square root spends most of the entries on dark values, where gamma is steepest.
const LUT_SIZE = 4096;
const LUT = new Uint8Array(LUT_SIZE);
for (let i = 0; i < LUT_SIZE; i++) {
	const u = ((i + 0.5) / LUT_SIZE) ** 2;
	LUT[i] = Math.round(curve(u / (1 - u)));
}

export function toneMapLut(r: Raster, out: Uint8ClampedArray, exposure: number): void {
	const acc = r.acc;
	const n = r.w * r.h;
	const top = LUT_SIZE - 1;
	for (let i = 0, a = 0, o = 0; i < n; i++, a += 3, o += 4) {
		const x = acc[a] * exposure;
		const y = acc[a + 1] * exposure;
		const z = acc[a + 2] * exposure;
		out[o] = LUT[(Math.sqrt(x / (1 + x)) * top) | 0];
		out[o + 1] = LUT[(Math.sqrt(y / (1 + y)) * top) | 0];
		out[o + 2] = LUT[(Math.sqrt(z / (1 + z)) * top) | 0];
		out[o + 3] = 255;
	}
}
