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

/**
 * The summer evening, in film mode only (free mode has no cut to hide its end behind: NOTES.md). It falls slowly as a
 * golden hour, the sun lowering and warming through the whole "into the light" shot and no further, so the cut to
 * the fireflies lands on an evening that is already there and the fireflies shot has one light throughout. It ends
 * at once, at the cut from "fireflies" to "turning" (film.ts uses these numbers for those shots): the jump from
 * evening back to day is hidden in the cut, never shown inside a shot.
 */
export const summerEvening = {
	falls: [0.31, 0.375],
	ends: 0.455,
} as const;

/** How far the light is from the summer day to the summer evening: 0 to 1. Always 0 in free mode. */
export function dusk(year: number): number {
	return year < summerEvening.ends ? smoothstep(summerEvening.falls[0], summerEvening.falls[1], year) : 0;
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
	/**
	 * Fireflies, each at its own time: out once it is dark (dusk is 1 from 0.375), more of them as the
	 * evening goes on; home again before the cut that ends the evening, thinning out first.
	 */
	firefly: {
		out: [0.385, 0.42],
		home: [0.425, 0.45],
		/** Fading in or out over this, about 0.2 s. */
		fadeLength: 0.003,
	},
	/** Leaves that let go before this are no longer part of the crown whose shade autumn uses. */
	autumnCrownAfter: 0.6,
} as const;

/** The direction the wind blows things while they fall, on the ground plane (x, z), unit length. */
export const DRIFT_DIRECTION: [number, number] = [0.8, 0.6];
