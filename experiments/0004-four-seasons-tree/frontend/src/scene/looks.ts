// The light and colours of one moment. One row per still for now; step 4 blends between rows on the year clock.

import { Color, Vector3 } from "three";

export type Look = {
	zenith: Color;
	horizon: Color;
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
	leaves: boolean;
};

/** Direction toward the sun from its elevation and azimuth in degrees; azimuth 0 = behind the camera (+z). */
function sunAt(elevation: number, azimuth: number): Vector3 {
	const e = (elevation * Math.PI) / 180;
	const a = (azimuth * Math.PI) / 180;
	return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}

export const looks = {
	bare: {
		zenith: new Color("#5d8fc9"),
		horizon: new Color("#d9e4ea"),
		ground: new Color("#7d7a52"),
		skyLight: new Color("#c6d4e4"),
		sunColor: new Color("#fff2e0"),
		sunIntensity: 2.4,
		sunDirection: sunAt(55, -50),
		hemiIntensity: 1.1,
		fogNear: 25,
		fogFar: 140,
		leaves: false,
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
		leaves: true,
	},
} satisfies Record<string, Look>;

export type LookName = keyof typeof looks;

export function isLookName(name: string | null): name is LookName {
	return name !== null && name in looks;
}
