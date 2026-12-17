// The tree as data: a recursive function that walks a few bending steps and calls itself for the children.
// No geometry here; tree-geometry.ts turns the branches into tubes and lines.

import { Vector3 } from "three";
import { createRandom, type Random } from "@/scene/random";

export type Branch = {
	depth: number;
	/** Index of the branch it grows from, -1 for the trunk. */
	parent: number;
	points: Vector3[];
	radii: number[];
	/** Distance from the root along the branches, in metres, for every point. */
	paths: number[];
};

export type Tree = {
	branches: Branch[];
	/** Largest path distance: divide by it to get 0 at the root and 1 at the farthest tip. */
	maxPath: number;
	height: number;
	/** Largest horizontal distance of any point from the trunk's axis. */
	spread: number;
};

// The character of the tree. Lengths and radii in metres, angles in radians.
const shape = {
	trunkLength: 1.9,
	trunkRadius: 0.24,
	/** The trunk widens toward the ground over about this height. */
	flareHeight: 0.35,
	flare: 0.55,

	limbCount: [3, 5],
	/** Main limbs leave the trunk over its top part, at this share of its length and above. */
	limbStart: 0.7,
	limbAngle: [0.6, 0.9],
	limbLength: [1.7, 2.2],
	limbRadius: 0.62,

	/** The child that carries on in about the same direction. */
	leaderAngle: [0.15, 0.4],
	leaderLength: [0.7, 0.8],
	leaderRadius: 0.86,

	/** Side branches, leaving from the outer half of their parent. */
	lateralAngle: [0.6, 1.05],
	lateralLength: [0.5, 0.68],
	lateralRadius: [0.55, 0.7],
	secondLateral: 0.6,

	/** Radius at the end of a branch, as a share of its start. */
	taper: 0.84,
	maxDepth: 9,
	minRadius: 0.004,

	/** Random bend per step, by depth. */
	wobble: [0.05, 0.1, 0.13, 0.16, 0.2, 0.24, 0.28, 0.3, 0.3, 0.3],
	/** Limbs bend toward this elevation, pointing away from the trunk. */
	limbElevation: 0.55,
	limbPull: 0.07,
	/** Twigs from this depth on bend down, more the deeper they are. */
	droopFrom: 4,
	droop: 0.035,
};

const UP = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);

/** A direction at `angle` from `dir`, turned by `azimuth` around it. */
function turn(dir: Vector3, angle: number, azimuth: number): Vector3 {
	const u = new Vector3().crossVectors(dir, Math.abs(dir.y) < 0.9 ? UP : X).normalize();
	const v = new Vector3().crossVectors(dir, u);
	const side = u.multiplyScalar(Math.cos(azimuth)).addScaledVector(v, Math.sin(azimuth));
	return dir
		.clone()
		.multiplyScalar(Math.cos(angle))
		.addScaledVector(side, Math.sin(angle))
		.normalize();
}

function bend(dir: Vector3, pos: Vector3, depth: number, random: Random) {
	const w = shape.wobble[Math.min(depth, shape.wobble.length - 1)];
	dir.x += random.range(-w, w);
	dir.y += random.range(-w, w);
	dir.z += random.range(-w, w);

	if (depth === 0) {
		dir.y += 0.05;
	} else if (depth < shape.droopFrom) {
		const out = new Vector3(pos.x, 0, pos.z);
		if (out.lengthSq() < 1e-4) out.set(dir.x, 0, dir.z);
		out.normalize();
		const e = shape.limbElevation;
		const target = out.multiplyScalar(Math.cos(e)).addScaledVector(UP, Math.sin(e));
		dir.normalize().lerp(target, shape.limbPull);
	} else {
		dir.normalize();
		dir.y -= shape.droop * (depth - shape.droopFrom + 1);
	}

	// Keep low branches off the ground.
	if (pos.y < 1.2 && dir.y < 0.15) dir.y = 0.15;
	dir.normalize();
}

