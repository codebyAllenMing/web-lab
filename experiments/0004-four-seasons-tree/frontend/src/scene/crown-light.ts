// Light inside and under the crown: the crown's items are counted into a grid; from any point, the area they block
// on the way out is summed toward the sun and toward a few directions of the sky. Transmission = exp(-optical depth).
// The same grid shades the crown itself and whatever lies under it (fallen leaves, petals).

import { Vector3 } from "three";

const CELL = 0.35;

export type DensityGrid = {
	min: [number, number, number];
	dims: [number, number, number];
	/** Optical depth per metre, per cell. */
	density: Float32Array;
	center: Vector3;
	halfDiagonal: number;
};

/**
 * @param area blocking area per item, square metres, already multiplied by the projection factor and any gain.
 */
export function buildDensityGrid(positions: Float32Array, count: number, area: number): DensityGrid | null {
	if (count === 0) return null;
	const min: [number, number, number] = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (let i = 0; i < count; i++) {
		for (let a = 0; a < 3; a++) {
			min[a] = Math.min(min[a], positions[i * 3 + a]);
			max[a] = Math.max(max[a], positions[i * 3 + a]);
		}
	}
	const dims = [0, 1, 2].map((a) => Math.ceil((max[a] - min[a]) / CELL) + 1) as [number, number, number];
	const density = new Float32Array(dims[0] * dims[1] * dims[2]);
	const perItem = area / (CELL * CELL * CELL);
	const grid: DensityGrid = {
		min,
		dims,
		density,
		center: new Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2),
		halfDiagonal: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 + CELL,
	};
	for (let i = 0; i < count; i++) {
		density[cellOf(grid, positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])] += perItem;
	}
	return grid;
}

function cellOf(grid: DensityGrid, x: number, y: number, z: number): number {
	const [nx, ny, nz] = grid.dims;
	const i = Math.floor((x - grid.min[0]) / CELL);
	const j = Math.floor((y - grid.min[1]) / CELL);
	const k = Math.floor((z - grid.min[2]) / CELL);
	if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return -1;
	return (k * ny + j) * nx + i;
}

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

/** 2 per point: share of sunlight, share of skylight. Without a grid, everything is fully lit. */
export function computeLight(
	grid: DensityGrid | null,
	positions: Float32Array,
	count: number,
	sunDirection: Vector3,
): Float32Array {
	const light = new Float32Array(count * 2).fill(1);
	if (!grid) return light;
	const step = CELL * 0.5;
	const p = new Vector3();

	const march = (x: number, y: number, z: number, d: Vector3, end: number) => {
		let depth = 0;
		// Start one cell out: an item's own cluster is left to the floor in the shader.
		for (let t = CELL; t < end; t += step) {
			const c = cellOf(grid, x + d.x * t, y + d.y * t, z + d.z * t);
			if (c >= 0) depth += grid.density[c] * step;
		}
		return Math.exp(-depth);
	};

	const sun = sunDirection.clone().normalize();
	for (let i = 0; i < count; i++) {
		const x = positions[i * 3];
		const y = positions[i * 3 + 1];
		const z = positions[i * 3 + 2];
		// Far enough to leave the grid in any direction.
		const end = p.set(x, y, z).distanceTo(grid.center) + grid.halfDiagonal;
		light[i * 2] = march(x, y, z, sun, end);
		let sky = 0;
		for (const d of skyDirections) sky += march(x, y, z, d, end);
		light[i * 2 + 1] = sky / skyDirections.length;
	}
	return light;
}
