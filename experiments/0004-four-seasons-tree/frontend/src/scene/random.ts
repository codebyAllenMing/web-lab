// Seeded random numbers. Every part of the scene draws from a stream of its own (tree, leaves, ground...), so a
// change to how one part uses its numbers does not change the others.

export type Random = {
	/** Uniform in [0, 1). */
	next: () => number;
	/** Uniform in [min, max). */
	range: (min: number, max: number) => number;
	/** Integer in [min, max]. */
	int: (min: number, max: number) => number;
	chance: (p: number) => boolean;
};

function hashString(text: string): number {
	// FNV-1a
	let h = 2166136261;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return h >>> 0;
}

export function createRandom(seed: number, stream: string): Random {
	let state = (Math.imul(seed, 0x9e3779b1) ^ hashString(stream)) >>> 0;

	// mulberry32
	const next = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};

	return {
		next,
		range: (min, max) => min + (max - min) * next(),
		int: (min, max) => min + Math.floor((max - min + 1) * next()),
		chance: (p) => next() < p,
	};
}
