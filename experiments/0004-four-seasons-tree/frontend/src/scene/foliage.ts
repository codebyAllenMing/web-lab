// What hangs on the twigs (leaves, blossoms): where each one sits, which way it faces, and its colour.
// Computed once per tree and handed to the GPU as instance data.

import { Color, Matrix4, SRGBColorSpace, Vector3 } from "three";
import { createRandom, hash01 } from "@/scene/random";
import type { Tree } from "@/scene/tree";

export type Placement = {
	/** Branches from this depth on carry them; the first depth with fewer (short spurs on older wood). */
	fromDepth: number;
	firstDepthShare: number;
	/** Per metre of twig. */
	perMetre: number;
	/** Extra ones at the end of every branch that nothing grows on from its end point. */
	tipCluster: [number, number];
	sizeJitter: [number, number];
	/** Downward pull on the direction from the twig outward. */
	hang: number;
	/** How far the face turns toward the sky and out of the crown, against random. */
	face: number;
	/** Distance from the twig, metres. */
	offset: number;
};

export const leafPlacement: Placement = {
	fromDepth: 4,
	firstDepthShare: 0.5,
	perMetre: 44,
	tipCluster: [4, 7],
	sizeJitter: [0.75, 1.2],
	hang: 0.35,
	face: 0.75,
	offset: 0.012,
};

/** Cherry blossoms come in bunches of three to five on short spurs: one quad stands for a bunch. */
export const blossomPlacement: Placement = {
	fromDepth: 4,
	firstDepthShare: 0.4,
	perMetre: 60,
	tipCluster: [5, 9],
	sizeJitter: [0.8, 1.25],
	hang: 0.1,
	face: 0.55,
	offset: 0.03,
};

export type FoliageSet = {
	count: number;
	/** 16 per item: origin at the attachment point, +y outward (petiole to tip), +z the face's normal. */
	matrices: Float32Array;
	/** 3 per item. */
	positions: Float32Array;
	/** 3 per item: the normal of the crown's outline at the item (or any normal the shading should lean to). */
	crown: Float32Array;
	/** The colour group: the depth-4 branch it grows from. */
	cluster: Uint32Array;
	/** A fixed random number per item, for which ones fall first and similar choices. */
	random: Float32Array;
};

const UP = new Vector3(0, 1, 0);

export function placeFoliage(tree: Tree, seed: number, stream: string, p: Placement): FoliageSet {
	const random = createRandom(seed, stream);
	const matrices: number[] = [];
	const positions: number[] = [];
	const clusters: number[] = [];

	const clusterOf = (branchIndex: number) => {
		let b = branchIndex;
		while (tree.branches[b].depth > 4) b = tree.branches[b].parent;
		return b;
	};

	// Branches that something grows on from their end point: their tip needs no cluster.
	const hasLeader = new Set<number>();
	for (const b of tree.branches) {
		if (b.parent < 0) continue;
		const parent = tree.branches[b.parent];
		if (b.points[0].equals(parent.points[parent.points.length - 1])) hasLeader.add(b.parent);
	}

	const m = new Matrix4();
	const dir = new Vector3();
	const normal = new Vector3();
	const xAxis = new Vector3();
	const out = new Vector3();
	const pos = new Vector3();

	const add = (at: Vector3, twig: Vector3, cluster: number) => {
		// Outward: to one side of the twig, a little forward, hanging.
		dir.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1));
		dir.addScaledVector(twig, -dir.dot(twig)).normalize().addScaledVector(twig, 0.6);
		dir.y -= p.hang;
		dir.normalize();

		// The face turns toward the sky and out of the crown.
		out.set(at.x, 0, at.z).normalize();
		normal
			.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1))
			.multiplyScalar(1 - p.face)
			.addScaledVector(UP, p.face * 0.8)
			.addScaledVector(out, p.face * 0.5);
		normal.addScaledVector(dir, -normal.dot(dir)).normalize();
		xAxis.crossVectors(dir, normal);

		pos.copy(at).addScaledVector(dir, p.offset);
		const s = random.range(p.sizeJitter[0], p.sizeJitter[1]);
		m.makeBasis(xAxis.multiplyScalar(s), dir.multiplyScalar(s), normal.multiplyScalar(s));
		m.setPosition(pos);
		matrices.push(...m.elements);
		positions.push(pos.x, pos.y, pos.z);
		clusters.push(cluster);
	};

	const twig = new Vector3();
	const at = new Vector3();
	tree.branches.forEach((branch, index) => {
		if (branch.depth < p.fromDepth) return;
		const cluster = clusterOf(index);
		const { points } = branch;
		const density = p.perMetre * (branch.depth === p.fromDepth ? p.firstDepthShare : 1);
		for (let i = 0; i < points.length - 1; i++) {
			twig.subVectors(points[i + 1], points[i]);
			const length = twig.length();
			twig.divideScalar(length);
			const n = Math.floor(length * density + random.next());
			for (let k = 0; k < n; k++) {
				at.copy(points[i]).addScaledVector(twig, length * random.next());
				add(at, twig, cluster);
			}
		}
		if (!hasLeader.has(index)) {
			const last = points.length - 1;
			twig.subVectors(points[last], points[last - 1]).normalize();
			const n = random.int(p.tipCluster[0], p.tipCluster[1]);
			for (let k = 0; k < n; k++) add(points[last], twig, cluster);
		}
	});

	const count = positions.length / 3;
	const set: FoliageSet = {
		count,
		matrices: new Float32Array(matrices),
		positions: new Float32Array(positions),
		crown: new Float32Array(count * 3),
		cluster: new Uint32Array(clusters),
		random: new Float32Array(count),
	};
	for (let i = 0; i < count; i++) set.random[i] = random.next();
	computeCrownNormals(set);
	return set;
}

