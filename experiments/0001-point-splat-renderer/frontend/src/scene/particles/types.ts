// Emissive points and the contract of a particle system.
//
// A system owns `count` consecutive slots in the shared emissive arrays and, every frame,
// rewrites all of them from the show state alone (immutable per-particle seeds, no state kept
// between frames). Looping motion uses age = fract(phase * integer + seed).

import { mulberry32 } from "../../renderer/math";
import type { ShowState } from "../../score/show";

export interface EmissivePoints {
	count: number;
	/** xyz, stride 3 */
	pos: Float32Array;
	/** rgb, stride 3 */
	col: Float32Array;
	/** world-space radius, stride 1 */
	radius: Float32Array;
}

export interface ParticleSystem {
	name: string;
	count: number;
	/** Writes slots [at, at + count) of `out`. */
	write(out: EmissivePoints, at: number, show: ShowState): void;
}

export function put(
	out: EmissivePoints,
	i: number,
	x: number,
	y: number,
	z: number,
	r: number,
	g: number,
	b: number,
	radius: number,
): void {
	out.pos[i * 3] = x;
	out.pos[i * 3 + 1] = y;
	out.pos[i * 3 + 2] = z;
	out.col[i * 3] = r;
	out.col[i * 3 + 1] = g;
	out.col[i * 3 + 2] = b;
	out.radius[i] = radius;
}

/** `n * stride` fixed random numbers in [0, 1). */
export function makeSeeds(n: number, stride: number, seed: number): Float32Array {
	const rand = mulberry32(seed);
	const s = new Float32Array(n * stride);
	for (let i = 0; i < s.length; i++) s[i] = rand();
	return s;
}