export function growTree(seed: number): Tree {
	const random = createRandom(seed, "tree");
	const branches: Branch[] = [];

	const grow = (
		start: Vector3,
		direction: Vector3,
		length: number,
		radius: number,
		depth: number,
		path: number,
		parent: number,
	) => {
		const steps = depth === 0 ? 10 : Math.max(3, 7 - depth);
		const stepLength = length / steps;
		const dir = direction.clone();
		const pos = start.clone();
		const points = [pos.clone()];
		const radii = [radius];
		const paths = [path];
		for (let i = 1; i <= steps; i++) {
			bend(dir, pos, depth, random);
			pos.addScaledVector(dir, stepLength);
			points.push(pos.clone());
			radii.push(radius * (1 - ((1 - shape.taper) * i) / steps));
			paths.push(path + stepLength * i);
		}
		if (depth === 0) {
			for (let i = 0; i <= steps; i++) {
				radii[i] *= 1 + shape.flare * Math.exp(-points[i].y / shape.flareHeight);
			}
		}
		const index = branches.length;
		branches.push({ depth, parent, points, radii, paths });

		if (depth >= shape.maxDepth) return;

		/** Direction of the branch at point i. */
		const tangent = (i: number) =>
			points[Math.min(i + 1, steps)].clone().sub(points[Math.max(i - 1, 0)]).normalize();

		if (depth === 0) {
			const count = random.int(shape.limbCount[0], shape.limbCount[1]);
			const phase = random.range(0, Math.PI * 2);
			const first = Math.ceil(steps * shape.limbStart);
			for (let k = 0; k < count; k++) {
				const i = first + Math.floor(((steps - first + 1) * k) / count);
				const azimuth = phase + ((Math.PI * 2) / count) * (k + random.range(-0.25, 0.25));
				const limbDir = turn(UP, random.range(shape.limbAngle[0], shape.limbAngle[1]), azimuth);
				grow(
					points[i],
					limbDir,
					random.range(shape.limbLength[0], shape.limbLength[1]),
					radii[i] * shape.limbRadius,
					1,
					paths[i],
					index,
				);
			}
			return;
		}

		const end = radii[steps];
		const phase = random.range(0, Math.PI * 2);
		const leaderRadius = end * shape.leaderRadius;
		if (leaderRadius >= shape.minRadius) {
			grow(
				points[steps],
				turn(dir, random.range(shape.leaderAngle[0], shape.leaderAngle[1]), phase),
				length * random.range(shape.leaderLength[0], shape.leaderLength[1]),
				leaderRadius,
				depth + 1,
				paths[steps],
				index,
			);
		}

		const laterals = random.chance(shape.secondLateral) ? 2 : 1;
		for (let k = 0; k < laterals; k++) {
			const i = random.int(Math.ceil(steps / 2), steps);
			const r = radii[i] * random.range(shape.lateralRadius[0], shape.lateralRadius[1]);
			if (r < shape.minRadius) continue;
			// Opposite the leader, the second one a little further round.
			const azimuth = phase + Math.PI * (1 + k * 0.6) + random.range(-0.4, 0.4);
			grow(
				points[i],
				turn(tangent(i), random.range(shape.lateralAngle[0], shape.lateralAngle[1]), azimuth),
				length * random.range(shape.lateralLength[0], shape.lateralLength[1]),
				r,
				depth + 1,
				paths[i],
				index,
			);
		}
	};

	const trunkDir = new Vector3(random.range(-0.08, 0.08), 1, random.range(-0.08, 0.08)).normalize();
	grow(new Vector3(0, -0.1, 0), trunkDir, shape.trunkLength, shape.trunkRadius, 0, 0, -1);

	let maxPath = 0;
	let height = 0;
	let spread = 0;
	for (const b of branches) {
		maxPath = Math.max(maxPath, b.paths[b.paths.length - 1]);
		for (const p of b.points) {
			height = Math.max(height, p.y);
			spread = Math.max(spread, Math.hypot(p.x, p.z));
		}
	}
	return { branches, maxPath, height, spread };
}
