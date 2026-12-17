// Branches → two geometries: every branch thick enough becomes a tapering tube, all merged into one mesh (one
// draw call); thinner twigs become line segments. Both carry `aPath`, the path distance from the root divided by
// the largest one (0 to 1), for the growth reveal later.

import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three";
import type { Tree } from "@/scene/tree";

/** Branches that start thinner than this are drawn as lines. */
export const LINE_RADIUS = 0.012;

function sidesFor(radius: number): number {
	if (radius > 0.15) return 16;
	if (radius > 0.06) return 10;
	if (radius > 0.025) return 7;
	return 5;
}

export function buildTubes(tree: Tree): BufferGeometry {
	const positions: number[] = [];
	const normals: number[] = [];
	const paths: number[] = [];
	/** The centre of each vertex's ring: growth pulls vertices near the front toward it, into a pointed tip. */
	const centers: number[] = [];
	const indices: number[] = [];

	const t = new Vector3();
	const n = new Vector3();
	const b = new Vector3();
	const ring = new Vector3();

	for (const branch of tree.branches) {
		if (branch.radii[0] < LINE_RADIUS) continue;
		const { points, radii } = branch;
		const last = points.length - 1;
		const sides = sidesFor(radii[0]);
		const base = positions.length / 3;

		// Frames by projecting the previous normal onto each new cross-section: no twist for gentle bends.
		for (let i = 0; i <= last; i++) {
			t.subVectors(points[Math.min(i + 1, last)], points[Math.max(i - 1, 0)]).normalize();
			if (i === 0) {
				n.crossVectors(t, Math.abs(t.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0));
			} else {
				n.addScaledVector(t, -n.dot(t));
			}
			n.normalize();
			b.crossVectors(t, n);

			for (let s = 0; s <= sides; s++) {
				const a = (s / sides) * Math.PI * 2;
				ring.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a));
				positions.push(
					points[i].x + ring.x * radii[i],
					points[i].y + ring.y * radii[i],
					points[i].z + ring.z * radii[i],
				);
				normals.push(ring.x, ring.y, ring.z);
				paths.push(branch.paths[i] / tree.maxPath);
				centers.push(points[i].x, points[i].y, points[i].z);
			}
		}

		const stride = sides + 1;
		for (let i = 0; i < last; i++) {
			for (let s = 0; s < sides; s++) {
				const a = base + i * stride + s;
				const c = a + stride;
				indices.push(a, a + 1, c, a + 1, c + 1, c);
			}
		}

		// Close the end with a short cone.
		const tip = positions.length / 3;
		points[last]
			.clone()
			.addScaledVector(t, radii[last])
			.toArray(positions, positions.length);
		normals.push(t.x, t.y, t.z);
		paths.push(branch.paths[last] / tree.maxPath);
		centers.push(points[last].x, points[last].y, points[last].z);
		const lastRing = base + last * stride;
		for (let s = 0; s < sides; s++) indices.push(lastRing + s, lastRing + s + 1, tip);
	}

	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
	geometry.setAttribute("aPath", new Float32BufferAttribute(paths, 1));
	geometry.setAttribute("aCenter", new Float32BufferAttribute(centers, 3));
	geometry.setIndex(indices);
	geometry.computeBoundingSphere();
	return geometry;
}

export function buildTwigs(tree: Tree): BufferGeometry {
	const positions: number[] = [];
	const paths: number[] = [];
	for (const branch of tree.branches) {
		if (branch.radii[0] >= LINE_RADIUS) continue;
		for (let i = 0; i < branch.points.length - 1; i++) {
			const p = branch.points[i];
			const q = branch.points[i + 1];
			positions.push(p.x, p.y, p.z, q.x, q.y, q.z);
			paths.push(branch.paths[i] / tree.maxPath, branch.paths[i + 1] / tree.maxPath);
		}
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geometry.setAttribute("aPath", new Float32BufferAttribute(paths, 1));
	geometry.computeBoundingSphere();
	return geometry;
}
