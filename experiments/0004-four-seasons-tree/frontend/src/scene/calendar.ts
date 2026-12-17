// The year: one number from 0 to 1 decides the state of everything. 0 is the start of spring; late winter runs
// into it, so the loop has no seam. Nothing here keeps state from frame to frame.

export const YEAR_SECONDS = 60;

/**
 * Where each season starts, by what the tree shows: blossoms, full green, autumn colour, snow. Not quarters: with
 * quarters and the events placed by feel, the green crown took 18 s of the year and full snow 6 s. These give each
 * season about 15 s of looking like itself.
 */
export const seasonStart = { spring: 0, summer: 0.25, autumn: 0.47, winter: 0.73 } as const;
export type Season = keyof typeof seasonStart;

/** The middle of each season, where its row of the environment table applies unblended. */
export const seasonYear: Record<Season, number> = {
	spring: (seasonStart.spring + seasonStart.summer) / 2,
	summer: (seasonStart.summer + seasonStart.autumn) / 2,
	autumn: (seasonStart.autumn + seasonStart.winter) / 2,
	winter: (seasonStart.winter + 1) / 2,
};

export function seasonOf(year: number): Season {
	if (year >= seasonStart.winter) return "winter";
	if (year >= seasonStart.autumn) return "autumn";
	if (year >= seasonStart.summer) return "summer";
	return "spring";
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
	const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
	return t * t * (3 - 2 * t);
}

/** Snow lying on the wood: settles early in winter, melts before the year ends. */
export function snowOnWood(year: number): number {
	return smoothstep(0.74, 0.79, year) * (1 - smoothstep(0.96, 0.995, year));
}

/** Snow on the ground: a little later than on the wood, gone by the end of the year. */
export function snowOnGround(year: number): number {
	return smoothstep(0.745, 0.8, year) * (1 - smoothstep(0.955, 0.995, year));
}

/** Share of the snowflakes that are falling. */
export function snowfall(year: number): number {
	return smoothstep(0.72, 0.75, year) * (1 - smoothstep(0.92, 0.95, year));
}

/** How far the light of the leaves has moved from the full summer crown to the thinned autumn crown. */
export function leafLightBlend(year: number): number {
	return smoothstep(0.42, 0.62, year);
}

// Timetables, in years. Each item draws its own times within these windows (timetable.ts).
export const timing = {
	blossom: {
		open: [0.01, 0.05],
		openLength: 0.02,
		/** The bunch shrinks while its petals let go. */
		drop: [0.14, 0.21],
		dropLength: 0.02,
	},
	petal: {
		/**
		 * Metres per second: faster than real. A year of 60 s is a time-lapse; at a real 1 m/s a third of a short
		 * season was spent falling, and the air was a curtain of petals.
		 */
		speed: [1.6, 2.4],
		swing: [0.2, 0.5],
		swingHz: [0.5, 1.0],
		drift: 1.6,
		/** On the ground from landing until at least this, then fading. */
		gone: [0.26, 0.32],
		goneLength: 0.02,
	},
	leaf: {
		open: [0.18, 0.23],
		openLength: 0.04,
		/** Green to autumn colour: per cluster, then a little per leaf. */
		turn: [0.47, 0.53],
		turnLength: 0.04,
		/** Falls this long after it turned, at most. */
		fallAfterTurn: [0.03, 0.17],
		fallLatest: 0.7,
		/** Time-lapse speed, as for the petals: at a real 1 to 1.6 m/s the crown became a wall of falling leaves. */
		speed: [3, 4.5],
		swing: [0.2, 0.5],
		swingHz: [0.6, 1.2],
		drift: 1.2,
		/** Under the snow (snowOnGround rises from 0.745 to 0.8). */
		gone: [0.745, 0.775],
		goneLength: 0.02,
	},
	/** Leaves that let go before this are no longer part of the crown whose shade autumn uses. */
	autumnCrownAfter: 0.6,
} as const;

/** The direction the wind blows things while they fall, on the ground plane (x, z), unit length. */
export const DRIFT_DIRECTION: [number, number] = [0.8, 0.6];