/** The items for which `keep` is true, as a new set. */
export function subset(set: FoliageSet, keep: (i: number) => boolean): FoliageSet {
	const index: number[] = [];
	for (let i = 0; i < set.count; i++) if (keep(i)) index.push(i);
	const pick = <T extends Float32Array | Uint32Array>(source: T, size: number, target: T) => {
		index.forEach((from, to) => target.set(source.subarray(from * size, from * size + size), to * size));
		return target;
	};
	const count = index.length;
	return {
		count,
		matrices: pick(set.matrices, 16, new Float32Array(count * 16)),
		positions: pick(set.positions, 3, new Float32Array(count * 3)),
		crown: pick(set.crown, 3, new Float32Array(count * 3)),
		cluster: pick(set.cluster, 1, new Uint32Array(count)),
		random: pick(set.random, 1, new Float32Array(count)),
	};
}

/**
 * Linear RGB per item. Every cluster gets its own mix of two colours of the palette (sRGB, blended gamma-encoded),
 * every item ± `jitter` in brightness. The choice depends on the seed and the cluster only, so the same branch
 * keeps its place in the palette when the palette changes.
 */
export function tint(
	set: Pick<FoliageSet, "count" | "cluster">,
	seed: number,
	palette: string[],
	jitter = 0.1,
	darken = 1,
): Float32Array {
	const colors = palette.map((hex) => {
		const c = new Color().setStyle(hex, SRGBColorSpace);
		const s = { r: 0, g: 0, b: 0 };
		c.getRGB(s, SRGBColorSpace);
		return s;
	});
	const out = new Float32Array(set.count * 3);
	const color = new Color();
	for (let i = 0; i < set.count; i++) {
		const c = set.cluster[i];
		const a = colors[Math.floor(hash01(seed, c, 1) * colors.length)];
		const b = colors[Math.floor(hash01(seed, c, 2) * colors.length)];
		const t = hash01(seed, c, 3);
		const v = darken * (1 - jitter + 2 * jitter * hash01(seed, c, i, 4));
		color.setRGB(
			(a.r + (b.r - a.r) * t) * v,
			(a.g + (b.g - a.g) * t) * v,
			(a.b + (b.b - a.b) * t) * v,
			SRGBColorSpace,
		);
		color.toArray(out, i * 3);
	}
	return out;
}

/** Normals of an ellipsoid fitted to the items' bounding box: the crown shades as one round mass. */
function computeCrownNormals(set: FoliageSet) {
	const { positions, crown, count } = set;
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < count; i++) {
		for (let a = 0; a < 3; a++) {
			min[a] = Math.min(min[a], positions[i * 3 + a]);
			max[a] = Math.max(max[a], positions[i * 3 + a]);
		}
	}
	const c = [0, 1, 2].map((a) => (min[a] + max[a]) / 2);
	const r = [0, 1, 2].map((a) => Math.max((max[a] - min[a]) / 2, 0.1));
	const n = new Vector3();
	for (let i = 0; i < count; i++) {
		n.set(
			(positions[i * 3] - c[0]) / (r[0] * r[0]),
			(positions[i * 3 + 1] - c[1]) / (r[1] * r[1]),
			(positions[i * 3 + 2] - c[2]) / (r[2] * r[2]),
		).normalize();
		n.toArray(crown, i * 3);
	}
}
