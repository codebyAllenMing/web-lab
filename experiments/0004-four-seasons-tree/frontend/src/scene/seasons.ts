// The light and colours of the four seasons, one row each, and the environment at any moment of the year: the two
// rows around it blended (colours gamma-encoded), with snow on the ground on top.

import { Color, SRGBColorSpace, Vector3 } from "three";
import { dusk, type Season, seasonYear, smoothstep, snowOnGround } from "@/scene/calendar";

export type Environment = {
	zenith: Color;
	horizon: Color;
	/** The grass, before snow. */
	ground: Color;
	/** Colour of the light from the whole sky: much paler than the zenith, which is only its darkest part. */
	skyLight: Color;
	sunColor: Color;
	sunIntensity: number;
	/** Toward the sun. */
	sunDirection: Vector3;
	hemiIntensity: number;
	fogNear: number;
	fogFar: number;
	/** Strength of the wind that moves the leaves on the twigs. */
	wind: number;
};

/** Direction toward the sun from its elevation and azimuth in degrees; azimuth 0 = behind the camera (+z). */
function sunAt(elevation: number, azimuth: number): Vector3 {
	const e = (elevation * Math.PI) / 180;
	const a = (azimuth * Math.PI) / 180;
	return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}

export const seasons: Record<Season, Environment> = {
	spring: {
		zenith: new Color("#6d9ed6"),
		horizon: new Color("#e2e8ee"),
		ground: new Color("#76923f"),
		skyLight: new Color("#d2dcec"),
		sunColor: new Color("#fff1e8"),
		sunIntensity: 2.3,
		sunDirection: sunAt(42, -55),
		hemiIntensity: 1.7,
		fogNear: 22,
		fogFar: 130,
		wind: 0.6,
	},
	summer: {
		zenith: new Color("#3f7bc8"),
		horizon: new Color("#cfdfe8"),
		ground: new Color("#5f7d35"),
		skyLight: new Color("#bcd2ee"),
		sunColor: new Color("#fff4dc"),
		sunIntensity: 2.7,
		sunDirection: sunAt(52, -55),
		hemiIntensity: 1.5,
		fogNear: 30,
		fogFar: 160,
		wind: 0.4,
	},
	autumn: {
		zenith: new Color("#5a86c0"),
		horizon: new Color("#e6ddcd"),
		ground: new Color("#867c45"),
		skyLight: new Color("#d6d0c4"),
		sunColor: new Color("#ffcf96"),
		sunIntensity: 2.6,
		sunDirection: sunAt(24, -60),
		hemiIntensity: 1.4,
		fogNear: 20,
		fogFar: 120,
		wind: 1,
	},
	winter: {
		zenith: new Color("#8ea6c0"),
		horizon: new Color("#dfe4e9"),
		// Dormant grass; the snow is laid over it by snowOnGround.
		ground: new Color("#868056"),
		skyLight: new Color("#d6dde8"),
		sunColor: new Color("#ffe8d4"),
		sunIntensity: 1.4,
		sunDirection: sunAt(16, -40),
		hemiIntensity: 1.9,
		fogNear: 14,
		fogFar: 90,
		wind: 0.7,
	},
};

export const SNOW_GROUND = new Color("#e6ebf0");

/**
 * A summer evening, laid over the season's light by `dusk` (calendar.ts). The sun low in the west-north-west: 10°, not
 * lower, or the crown's shadow (some 40 m long) runs past the far plane of the shadow camera.
 */
const evening: Environment = {
	zenith: new Color("#2c3d6e"),
	horizon: new Color("#e8a070"),
	ground: new Color("#4f6a2e"),
	skyLight: new Color("#8e8cb0"),
	sunColor: new Color("#ff9a52"),
	sunIntensity: 1.3,
	sunDirection: sunAt(10, -78),
	hemiIntensity: 0.55,
	fogNear: 26,
	fogFar: 150,
	wind: 0.15,
};

const order: Season[] = ["spring", "summer", "autumn", "winter"];

/** Linear RGB a→b at t, blended gamma-encoded: in linear light the last steps toward a dark colour flicker. */
export function mixColor(out: Color, a: Color, b: Color, t: number): Color {
	const ca = a.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
	const cb = b.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
	return out.setRGB(ca.r + (cb.r - ca.r) * t, ca.g + (cb.g - ca.g) * t, ca.b + (cb.b - ca.b) * t, SRGBColorSpace);
}

export function createEnvironment(): Environment {
	return {
		zenith: new Color(),
		horizon: new Color(),
		ground: new Color(),
		skyLight: new Color(),
		sunColor: new Color(),
		sunIntensity: 0,
		sunDirection: new Vector3(),
		hemiIntensity: 0,
		fogNear: 0,
		fogFar: 0,
		wind: 0,
	};
}

/**
 * Writes the environment at `year` into `out` (no allocation per frame for the vectors and colours it holds). With
 * `withEvening` (film mode), the summer evening is laid over it.
 */
export function environmentAt(year: number, out: Environment, withEvening: boolean): Environment {
	// Find the two season rows around `year`, cyclically.
	let i = order.length - 1;
	for (let k = 0; k < order.length; k++) if (year >= seasonYear[order[k]]) i = k;
	const from = order[i];
	const to = order[(i + 1) % order.length];
	let start = seasonYear[from];
	let end = seasonYear[to];
	let y = year;
	if (end <= start) end += 1;
	// Before spring, the year is still in the winter that started at the end of the previous one.
	if (y < start) y += 1;
	const t = smoothstep(0, 1, (y - start) / (end - start));
	const a = seasons[from];
	const b = seasons[to];

	mixColor(out.zenith, a.zenith, b.zenith, t);
	mixColor(out.horizon, a.horizon, b.horizon, t);
	mixColor(out.ground, a.ground, b.ground, t);
	mixColor(out.ground, out.ground, SNOW_GROUND, snowOnGround(year));
	mixColor(out.skyLight, a.skyLight, b.skyLight, t);
	mixColor(out.sunColor, a.sunColor, b.sunColor, t);
	out.sunIntensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t;
	out.sunDirection.copy(a.sunDirection).lerp(b.sunDirection, t).normalize();
	out.hemiIntensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t;
	out.fogNear = a.fogNear + (b.fogNear - a.fogNear) * t;
	out.fogFar = a.fogFar + (b.fogFar - a.fogFar) * t;
	out.wind = a.wind + (b.wind - a.wind) * t;

	const d = withEvening ? dusk(year) : 0;
	if (d > 0) {
		mixColor(out.zenith, out.zenith, evening.zenith, d);
		mixColor(out.horizon, out.horizon, evening.horizon, d);
		mixColor(out.ground, out.ground, evening.ground, d);
		mixColor(out.skyLight, out.skyLight, evening.skyLight, d);
		mixColor(out.sunColor, out.sunColor, evening.sunColor, d);
		out.sunIntensity += (evening.sunIntensity - out.sunIntensity) * d;
		out.sunDirection.lerp(evening.sunDirection, d).normalize();
		out.hemiIntensity += (evening.hemiIntensity - out.hemiIntensity) * d;
		out.fogNear += (evening.fogNear - out.fogNear) * d;
		out.fogFar += (evening.fogFar - out.fogFar) * d;
		out.wind += (evening.wind - out.wind) * d;
	}
	return out;
}
