// Every leaf, blossom bunch and petal gets its numbers once: where it hangs, when it opens, turns, lets go and is
// gone, how it falls, and how much light reaches it. The vertex shader (foliage-material.ts) works out its state at
// any moment from these and the year. The landing point is computed here too, with the same formula as the shader,
// so the light on the ground is taken where the item really lands.

import { Matrix4, Vector3 } from "three";
import { DRIFT_DIRECTION, timing, YEAR_SECONDS } from "@/scene/calendar";
import { buildDensityGrid, computeLight } from "@/scene/crown-light";
import { type FoliageSet, tint } from "@/scene/foliage";
import { createRandom, hash01 } from "@/scene/random";

export type TimedSet = {
	count: number;
	/** 16 per item: on the twig (petals: where they let go). */
	matrices: Float32Array;
	/** 3: the crown's normal at the item, for shading while it hangs. */
	crown: Float32Array;
	/** 3 + 3: linear RGB before and after it turns. */
	tintA: Float32Array;
	tintB: Float32Array;
	/** 4: open, turn, let go, gone (years). Never = 2. */
	times: Float32Array;
	/** 4: falling speed m/s, swing m, swing Hz, a random number (drift direction, spin, angle on the ground). */
	fall: Float32Array;
	/** 4: light on the tree (sun, sky) in the first and in the second crown (summer, autumn). */
	light: Float32Array;
	/** 2: light where it lies on the ground. */
	lightGround: Float32Array;
};

export const palettes = {
	greens: ["#3c6a25", "#557f2a", "#2f5c2c", "#6a8c30"],
	autumn: ["#b8321c", "#d9682a", "#e6a634", "#9c2a20", "#c98a2e", "#7d7a2c"],
	blossoms: ["#fbe6ec", "#f6d2de", "#fff3f6", "#f0c4d3"],
};

const NEVER = 2;
const lerp = (range: readonly [number, number], t: number) => range[0] + (range[1] - range[0]) * t;

/** Where an item that lets go at (x, y, z) lands; the shader's formula. */
function landing(x: number, y: number, z: number, speed: number, swing: number, hz: number, w: number, drift: number) {
	const t = Math.max(y, 0) / speed;
	const a = (w - 0.5) * 1.2;
	const [d0, d1] = DRIFT_DIRECTION;
	const dx = Math.cos(a) * d0 - Math.sin(a) * d1;
	const dz = Math.sin(a) * d0 + Math.cos(a) * d1;
	const s = swing * Math.sin(2 * Math.PI * hz * t);
	return { x: x + dx * drift * t - dz * s, z: z + dz * drift * t + dx * s, seconds: t };
}

/** One item's numbers, enough to follow it on the CPU (film mode follows a leaf). */
export type FollowedItem = {
	index: number;
	anchor: Vector3;
	letGo: number;
	speed: number;
	swing: number;
	hz: number;
	/** The item's random number (drift direction, spin). */
	w: number;
	/** Metres per second the wind carries it sideways while it falls (the kind's drift). */
	drift: number;
};

/**
 * Where an item's anchor is at `year`: the position part of `animate()` in foliage-material.ts, the same formula
 * (checked against the GPU in NOTES: film, stage 3). `wind` is the shader's uWind for that moment. With `swinging`
 * false, the path without the swing from side to side (the line the film camera follows).
 */
export function itemPosition(out: Vector3, item: FollowedItem, year: number, wind: Vector3, swinging = true): Vector3 {
	const { anchor } = item;
	const s = (year - item.letGo) * YEAR_SECONDS;
	const fallTime = Math.max(anchor.y, 0) / item.speed;
	out.copy(anchor);
	if (s < 0) {
		// On the twig, swaying with the wind: whole cycles per year.
		const phase = anchor.x * 0.9 + anchor.y * 0.4 + anchor.z * 0.7;
		const sway = Math.sin(2 * Math.PI * 40 * year + phase) + 0.4 * Math.sin(2 * Math.PI * 97 * year + phase * 2.3);
		return out.addScaledVector(wind, 0.05 * sway * Math.min(1, Math.max(0.2, anchor.y / 6)));
	}
	const t = Math.min(s, fallTime);
	const a = (item.w - 0.5) * 1.2;
	const [d0, d1] = DRIFT_DIRECTION;
	const dx = Math.cos(a) * d0 - Math.sin(a) * d1;
	const dz = Math.sin(a) * d0 + Math.cos(a) * d1;
	const side = swinging ? item.swing * Math.sin(2 * Math.PI * item.hz * t) : 0;
	out.x += dx * item.drift * t - dz * side;
	out.z += dz * item.drift * t + dx * side;
	out.y -= item.speed * t;
	if (s >= fallTime) out.y = 0.004 + item.w * 0.006;
	return out;
}

