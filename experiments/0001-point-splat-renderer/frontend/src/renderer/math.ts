export const TAU = Math.PI * 2;

export type V3 = readonly [number, number, number];

export function fract(x: number): number {
	return x - Math.floor(x);
}

export function smoothstep(a: number, b: number, x: number): number {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
}

/** Small fixed-seed PRNG (mulberry32). Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function add(a: V3, b: V3): V3 {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function mul(a: V3, k: number): V3 {
	return [a[0] * k, a[1] * k, a[2] * k];
}

export function cross(a: V3, b: V3): V3 {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function length(a: V3): number {
	return Math.hypot(a[0], a[1], a[2]);
}

export function normalize(a: V3): V3 {
	return mul(a, 1 / length(a));
}

/** Two unit vectors perpendicular to `n` (and to each other). */
export function basis(n: V3): [V3, V3] {
	const helper: V3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	const e1 = normalize(cross(helper, n));
	const e2 = cross(n, e1);
	return [e1, e2];
}

export function clamp01(x: number): number {
	return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function lerp(a: number, b: number, t: number): number {
	return a + (b - a) * t;
}

/** Cheap deterministic hash of two numbers into [0, 1). Build-time only (procedural textures). */
export function hash2(a: number, b: number): number {
	return fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);
}
