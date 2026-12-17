// Where every leaf hangs, which way it faces, its colour, and how much light reaches it inside the crown.
// All of it is computed once per tree (and per sun direction for the light) and handed to the GPU as instance data.

import { Color, Matrix4, SRGBColorSpace, Vector3 } from "three";
import { createRandom } from "@/scene/random";
import type { Tree } from "@/scene/tree";

export type LeafSet = {
	count: number;
	/** 16 per leaf: base at the petiole, +y toward the tip, +z the blade's normal, uniform scale. */
	matrices: Float32Array;
	/** 3 per leaf, linear RGB. */
	tints: Float32Array;
	/** 3 per leaf: the normal of the crown's outline at the leaf. */
	crown: Float32Array;
	/** 2 per leaf: share of sunlight that reaches it, share of skylight (ambient occlusion). */
	light: Float32Array;
	/** Positions, kept for recomputing the light when the sun moves. */
	positions: Float32Array;
};

const leaf = {
	/** Branches from this depth on carry leaves; the first depth with fewer (short spurs on older wood). */
	fromDepth: 4,
	firstDepthShare: 0.5,
	/** Leaves per metre of twig. */
	perMetre: 44,
	/** Extra leaves at the end of every branch that has no leader. */
	tipCluster: [4, 7],
	/** Scale of the quad; above 1 a quad stands for a leaf and its near neighbours. */
	size: 1.7,
	sizeJitter: [0.75, 1.2],
	/** Downward pull on the direction from petiole to tip. */
	hang: 0.35,
	/** How far the blade turns toward the sky and out of the crown, against random. */
	face: 0.75,
};

// Colour by cluster: every branch of depth 4 gives its leaves one mix of these, sRGB, blended gamma-encoded.
const greens = ["#3c6a25", "#557f2a", "#2f5c2c", "#6a8c30"].map((hex) => new Color().setStyle(hex, SRGBColorSpace));

const UP = new Vector3(0, 1, 0);

export function placeLeaves(tree: Tree, seed: number): LeafSet {
	const random = createRandom(seed, "leaves");
	const tints: number[] = [];
	const matrices: number[] = [];
	const positions: number[] = [];

	// A tint for every cluster, in sRGB (Color.getRGB with SRGBColorSpace) so the blend is gamma-encoded.
	const clusterTint = new Map<number, [number, number, number]>();
	const tintOf = (branchIndex: number) => {
		let b = branchIndex;
		while (tree.branches[b].depth > 4) b = tree.branches[b].parent;
		let tint = clusterTint.get(b);
		if (!tint) {
			const a = greens[random.int(0, greens.length - 1)];
			const c = greens[random.int(0, greens.length - 1)];
			const t = random.next();
			const sa = { r: 0, g: 0, b: 0 };
			const sc = { r: 0, g: 0, b: 0 };
			a.getRGB(sa, SRGBColorSpace);
			c.getRGB(sc, SRGBColorSpace);
			tint = [sa.r + (sc.r - sa.r) * t, sa.g + (sc.g - sa.g) * t, sa.b + (sc.b - sa.b) * t];
			clusterTint.set(b, tint);
		}
		return tint;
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
	const side = new Vector3();
	const normal = new Vector3();
	const xAxis = new Vector3();
	const pos = new Vector3();
	const color = new Color();

	const addLeaf = (at: Vector3, twig: Vector3, branchIndex: number) => {
		// Direction from petiole to tip: out to one side of the twig, a little forward, hanging.
		side.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1));
		side.addScaledVector(twig, -side.dot(twig)).normalize();
		dir.copy(side).addScaledVector(twig, 0.6);
		dir.y -= leaf.hang;
		dir.normalize();

		// The blade turns toward the sky and out of the crown.
		const out = new Vector3(at.x, 0, at.z).normalize();
		normal
			.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1))
			.multiplyScalar(1 - leaf.face)
			.addScaledVector(UP, leaf.face * 0.8)
			.addScaledVector(out, leaf.face * 0.5);
		normal.addScaledVector(dir, -normal.dot(dir)).normalize();
		xAxis.crossVectors(dir, normal);

		pos.copy(at).addScaledVector(dir, 0.012);
		const s = leaf.size * random.range(leaf.sizeJitter[0], leaf.sizeJitter[1]);
		m.makeBasis(xAxis.multiplyScalar(s), dir.clone().multiplyScalar(s), normal.clone().multiplyScalar(s));
		m.setPosition(pos);
		matrices.push(...m.elements);
		positions.push(pos.x, pos.y, pos.z);

		const [r, g, b] = tintOf(branchIndex);
		const v = random.range(0.9, 1.1);
		color.setRGB(r * v, g * v, b * v, SRGBColorSpace);
		tints.push(color.r, color.g, color.b);
	};

	const twig = new Vector3();
	const at = new Vector3();
	tree.branches.forEach((branch, index) => {
		if (branch.depth < leaf.fromDepth) return;
		const { points } = branch;
		for (let i = 0; i < points.length - 1; i++) {
			twig.subVectors(points[i + 1], points[i]);
			const length = twig.length();
			twig.divideScalar(length);
			const density = leaf.perMetre * (branch.depth === leaf.fromDepth ? leaf.firstDepthShare : 1);
			const n = Math.floor(length * density + random.next());
			for (let k = 0; k < n; k++) {
				at.copy(points[i]).addScaledVector(twig, length * random.next());
				addLeaf(at, twig, index);
			}
		}
		if (!hasLeader.has(index)) {
			const last = points.length - 1;
			twig.subVectors(points[last], points[last - 1]).normalize();
			const n = random.int(leaf.tipCluster[0], leaf.tipCluster[1]);
			for (let k = 0; k < n; k++) addLeaf(points[last], twig, index);
		}
	});

	const count = positions.length / 3;
	const set: LeafSet = {
		count,
		matrices: new Float32Array(matrices),
		tints: new Float32Array(tints),
		crown: new Float32Array(count * 3),
		light: new Float32Array(count * 2),
		positions: new Float32Array(positions),
	};
	computeCrownNormals(set);
	return set;
}