function allocate(count: number): TimedSet {
	return {
		count,
		matrices: new Float32Array(count * 16),
		crown: new Float32Array(count * 3),
		tintA: new Float32Array(count * 3),
		tintB: new Float32Array(count * 3),
		times: new Float32Array(count * 4),
		fall: new Float32Array(count * 4),
		light: new Float32Array(count * 4),
		lightGround: new Float32Array(count * 2),
	};
}

/** Copies one light (2 per item) into both crown slots of `light` (4 per item). */
function bothSlots(light: Float32Array, from: Float32Array) {
	for (let i = 0; i < from.length / 2; i++) {
		const [sun, sky] = from.subarray(i * 2, i * 2 + 2);
		light.set([sun, sky, sun, sky], i * 4);
	}
}

export type Suns = { spring: Vector3; summer: Vector3; autumn: Vector3 };

export function leafTimetable(leaves: FoliageSet, seed: number, area: number, suns: Suns): TimedSet {
	const T = timing.leaf;
	const set = allocate(leaves.count);
	set.matrices.set(leaves.matrices);
	set.crown.set(leaves.crown);
	set.tintA.set(tint(leaves, seed, palettes.greens));
	set.tintB.set(tint(leaves, seed, palettes.autumn));

	const landings = new Float32Array(leaves.count * 3);
	for (let i = 0; i < leaves.count; i++) {
		const c = leaves.cluster[i];
		const h = (k: number) => hash01(seed, i, k);
		const open = lerp(T.open, 0.7 * hash01(seed, c, 11) + 0.3 * h(12));
		const turn = lerp(T.turn, 0.75 * hash01(seed, c, 13) + 0.25 * h(14));
		const letGo = Math.min(T.fallLatest, turn + lerp(T.fallAfterTurn, leaves.random[i]));
		const speed = lerp(T.speed, h(15));
		const swing = lerp(T.swing, h(16));
		const hz = lerp(T.swingHz, h(17));
		const w = h(18);
		const [x, y, z] = leaves.positions.subarray(i * 3, i * 3 + 3);
		const land = landing(x, y, z, speed, swing, hz, w, T.drift);
		const landed = letGo + land.seconds / YEAR_SECONDS;
		const gone = Math.min(0.97 - T.goneLength, Math.max(landed + 0.02, lerp(T.gone, h(19))));
		set.times.set([open, turn, letGo, gone], i * 4);
		set.fall.set([speed, swing, hz, w], i * 4);
		landings.set([land.x, 0.01, land.z], i * 3);
	}

	// Summer: the full crown. Autumn: the leaves still on the tree when it is half bare.
	const summerGrid = buildDensityGrid(leaves.positions, leaves.count, area);
	const summer = computeLight(summerGrid, leaves.positions, leaves.count, suns.summer);
	const kept: number[] = [];
	for (let i = 0; i < leaves.count; i++) {
		if (set.times[i * 4 + 2] > timing.autumnCrownAfter) kept.push(...leaves.positions.subarray(i * 3, i * 3 + 3));
	}
	const autumnGrid = buildDensityGrid(new Float32Array(kept), kept.length / 3, area);
	const autumn = computeLight(autumnGrid, leaves.positions, leaves.count, suns.autumn);
	for (let i = 0; i < leaves.count; i++) {
		set.light.set([summer[i * 2], summer[i * 2 + 1], autumn[i * 2], autumn[i * 2 + 1]], i * 4);
	}
	set.lightGround.set(computeLight(autumnGrid, landings, leaves.count, suns.autumn));
	return set;
}

