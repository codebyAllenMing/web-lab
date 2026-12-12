// Post-process on the low-resolution buffers: bloom (before tone mapping, on linear floats)
// and film grain (after tone mapping, on bytes).

import { mulberry32 } from "@/renderer/math";
import type { Raster } from "@/renderer/raster";

export interface Bloom {
	/** Adds a blurred copy of everything brighter than `threshold` back onto r.acc. */
	apply(r: Raster, threshold: number, strength: number): void;
}

/**
 * Cheap bloom: threshold + 2x downscale -> two box-blur passes per axis (about a tent filter)
 * -> bilinear upscale, added back. The blur runs on a quarter of the pixels and each box pass
 * is a running sum, so its cost does not depend on the radius.
 */
export function createBloom(w: number, h: number): Bloom {
	const lw = Math.ceil(w / 2);
	const lh = Math.ceil(h / 2);
	const a = new Float32Array(lw * lh * 3);
	const b = new Float32Array(lw * lh * 3);
	// Radius follows the resolution so the glow has the same size on screen at every setting.
	const radius = Math.max(1, Math.round(lw / 40));

	/** Box blur along one axis: `n` pixels per line, `lines` lines, `step` floats between pixels. */
	function box(src: Float32Array, dst: Float32Array, n: number, lines: number, step: number, lineStep: number): void {
		const norm = 1 / (2 * radius + 1);
		for (let line = 0; line < lines; line++) {
			const base = line * lineStep;
			for (let c = 0; c < 3; c++) {
				// Edges repeat the border pixel.
				let sum = 0;
				for (let k = -radius; k <= radius; k++) sum += src[base + Math.min(n - 1, Math.max(0, k)) * step + c];
				for (let i = 0; i < n; i++) {
					dst[base + i * step + c] = sum * norm;
					const add = Math.min(n - 1, i + radius + 1);
					const sub = Math.max(0, i - radius);
					sum += src[base + add * step + c] - src[base + sub * step + c];
				}
			}
		}
	}

	return {
		apply(r, threshold, strength) {
			const acc = r.acc;
			// Bright pass + 2x2 average.
			for (let y = 0; y < lh; y++) {
				const y0 = Math.min(h - 1, y * 2) * w;
				const y1 = Math.min(h - 1, y * 2 + 1) * w;
				for (let x = 0; x < lw; x++) {
					const x0 = Math.min(w - 1, x * 2);
					const x1 = Math.min(w - 1, x * 2 + 1);
					const o = (y * lw + x) * 3;
					for (let c = 0; c < 3; c++) {
						const p0 = acc[(y0 + x0) * 3 + c] - threshold;
						const p1 = acc[(y0 + x1) * 3 + c] - threshold;
						const p2 = acc[(y1 + x0) * 3 + c] - threshold;
						const p3 = acc[(y1 + x1) * 3 + c] - threshold;
						a[o + c] = ((p0 > 0 ? p0 : 0) + (p1 > 0 ? p1 : 0) + (p2 > 0 ? p2 : 0) + (p3 > 0 ? p3 : 0)) * 0.25;
					}
				}
			}
			for (let pass = 0; pass < 2; pass++) {
				box(a, b, lw, lh, 3, lw * 3); // horizontal
				box(b, a, lh, lw, lw * 3, 3); // vertical
			}
			// Bilinear upscale, added to the accumulation buffer.
			for (let y = 0; y < h; y++) {
				const fy = Math.max(0, (y + 0.5) / 2 - 0.5);
				const ya = Math.min(lh - 1, Math.floor(fy));
				const yb = Math.min(lh - 1, ya + 1);
				const wy = fy - ya;
				for (let x = 0; x < w; x++) {
					const fx = Math.max(0, (x + 0.5) / 2 - 0.5);
					const xa = Math.min(lw - 1, Math.floor(fx));
					const xb = Math.min(lw - 1, xa + 1);
					const wx = fx - xa;
					const o00 = (ya * lw + xa) * 3;
					const o01 = (ya * lw + xb) * 3;
					const o10 = (yb * lw + xa) * 3;
					const o11 = (yb * lw + xb) * 3;
					const o = (y * w + x) * 3;
					for (let c = 0; c < 3; c++) {
						const top = a[o00 + c] + (a[o01 + c] - a[o00 + c]) * wx;
						const bottom = a[o10 + c] + (a[o11 + c] - a[o10 + c]) * wx;
						acc[o + c] += strength * (top + (bottom - top) * wy);
					}
				}
			}
		},
	};
}

// ---- film grain ----

const TILE = 64;
export const GRAIN_TILES = 4;
/** Tiles per second. LOOP * GRAIN_HZ is a multiple of GRAIN_TILES, so the grain loops too. */
export const GRAIN_HZ = 12;

const tiles: Int8Array[] = [];
const rand = mulberry32(777);
for (let t = 0; t < GRAIN_TILES; t++) {
	const tile = new Int8Array(TILE * TILE);
	// Sum of two uniforms: a triangular distribution, closer to film grain than flat noise.
	for (let i = 0; i < tile.length; i++) tile[i] = Math.round((rand() + rand() - 1) * 127);
	tiles.push(tile);
}

/**
 * Adds one of the precomputed noise tiles (the same value on r, g, b) to an RGBA byte buffer.
 * `amount` is the largest change in 8-bit levels. `index` selects the tile; the engine passes
 * floor(t * GRAIN_HZ) % GRAIN_TILES, i.e. 0..GRAIN_TILES-1, so there are exactly GRAIN_TILES
 * distinct grain frames. Each tile also has its own fixed offset, so the 64 px repeat of one
 * tile does not line up with the next.
 */
export function applyGrain(out: Uint8ClampedArray, w: number, h: number, index: number, amount: number): void {
	const tile = tiles[index % GRAIN_TILES];
	const shiftX = (index * 23) & (TILE - 1);
	const shiftY = (index * 41) & (TILE - 1);
	const k = amount / 127;
	for (let y = 0, o = 0; y < h; y++) {
		const row = ((y + shiftY) & (TILE - 1)) * TILE;
		for (let x = 0; x < w; x++, o += 4) {
			const n = tile[row + ((x + shiftX) & (TILE - 1))] * k;
			out[o] += n;
			out[o + 1] += n;
			out[o + 2] += n;
		}
	}
}