/** Normals of an ellipsoid fitted to the leaves' bounding box: the crown shades as one round mass. */
function computeCrownNormals(set: LeafSet) {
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

// Light inside the crown: the leaves are counted into a grid, and from every leaf the leaf area on the way out
// is summed, toward the sun and toward a few directions of the sky. Transmission = exp(-optical depth).
const grid = {
	cell: 0.35,
	/** Leaf area that blocks light, per leaf, square metres; the shader's quad is 0.065 x 0.12, about 70 % leaf. */
	leafArea: 0.0055,
	/** Projection factor of randomly turned leaves (0.5), times a gain chosen by eye. */
	extinction: 0.5 * 0.3,
};

const skyDirections = [
	new Vector3(0, 1, 0),
	...[0, 1, 2, 3, 4, 5].map((k) => {
		const a = (k / 6) * Math.PI * 2;
		return new Vector3(Math.cos(a) * 0.8, 0.6, Math.sin(a) * 0.8).normalize();
	}),
	...[0, 1, 2, 3].map((k) => {
		const a = ((k + 0.5) / 4) * Math.PI * 2;
		return new Vector3(Math.cos(a), 0.05, Math.sin(a)).normalize();
	}),
];

export function computeLeafLight(set: LeafSet, sunDirection: Vector3) {
	const { positions, count, light } = set;
	if (count === 0) return;
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < count; i++) {
		for (let a = 0; a < 3; a++) {
			min[a] = Math.min(min[a], positions[i * 3 + a]);
			max[a] = Math.max(max[a], positions[i * 3 + a]);
		}
	}
	const size = grid.cell;
	const dims = [0, 1, 2].map((a) => Math.ceil((max[a] - min[a]) / size) + 1);
	const [nx, ny, nz] = dims;
	const density = new Float32Array(nx * ny * nz);
	const cellOf = (x: number, y: number, z: number) => {
		const i = Math.floor((x - min[0]) / size);
		const j = Math.floor((y - min[1]) / size);
		const k = Math.floor((z - min[2]) / size);
		if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return -1;
		return (k * ny + j) * nx + i;
	};
	// Optical depth per metre travelled through a cell.
	const perLeaf = (grid.leafArea * leaf.size * leaf.size * grid.extinction) / (size * size * size);
	for (let i = 0; i < count; i++) {
		density[cellOf(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])] += perLeaf;
	}

	const step = size * 0.5;
	const march = (x: number, y: number, z: number, d: Vector3) => {
		let depth = 0;
		// Start one cell out: the leaf's own cluster is counted by the floor in the shader, not here.
		for (let t = size; ; t += step) {
			const c = cellOf(x + d.x * t, y + d.y * t, z + d.z * t);
			if (c < 0) break;
			depth += density[c] * step;
		}
		return Math.exp(-depth);
	};

	const sun = sunDirection.clone().normalize();
	for (let i = 0; i < count; i++) {
		const x = positions[i * 3];
		const y = positions[i * 3 + 1];
		const z = positions[i * 3 + 2];
		light[i * 2] = march(x, y, z, sun);
		let sky = 0;
		for (const d of skyDirections) sky += march(x, y, z, d);
		light[i * 2 + 1] = sky / skyDirections.length;
	}
}
