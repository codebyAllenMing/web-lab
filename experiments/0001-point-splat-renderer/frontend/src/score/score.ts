// The score is text. Everything else (audio events, the visual timetable) is derived from it.
//
// Grammar, whitespace separated:
//   verse: | chorus: | coda:     starts a section
//   D5:1                         note name : length in beats (quarter notes)
//   D6+F#6:2                     several notes struck together
//   -:1                          rest (not allowed as the first token of a section)
//   G6:1@fire                    a note that also carries a cue: one of CUE_NAMES (see timetable.ts)
//   |                            bar line, ignored (readability only)
//
// The tune is "We Wish You a Merry Christmas" (traditional English carol, public domain), in C major,
// 3/4, each phrase starting on an upbeat. 75 beats:
//   verse   "We wish you a merry Christmas ... and a happy New Year"      the bulbs come on
//   chorus  "Good tidings we bring ... and a happy New Year"              star, fire, the log pops
//   coda    the verse again, its last note held                           the bulbs go out, the fire dies
// Only the melody, plus the octave below on the last note.

export const LOOP_SECONDS = 40;

/**
 * Whole cycles per loop for a motion that was tuned as `per30s` cycles in 30 seconds. Periodic
 * motion must fit the loop a whole number of times (so the seam is invisible); going through
 * this keeps flames, snow, twinkles ... at the same real speed when LOOP_SECONDS changes.
 */
export function perLoop(per30s: number): number {
	return Math.max(1, Math.round((per30s * LOOP_SECONDS) / 30));
}

export const SCORE_TEXT = `
verse:
	G4:1 | C5:1 C5:0.5 D5:0.5 C5:0.5 B4:0.5 | A4:1 A4:1 A4:1 | D5:1 D5:0.5 E5:0.5 D5:0.5 C5:0.5 | B4:1 G4:1 G4:1 |
	E5:1 E5:0.5 F5:0.5 E5:0.5 D5:0.5 | C5:1 A4:1 G4:0.5 G4:0.5 | A4:1 D5:1 B4:1 | C5:2
chorus:
	G4:1 | C5:1@star C5:1 C5:1 | B4:2 B4:1 | C5:1@fire B4:1 A4:1 | G4:2 D5:1 |
	E5:1 D5:1 C5:1 | G5:1@pop G4:1 G4:0.5 G4:0.5 | A4:1 D5:1 B4:1 | C5:2
coda:
	G4:1@dim | C5:1 C5:0.5 D5:0.5 C5:0.5 B4:0.5 | A4:1 A4:1 A4:1 | D5:1 D5:0.5 E5:0.5 D5:0.5 C5:0.5 | B4:1 G4:1 G4:1 |
	E5:1 E5:0.5 F5:0.5 E5:0.5 D5:0.5 | C5:1 A4:1 G4:0.5 G4:0.5 | A4:1 D5:1 B4:1 | C4+C5:2 -:3
`;

/** The tempo slows down over the last RIT_BEATS beats: time = s * (b + RIT_AMOUNT * (b - b0)^2). */
const RIT_BEATS = 9;
const RIT_AMOUNT = 0.045;

/** The cues the timetable understands. An unknown name in the score is an error, not ignored. */
export const CUE_NAMES = ["star", "fire", "pop", "dim"] as const;
export type CueName = (typeof CUE_NAMES)[number];

export type SectionName = "verse" | "chorus" | "coda";
export const SECTION_NAMES: readonly SectionName[] = ["verse", "chorus", "coda"];

export interface ScoreNote {
	section: SectionName;
	/** Note names struck together, e.g. ["D6", "F#6"]. */
	names: string[];
	frequencies: number[];
	/** Onset in beats from the start of the loop. */
	beat: number;
	/** Beats until the next onset in the same section (the written length plus any rests after it). */
	span: number;
	/** Onset in seconds from the start of the loop. */
	time: number;
	/** `span` in seconds (the ritardando makes late notes longer). */
	duration: number;
	cue: string | undefined;
}

