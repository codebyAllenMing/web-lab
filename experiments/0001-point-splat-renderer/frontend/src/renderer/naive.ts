// Deliberately naive variant of the opaque pass, used only for the A/B measurement:
// one JS object per point, and a freshly allocated array of projected objects every frame.
// Same maths as project() + splatOpaque() in raster.ts; same output up to float32 rounding
// (this path stays in float64, the fast path goes through a Float32Array scratch buffer).

import type { Camera, Raster } from "./raster";

export interface PointObject {
	x: number;
	y: number;
	z: number;
	size: number;
	base: { r: number; g: number; b: number };
	lamp: { r: number; g: number; b: number };
}

interface Projected {
	sx: number;
	sy: number;
	z: number;
	px: number;
	point: PointObject;
}

export function toObjects(pos: Float32Array, col: Float32Array, size: Float32Array, count: number): PointObject[] {
	const out: PointObject[] = [];
	for (let i = 0; i < count; i++) {
		out.push({
			x: pos[i * 3],
			y: pos[i * 3 + 1],
			z: pos[i * 3 + 2],
			size: size[i],
			base: { r: col[i * 6], g: col[i * 6 + 1], b: col[i * 6 + 2] },
			lamp: { r: col[i * 6 + 3], g: col[i * 6 + 4], b: col[i * 6 + 5] },
		});
	}
	return out;
}

export function projectObjects(cam: Camera, points: PointObject[], k: number): Projected[] {
	return points.map((point) => {
		const dx = point.x - cam.ex;
		const dy = point.y - cam.ey;
		const dz = point.z - cam.ez;
		const z = dx * cam.fx + dy * cam.fy + dz * cam.fz;
		if (z < 0.05) return { sx: 0, sy: 0, z: 0, px: 0, point };
		const s = cam.focal / z;
		return {
			sx: cam.cx + (dx * cam.rx + dy * cam.ry + dz * cam.rz) * s,
			sy: cam.cy - (dx * cam.ux + dy * cam.uy + dz * cam.uz) * s,
			z,
			px: point.size * s * k,
			point,
		};
	});
}

export function splatOpaqueObjects(r: Raster, projected: Projected[], lampOn: number): number {
	const { w, h, acc, depth } = r;
	let taps = 0;
	for (const p of projected) {
		if (p.z === 0) continue;
		const n = Math.max(1, Math.min(16, Math.ceil(p.px)));
		const half = (n - 1) * 0.5;
		const x0 = Math.max(0, Math.floor(p.sx - half));
		const y0 = Math.max(0, Math.floor(p.sy - half));
		const x1 = Math.min(w, Math.floor(p.sx - half) + n);
		const y1 = Math.min(h, Math.floor(p.sy - half) + n);
		if (x0 >= x1 || y0 >= y1) continue;
		const colour = {
			r: p.point.base.r + lampOn * p.point.lamp.r,
			g: p.point.base.g + lampOn * p.point.lamp.g,
			b: p.point.base.b + lampOn * p.point.lamp.b,
		};
		for (let y = y0; y < y1; y++) {
			for (let x = x0; x < x1; x++) {
				const idx = y * w + x;
				if (p.z < depth[idx]) {
					depth[idx] = p.z;
					acc[idx * 3] = colour.r;
					acc[idx * 3 + 1] = colour.g;
					acc[idx * 3 + 2] = colour.b;
				}
			}
		}
		taps += (x1 - x0) * (y1 - y0);
	}
	return taps;
}