export type BlossomTimes = { set: TimedSet; drop: Float32Array; light: Float32Array };

export function blossomTimetable(blossoms: FoliageSet, seed: number, area: number, suns: Suns): BlossomTimes {
	const T = timing.blossom;
	const set = allocate(blossoms.count);
	set.matrices.set(blossoms.matrices);
	set.crown.set(blossoms.crown);
	const colors = tint(blossoms, seed, palettes.blossoms);
	set.tintA.set(colors);
	set.tintB.set(colors);
	const drop = new Float32Array(blossoms.count);
	for (let i = 0; i < blossoms.count; i++) {
		const c = blossoms.cluster[i];
		const open = lerp(T.open, 0.7 * hash01(seed, c, 21) + 0.3 * hash01(seed, i, 22));
		drop[i] = lerp(T.drop, 0.6 * hash01(seed, c, 23) + 0.4 * hash01(seed, i, 24));
		// A bunch does not fall: it shrinks while its petals let go (`gone`).
		set.times.set([open, NEVER, NEVER, drop[i]], i * 4);
		set.fall.set([1, 0, 0, hash01(seed, i, 25)], i * 4);
	}
	const grid = buildDensityGrid(blossoms.positions, blossoms.count, area);
	const light = computeLight(grid, blossoms.positions, blossoms.count, suns.spring);
	bothSlots(set.light, light);
	set.lightGround.set(light);
	return { set, drop, light };
}

export function petalTimetable(
	blossoms: FoliageSet,
	bunches: BlossomTimes,
	seed: number,
	count: number,
	area: number,
	suns: Suns,
): TimedSet {
	const T = timing.petal;
	const random = createRandom(seed, "petals");
	const set = allocate(count);
	const m = new Matrix4();
	const normal = new Vector3();
	const dir = new Vector3();
	const xAxis = new Vector3();
	const landings = new Float32Array(count * 3);
	for (let i = 0; i < count; i++) {
		const j = Math.floor(random.next() * blossoms.count);
		const x = blossoms.positions[j * 3] + random.range(-0.05, 0.05);
		const y = blossoms.positions[j * 3 + 1] + random.range(-0.05, 0.05);
		const z = blossoms.positions[j * 3 + 2] + random.range(-0.05, 0.05);
		normal.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).normalize();
		dir.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1));
		dir.addScaledVector(normal, -dir.dot(normal)).normalize();
		xAxis.crossVectors(dir, normal);
		const s = random.range(0.8, 1.2);
		m.makeBasis(xAxis.multiplyScalar(s), dir.multiplyScalar(s), normal.clone().multiplyScalar(s));
		m.setPosition(x, y, z);
		m.toArray(set.matrices, i * 16);
		set.crown.set([0, 1, 0], i * 3);

		const letGo = bunches.drop[j] + random.range(-0.005, 0.02);
		const speed = lerp(T.speed, random.next());
		const swing = lerp(T.swing, random.next());
		const hz = lerp(T.swingHz, random.next());
		const w = random.next();
		const land = landing(x, y, z, speed, swing, hz, w, T.drift);
		const landed = letGo + land.seconds / YEAR_SECONDS;
		const gone = Math.min(0.97 - T.goneLength, Math.max(landed + 0.02, lerp(T.gone, random.next())));
		// Not seen on the twig: it opens when it lets go.
		set.times.set([letGo - 0.002, NEVER, letGo, gone], i * 4);
		set.fall.set([speed, swing, hz, w], i * 4);
		const [sun, sky] = bunches.light.subarray(j * 2, j * 2 + 2);
		set.light.set([sun, sky, sun, sky], i * 4);
		landings.set([land.x, 0.01, land.z], i * 3);
	}
	const cluster = new Uint32Array(count).map((_, i) => i);
	const colors = tint({ count, cluster }, seed + 1, palettes.blossoms, 0.15, 0.95);
	set.tintA.set(colors);
	set.tintB.set(colors);
	const grid = buildDensityGrid(blossoms.positions, blossoms.count, area);
	set.lightGround.set(computeLight(grid, landings, count, suns.spring));
	return set;
}