export interface SectionSpan {
	beat0: number;
	beats: number;
	t0: number;
	t1: number;
}

export interface Score {
	notes: ScoreNote[];
	sections: Record<SectionName, SectionSpan>;
	totalBeats: number;
	loopSeconds: number;
	beatToSeconds(beat: number): number;
}

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Equal temperament, A4 = 440 Hz. */
export function noteToFrequency(note: string): number {
	const m = /^([A-G])(#|b)?(-?\d)$/.exec(note);
	if (!m) throw new Error(`Bad note name: ${note}`);
	const accidental = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
	const midi = 12 * (Number(m[3]) + 1) + SEMITONES[m[1]] + accidental;
	return 440 * 2 ** ((midi - 69) / 12);
}

const TOKEN = /^([^:@]+):(\d+(?:\.\d+)?)(?:@(\w+))?$/;

export function parseScore(text: string, loopSeconds: number): Score {
	const raw: { section: SectionName; names: string[]; beat: number; span: number; cue: string | undefined }[] = [];
	const bounds: { name: SectionName; beat0: number }[] = [];
	let beat = 0;
	for (const token of text.split(/\s+/)) {
		if (token === "" || token === "|") continue;
		const header = /^(\w+):$/.exec(token);
		if (header) {
			if (!SECTION_NAMES.includes(header[1] as SectionName)) throw new Error(`Unknown section: ${token}`);
			bounds.push({ name: header[1] as SectionName, beat0: beat });
			continue;
		}
		const m = TOKEN.exec(token);
		const current = bounds[bounds.length - 1];
		if (!m || !current) throw new Error(`Bad score token: ${token}`);
		const length = Number(m[2]);
		const last = raw[raw.length - 1];
		if (m[3] !== undefined && !CUE_NAMES.includes(m[3] as CueName)) {
			throw new Error(`Unknown cue "@${m[3]}" in ${token}; known: ${CUE_NAMES.join(", ")}`);
		}
		if (m[1] === "-") {
			// A rest only stretches the previous note's span (the runner keeps its target), so a
			// section cannot start with one: there would be no note to stretch.
			if (!last || last.section !== current.name) throw new Error(`Section ${current.name} starts with a rest`);
			if (m[3] !== undefined) throw new Error(`A rest cannot carry a cue: ${token}`);
			last.span += length;
		} else {
			raw.push({ section: current.name, names: m[1].split("+"), beat, span: length, cue: m[3] });
		}
		beat += length;
	}
	const totalBeats = beat;
	const b0 = totalBeats - RIT_BEATS;
	const warped = (b: number) => b + RIT_AMOUNT * Math.max(0, b - b0) ** 2;
	// Seconds per (unwarped) beat, fitted so the last beat ends exactly at the loop length.
	const s = loopSeconds / warped(totalBeats);
	const beatToSeconds = (b: number) => s * warped(b);

	const sections = {} as Record<SectionName, SectionSpan>;
	bounds.forEach((b, i) => {
		const end = i + 1 < bounds.length ? bounds[i + 1].beat0 : totalBeats;
		sections[b.name] = { beat0: b.beat0, beats: end - b.beat0, t0: beatToSeconds(b.beat0), t1: beatToSeconds(end) };
	});
	for (const name of SECTION_NAMES) if (!sections[name]) throw new Error(`Score has no ${name} section`);

	const notes: ScoreNote[] = raw.map((n) => ({
		section: n.section,
		names: n.names,
		frequencies: n.names.map(noteToFrequency),
		beat: n.beat,
		span: n.span,
		time: beatToSeconds(n.beat),
		duration: beatToSeconds(n.beat + n.span) - beatToSeconds(n.beat),
		cue: n.cue,
	}));
	return { notes, sections, totalBeats, loopSeconds, beatToSeconds };
}

export const score = parseScore(SCORE_TEXT, LOOP_SECONDS);
