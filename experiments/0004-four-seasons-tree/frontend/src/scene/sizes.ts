// Sizes of the quads, shared by the main thread (geometry) and the timetable worker (light grid).

/** Quads are drawn larger than life: with real sizes, 50,000 of them left the crown full of holes. */
export const QUAD_SCALE = 1.7;

/** Width and height of each quad, metres. */
export const quads = {
	leaf: [0.065 * QUAD_SCALE, 0.12 * QUAD_SCALE],
	blossom: [0.085 * QUAD_SCALE, 0.085 * QUAD_SCALE],
	petal: [0.022 * QUAD_SCALE, 0.03 * QUAD_SCALE],
} as const;

/** Projection factor of randomly turned quads (0.5), times a gain chosen by eye. */
const EXTINCTION = 0.5 * 0.3;

/** Area of a quad that blocks light, square metres (the share of the quad the picture covers), for the light grid. */
export const blockingArea = {
	leaf: quads.leaf[0] * quads.leaf[1] * 0.7 * EXTINCTION,
	blossom: quads.blossom[0] * quads.blossom[1] * 0.6 * EXTINCTION,
};

export const PETALS = 30000;
export const SNOWFLAKES = 9000;
