// Timetable + time -> the state of the show at that instant. A pure function of t: no state
// survives a frame, so any frame can be drawn on its own and t = 0 equals t = loop.

import { TAU, clamp01, smoothstep } from "@/renderer/math";
import { BULBS, type Timetable } from "@/score/timetable";
import { perLoop } from "@/score/score";

export type PhaseName = "runner" | "star" | "fire" | "fade";

export interface ShowState {
	/** Time inside the loop, seconds. */
	t: number;
	/** t / loop, 0..1. Periodic motion uses sin(TAU * phase * integer). */
	phase: number;
	/** Brightness per bulb (0 = off, about 1 = on, above 1 during the turn-on flash). */
	bulb: Float32Array;
	bulbsLit: number;
	/** Runner position 0..BULBS and its brightness (it only shows while it lights the string). */
	runner: number;
	runnerGlow: number;
	star: number;
	/** Seconds since the star lit (negative before). */
	starAge: number;
	/** Fire envelope 0..1 without flicker, and the flickering light intensity. */
	fireEnv: number;
	fire: number;
	ember: number;
	/** Seconds since the log popped (negative before). */
	popAge: number;
	note: string;
	phaseName: PhaseName;
}

export function createShowState(): ShowState {
	return {
		t: 0,
		phase: 0,
		bulb: new Float32Array(BULBS),
		bulbsLit: 0,
		runner: 0,
		runnerGlow: 0,
		star: 0,
		starAge: -1,
		fireEnv: 0,
		fire: 0,
		ember: 0,
		popAge: -1,
		note: "",
		phaseName: "runner",
	};
}

const BULB_RISE = 0.05;
const BULB_FADE = 0.35;
const STAR_FADE = 0.5;
/** Turn-on of the star: rise time, how far it overshoots (x its steady level), and how fast that decays. */
const STAR_RISE = 0.06;
const STAR_FLASH = 2.6;
const STAR_FLASH_DECAY = 0.14;
/** How long after the pop cue something still moves: longest spark life (particles/sparks.ts), ear flick (objects/cat.ts). */
export const POP_TAIL = 1.4;
/** How long after the star cue its firework is still in the air (particles/starburst.ts: longest life plus trail). */
export const STAR_TAIL = 2;
/**
 * The fire burns through the whole loop: low until the fire cue, full after it, low again after
 * the dim cue. t = 0 and t = loop both sit at the low level, so the seam shows the same fire.
 */
const FIRE_LOW = 0.45;
/** Embers under the low fire. */
const EMBER_FLOOR = 0.55;

export function sampleShow(tt: Timetable, time: number, s: ShowState): void {
	const L = tt.loop;
	const t = ((time % L) + L) % L;
	const phase = t / L;
	s.t = t;
	s.phase = phase;

	let lit = 0;
	for (let i = 0; i < BULBS; i++) {
		const on = tt.bulbOn[i];
		const off = tt.bulbOff[i];
		let b = 0;
		if (t >= on && t < off + BULB_FADE) {
			const age = t - on;
			const flash = 1 + 1.6 * Math.exp(-age / 0.16);
			const twinkle = 0.93 + 0.07 * Math.sin(TAU * (phase * perLoop(11 + (i % 7)) + i * 0.618));
			b = clamp01(age / BULB_RISE) * flash * twinkle * (1 - smoothstep(off, off + BULB_FADE, t));
			if (t < off) lit++;
		}
		s.bulb[i] = b;
	}
	s.bulbsLit = lit;

	const verse = tt.sections.verse;
	s.runner = tt.lighter(t);
	// Fades in from 0 so the spark does not pop into view at the loop seam.
	s.runnerGlow = t < verse.t1 ? smoothstep(0, 0.12, t) * (1 - smoothstep(tt.bulbOn[BULBS - 1], tt.bulbOn[BULBS - 1] + 0.25, t)) : 0;

	const { star, fire, pop, dim } = tt.cues;
	const lastOff = tt.bulbOff[BULBS - 1];
	// Snaps on and overshoots, then settles: the light channel, the star's own emission and its
	// halo all scale with this value, so the whole tree top flashes when the star lights.
	const starAge = t - star;
	s.starAge = starAge;
	const starFlash = starAge >= 0 ? 1 + STAR_FLASH * Math.exp(-starAge / STAR_FLASH_DECAY) : 0;
	s.star =
		clamp01(starAge / STAR_RISE) *
		starFlash *
		(1 - smoothstep(lastOff, lastOff + STAR_FADE, t)) *
		(1 + 0.12 * Math.sin(TAU * phase * perLoop(23)));

	s.popAge = t - pop;
	const env = FIRE_LOW + (1 - FIRE_LOW) * smoothstep(fire, fire + 2.5, t) * (1 - smoothstep(dim, dim + (L - dim) * 0.7, t));
	const flicker = 0.86 + 0.09 * Math.sin(TAU * phase * perLoop(97)) + 0.05 * Math.sin(TAU * (phase * perLoop(211) + 0.3));
	const burst = s.popAge >= 0 ? 0.6 * Math.exp(-s.popAge / 0.22) : 0;
	s.fireEnv = env;
	s.fire = env * (flicker + burst);
	s.ember = EMBER_FLOOR + (1 - EMBER_FLOOR) * smoothstep(fire + 0.3, fire + 3, t) * (1 - smoothstep(dim + 1, L - 0.4, t));

	let note = "";
	for (const n of tt.notes) {
		if (n.time > t) break;
		note = n.names.join("+");
	}
	s.note = note;
	s.phaseName = t < star ? "runner" : t < fire ? "star" : t < dim ? "fire" : "fade";
}

/** Latest time at which anything driven by the timetable is still fading. Must stay below the loop length. */
export function lastActivity(tt: Timetable): number {
	return Math.max(
		tt.bulbOff[BULBS - 1] + Math.max(BULB_FADE, STAR_FADE),
		tt.cues.pop + POP_TAIL,
		tt.cues.star + STAR_TAIL,
	);
}
