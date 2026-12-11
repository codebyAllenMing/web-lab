// The score is plain data. Both the audio scheduler and the canvas read it;
// neither knows about the other.

export interface NoteEvent {
	/** Position inside the loop, in beats (quarter notes), 0-based. */
	beat: number;
	/** Scientific pitch name, e.g. "G5" or "F#5". */
	note: string;
}

export interface Score {
	bpm: number;
	/** Loop length in beats. */
	loopBeats: number;
	/** Must be sorted by beat. */
	events: NoteEvent[];
}

// An original four-bar loop in G major, written for this experiment.
export const score: Score = {
	bpm: 96,
	loopBeats: 16,
	events: [
		// bar 1
		{ beat: 0, note: "G5" },
		{ beat: 0.5, note: "D6" },
		{ beat: 1, note: "B5" },
		{ beat: 1.5, note: "D6" },
		{ beat: 2, note: "E6" },
		{ beat: 3, note: "D6" },
		{ beat: 3.5, note: "B5" },
		// bar 2
		{ beat: 4, note: "A5" },
		{ beat: 4.5, note: "E6" },
		{ beat: 5, note: "C6" },
		{ beat: 5.5, note: "E6" },
		{ beat: 6, note: "G6" },
		{ beat: 7, note: "E6" },
		// bar 3
		{ beat: 8, note: "B5" },
		{ beat: 8.5, note: "G6" },
		{ beat: 9, note: "D6" },
		{ beat: 9.5, note: "B5" },
		{ beat: 10, note: "A5" },
		{ beat: 10.5, note: "C6" },
		{ beat: 11, note: "E6" },
		{ beat: 11.5, note: "D6" },
		// bar 4
		{ beat: 12, note: "G5" },
		{ beat: 13, note: "B5" },
		{ beat: 13.5, note: "A5" },
		{ beat: 14, note: "G5" },
		{ beat: 14, note: "D6" },
		{ beat: 15.5, note: "D5" },
	],
};

const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function noteToFrequency(note: string): number {
	const m = /^([A-G])(#|b)?(-?\d)$/.exec(note);
	if (!m) throw new Error(`Bad note name: ${note}`);
	const accidental = m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0;
	const midi = 12 * (Number(m[3]) + 1) + SEMITONES[m[1]] + accidental;
	return 440 * 2 ** ((midi - 69) / 12);
}

export const secondsPerBeat = (s: Score) => 60 / s.bpm;

/** Distinct pitches of the score, low to high. One light per entry. */
export function lanesOf(s: Score): string[] {
	return [...new Set(s.events.map((e) => e.note))].sort((a, b) => noteToFrequency(a) - noteToFrequency(b));
}
