// Score -> event timetable. Nothing here knows about geometry or rendering.
//
// The "runner" is a position along the light string, 0..BULBS. On every note of a section it
// advances by (note span / section beats) * BULBS. How it covers that distance is a blend set by
// `pulse`: 0 = glides at a steady pace over the whole note (bulbs come on evenly), 1 = dashes
// (eased, arriving within RUNNER_FRACTION of the note's duration) and then waits for the next
// note (bulbs come on in bursts, one burst per note). Sampling it on a fine time grid and
// inverting gives the moment it passes each bulb:
//   verse runner -> bulbOn[i]      coda runner -> bulbOff[i]
// Named cues on notes (`@star`, `@fire`, `@pop`, `@dim`) give the other event times.

import { type CueName, type Score, type ScoreNote, type SectionName, type SectionSpan } from "@/score/score";

export const BULBS = 88;
/** At pulse = 1 the runner finishes a note's hop within this fraction of the note's duration. */
const RUNNER_FRACTION = 0.6;
/** 0 = steady glide, 1 = one dash per note. Lighting up (verse) and going out (coda) separately. */
const LIGHTER_PULSE = 0;
const DIMMER_PULSE = 1;
/** Grid step for inverting the runner, seconds. */
const GRID = 1 / 480;

export interface Cues {
	/** The star on the tree lights up. */
	star: number;
	/** The fire starts to catch. */
	fire: number;
	/** A log pops. */
	pop: number;
	/** The fire starts to die. */
	dim: number;
}

export interface Timetable {
	loop: number;
	notes: ScoreNote[];
	sections: Record<SectionName, SectionSpan>;
	/** Seconds at which bulb i turns on / off. */
	bulbOn: Float32Array;
	bulbOff: Float32Array;
	cues: Cues;
	/** Runner position (0..BULBS) for the verse and the coda. Clamped outside their time range. */
	lighter(t: number): number;
	dimmer(t: number): number;
}

function ease(x: number): number {
	return x * x * (3 - 2 * x);
}

/** Position 0..count along the string at time t, driven by the notes of one section. */
export function makeRunner(
	notes: ScoreNote[],
	section: SectionSpan,
	count: number,
	pulse: number,
): (t: number) => number {
	const perBeat = count / section.beats;
	return (t) => {
		if (notes.length === 0 || t <= notes[0].time) return 0;
		let k = 0;
		while (k + 1 < notes.length && notes[k + 1].time <= t) k++;
		const n = notes[k];
		const age = t - n.time;
		const glide = Math.min(1, age / n.duration);
		const dash = ease(Math.min(1, age / (RUNNER_FRACTION * n.duration)));
		return perBeat * (n.beat - section.beat0 + n.span * (glide + (dash - glide) * pulse));
	};
}

/** Time at which the runner first reaches the centre of each cell: position i + 0.5. */
export function invertRunner(runner: (t: number) => number, t0: number, t1: number, count: number): Float32Array {
	const out = new Float32Array(count).fill(t1);
	let i = 0;
	let prevT = t0;
	let prevP = runner(t0);
	for (let t = t0 + GRID; i < count && t <= t1 + GRID; t += GRID) {
		const p = runner(t);
		while (i < count && p >= i + 0.5) {
			// Linear interpolation inside the grid step.
			out[i] = p > prevP ? prevT + ((i + 0.5 - prevP) / (p - prevP)) * (t - prevT) : t;
			i++;
		}
		prevT = t;
		prevP = p;
	}
	return out;
}

export function buildTimetable(score: Score): Timetable {
	const { sections, notes } = score;
	const of = (name: SectionName) => notes.filter((n) => n.section === name);
	const lighter = makeRunner(of("verse"), sections.verse, BULBS, LIGHTER_PULSE);
	const dimmer = makeRunner(of("coda"), sections.coda, BULBS, DIMMER_PULSE);
	const cue = (name: CueName, fallback: number) => notes.find((n) => n.cue === name)?.time ?? fallback;
	const chorus = sections.chorus;
	return {
		loop: score.loopSeconds,
		notes,
		sections,
		bulbOn: invertRunner(lighter, sections.verse.t0, sections.verse.t1, BULBS),
		bulbOff: invertRunner(dimmer, sections.coda.t0, sections.coda.t1, BULBS),
		cues: {
			star: cue("star", chorus.t0),
			fire: cue("fire", chorus.t0 + (chorus.t1 - chorus.t0) * 0.2),
			pop: cue("pop", chorus.t0 + (chorus.t1 - chorus.t0) * 0.5),
			dim: cue("dim", sections.coda.t0),
		},
		lighter,
		dimmer,
	};
}
