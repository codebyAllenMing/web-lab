// The canvas. It knows the score and is told "the audible time is V"; it never
// reads a clock itself. One light per distinct pitch, plus a loop progress bar.

import { lanesOf, secondsPerBeat, type Score } from "../audio/score.ts";

const FADE_SECONDS = 0.45;
/**
 * The clock may step by at most this many beats between two frames and still count as
 * the same timeline (a normal frame is ~0.027 beat). Backwards within it: wait it out.
 * Beyond it, in either direction: resync without firing.
 */
const HOLD_BEATS = 1;

export interface Onset {
	/** Audio-clock time at which this note was scheduled to sound. */
	time: number;
}

export class LightsView {
	private readonly g: CanvasRenderingContext2D;
	private readonly lanes: string[];
	private readonly laneOfEvent: number[];
	/** Audio-clock time of the last onset shown on each lane. */
	private readonly litAt: number[];
	/** Absolute beat position (not wrapped) up to which onsets have been fired. A high-water mark. */
	private lastPos = -Infinity;

	private readonly canvas: HTMLCanvasElement;
	private readonly score: Score;

	constructor(canvas: HTMLCanvasElement, score: Score) {
		this.canvas = canvas;
		this.score = score;
		this.g = canvas.getContext("2d")!;
		this.lanes = lanesOf(score);
		this.laneOfEvent = score.events.map((e) => this.lanes.indexOf(e.note));
		this.litAt = this.lanes.map(() => -Infinity);
	}

	/**
	 * Advance to visual time `v` (audio-clock seconds) and draw.
	 * Returns the onsets that became visible for the first time in this frame.
	 */
	frame(v: number, startTime: number): Onset[] {
		const { events, loopBeats } = this.score;
		const spb = secondsPerBeat(this.score);
		const pos = (v - startTime) / spb;
		const onsets: Onset[] = [];

		if (pos < this.lastPos && this.lastPos - pos <= HOLD_BEATS) {
			// The clock stepped back a little (e.g. uncompensated → compensated is one outputLatency,
			// or outputLatency grew). Everything up to lastPos has been shown already: keep the
			// high-water mark and fire nothing until the clock passes it again, so no note is
			// shown or counted twice.
		} else if (Math.abs(pos - this.lastPos) > HOLD_BEATS) {
			// The clock is somewhere else (first frame, a switch between clocks that disagree by
			// more than a beat, a re-anchor, back from a hidden tab, a hitch longer than a beat):
			// resync without firing. Catching up would show, and count, a burst of stale notes
			// in one frame.
			this.lastPos = pos;
			this.litAt.fill(-Infinity);
		} else if (pos >= 0) {
			const from = Math.max(this.lastPos, -1e-9);
			for (let loop = Math.max(0, Math.floor(from / loopBeats)); loop * loopBeats <= pos; loop++) {
				for (let i = 0; i < events.length; i++) {
					const beat = loop * loopBeats + events[i].beat;
					if (beat > from && beat <= pos) {
						const time = startTime + beat * spb;
						this.litAt[this.laneOfEvent[i]] = time;
						onsets.push({ time });
					}
				}
			}
			this.lastPos = pos;
		} else {
			// Before beat 0: nothing to fire, but keep following the clock.
			this.lastPos = pos;
		}

		this.draw(v, pos);
		return onsets;
	}

	private draw(v: number, pos: number): void {
		const { canvas, g, lanes } = this;
		const dpr = window.devicePixelRatio || 1;
		const w = canvas.clientWidth;
		const h = canvas.clientHeight;
		if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
			canvas.width = Math.round(w * dpr);
			canvas.height = Math.round(h * dpr);
		}
		g.setTransform(dpr, 0, 0, dpr, 0, 0);
		g.fillStyle = "#14161c";
		g.fillRect(0, 0, w, h);

		const step = w / lanes.length;
		const radius = Math.min(step * 0.32, h * 0.26);
		const cy = h * 0.42;
		g.textAlign = "center";
		g.font = "12px ui-monospace, monospace";
		for (let i = 0; i < lanes.length; i++) {
			// Negative age: the clock stepped back just after this light came on. Hold it at full.
			const age = Math.max(0, v - this.litAt[i]);
			const level = Math.exp(-age / (FADE_SECONDS / 3));
			const cx = step * (i + 0.5);
			g.beginPath();
			g.arc(cx, cy, radius * (1 + 0.15 * level), 0, Math.PI * 2);
			g.fillStyle = `hsl(42 90% ${12 + 58 * level}%)`;
			g.fill();
			g.fillStyle = "#8a8f9c";
			g.fillText(lanes[i], cx, cy + radius + 22);
		}

		// Loop progress bar with one tick per event.
		const { events, loopBeats } = this.score;
		const barY = h - 14;
		g.fillStyle = "#2a2e38";
		g.fillRect(0, barY, w, 4);
		g.fillStyle = "#5b6170";
		for (const e of events) g.fillRect((e.beat / loopBeats) * w, barY - 3, 1, 10);
		if (pos >= 0) {
			g.fillStyle = "#f2c14e";
			g.fillRect(((pos % loopBeats) / loopBeats) * w - 1, barY - 6, 2, 16);
		}
	}
}
