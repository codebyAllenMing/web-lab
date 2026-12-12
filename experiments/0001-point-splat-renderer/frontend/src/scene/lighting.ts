// Dynamic lighting by precomputed light channels.
//
// A channel is one light (or one group of lights) whose intensity changes over time but whose
// position and colour do not. At build time every opaque point stores what it would look like
// with that channel alone at intensity 1 (`createRespond`, used by PointBuilder). Per frame:
//   intensities(show)            a handful of numbers from the timetable
//   relight(points, intensities) colour[i] = sum over channels of intensity[c] * resp[c][i]
//
// Channels: moon (always on), fire, star, and the 88 bulbs in BULB_SEGMENTS groups of
// consecutive bulbs. A group's intensity is the mean brightness of its bulbs, so a half-lit
// group lights its surroundings at half strength from all of its bulbs: wrong in detail,
// invisible at 256x144.

import { type V3, smoothstep } from "@/renderer/math";
import type { ShowState } from "@/score/show";
import { BULBS } from "@/score/timetable";
import type { OpaquePoints, RespondFn } from "@/scene/builder";
import { CAT, CHAIR, CHAIR_BLOCKERS, FIRE_LIGHT, HEARTH, STAR, TO_MOON, WINDOW, ROOM } from "@/scene/layout";
import type { Bulb } from "@/scene/string";
import { perLoop } from "@/score/score";

export const CH_MOON = 0;
export const CH_FIRE = 1;
export const CH_STAR = 2;
export const CH_BULBS = 3;
export const BULB_SEGMENTS = 8;
export const CHANNELS = CH_BULBS + BULB_SEGMENTS;
export const CHANNEL_NAMES = ["moon", "fire", "star", ...Array.from({ length: BULB_SEGMENTS }, (_, i) => `bulbs${i}`)];
const PER_SEGMENT = BULBS / BULB_SEGMENTS;
if (!Number.isInteger(PER_SEGMENT)) {
	throw new Error(`BULBS (${BULBS}) must be a multiple of BULB_SEGMENTS (${BULB_SEGMENTS})`);
}

// ---- light colours (linear) and strengths ----
const AMBIENT: V3 = [0.006, 0.008, 0.015];
const SKY_GLOW: V3 = [0.05, 0.08, 0.14];
const MOON_BEAM: V3 = [0.34, 0.46, 0.7];
const FIRE_COLOR: V3 = [1.0, 0.52, 0.2];
const FIRE_POWER = 2.6;
/** Unshadowed light bounced around the room by the fire, so shadows and far corners are not black. */
const FIRE_FILL = 0.14;
const FIRE_SHADOW = 0.1;
const STAR_COLOR: V3 = [1.0, 0.85, 0.5];
const STAR_POWER = 0.22;
const BULB_POWER = 0.022;

/** Does the segment from (x, y, z) to `to` pass through the box? Slab test. */
function hitsBox(x: number, y: number, z: number, to: V3, min: V3, max: V3): boolean {
	let t0 = 0;
	let t1 = 1;
	const p = [x, y, z];
	for (let a = 0; a < 3; a++) {
		const d = to[a] - p[a];
		if (Math.abs(d) < 1e-9) {
			if (p[a] < min[a] || p[a] > max[a]) return false;
			continue;
		}
		let ta = (min[a] - p[a]) / d;
		let tb = (max[a] - p[a]) / d;
		if (ta > tb) [ta, tb] = [tb, ta];
		if (ta > t0) t0 = ta;
		if (tb < t1) t1 = tb;
		if (t0 > t1) return false;
	}
	return true;
}

/** World -> local frame of something placed with PointBuilder.transform(origin, yaw). */
function toLocal(x: number, y: number, z: number, origin: V3, yaw: number): V3 {
	const c = Math.cos(yaw);
	const s = Math.sin(yaw);
	const dx = x - origin[0];
	const dz = z - origin[2];
	return [dx * c - dz * s, y - origin[1], dx * s + dz * c];
}

const FIRE_IN_CHAIR = toLocal(FIRE_LIGHT[0], FIRE_LIGHT[1], FIRE_LIGHT[2], CHAIR.origin, CHAIR.yaw);
const FIRE_IN_CAT = toLocal(FIRE_LIGHT[0], FIRE_LIGHT[1], FIRE_LIGHT[2], CAT.origin, CAT.yaw);

/** Coarse shadow casters for the fire: the armchair (two boxes) and the cat's body (an ellipsoid). */
function fireBlocked(x: number, y: number, z: number): boolean {
	const p = toLocal(x, y, z, CHAIR.origin, CHAIR.yaw);
	for (const b of CHAIR_BLOCKERS) if (hitsBox(p[0], p[1], p[2], FIRE_IN_CHAIR, b.min, b.max)) return true;
	// Segment against the body ellipsoid: scale space so it becomes the unit sphere.
	const q = toLocal(x, y, z, CAT.origin, CAT.yaw);
	const [ra, rb, rc] = CAT.body;
	const px = q[0] / ra;
	const py = (q[1] - CAT.bodyY) / rb;
	const pz = q[2] / rc;
	const dx = FIRE_IN_CAT[0] / ra - px;
	const dy = (FIRE_IN_CAT[1] - CAT.bodyY) / rb - py;
	const dz = FIRE_IN_CAT[2] / rc - pz;
	const a = dx * dx + dy * dy + dz * dz;
	const b = 2 * (px * dx + py * dy + pz * dz);
	const c = px * px + py * py + pz * pz - 1;
	const disc = b * b - 4 * a * c;
	if (disc <= 0) return false;
	const root = Math.sqrt(disc);
	const s0 = (-b - root) / (2 * a);
	const s1 = (-b + root) / (2 * a);
	return (s0 > 0 && s0 < 1) || (s1 > 0 && s1 < 1);
}

/** Is the point in the moonbeam, i.e. does the ray towards the moon leave through a window pane? */
function inMoonBeam(x: number, y: number, z: number): boolean {
	if (z <= ROOM.zBack) return false;
	const s = (ROOM.zBack - z) / TO_MOON[2];
	const hx = x + TO_MOON[0] * s;
	const hy = y + TO_MOON[1] * s;
	if (hx < WINDOW.x0 || hx > WINDOW.x1 || hy < WINDOW.y0 || hy > WINDOW.y1) return false;
	// The cross of the mullions casts a shadow.
	const half = WINDOW.bar / 2;
	if (Math.abs(hx - (WINDOW.x0 + WINDOW.x1) / 2) < half) return false;
	return Math.abs(hy - (WINDOW.y0 + WINDOW.y1) / 2) >= half;
}

/** Share of the direct fire light that still reaches the top of the chimney breast. */
const BREAST_TOP = 0.1;
/** Height above the firebox opening over which the glow on the bricks dies away. */
const BREAST_FADE = 0.5;

/**
 * The fire burns inside the firebox, so the face of the chimney breast is lit only by what spills
 * around the opening: bright at its edge, dark by mantel height. The point light alone (it stands
 * in front of the breast so that the breast does not block it) would light that whole face evenly
 * and leave the bulbs on the mantel nothing dark to show against.
 */
function breastFalloff(x: number, y: number, z: number): number {
	if (x < HEARTH.mantel.x0 || x > HEARTH.mantel.x1 || z > HEARTH.mantel.z + 0.3) return 1;
	const up = smoothstep(HEARTH.open.y1, HEARTH.open.y1 + BREAST_FADE, y);
	return 1 - (1 - BREAST_TOP) * up;
}

const SKY_SOURCE: V3 = [(WINDOW.x0 + WINDOW.x1) / 2, (WINDOW.y0 + WINDOW.y1) / 2, ROOM.zBack + 0.25];

export function createRespond(bulbs: readonly Bulb[]): RespondFn {
	return (x, y, z, nx, ny, nz, out) => {
		out.fill(0);

		// Moon channel: ambient + soft glow from the window + the hard-edged beam on the floor.
		let dx = SKY_SOURCE[0] - x;
		let dy = SKY_SOURCE[1] - y;
		let dz = SKY_SOURCE[2] - z;
		let d2 = dx * dx + dy * dy + dz * dz;
		let inv = 1 / Math.sqrt(d2);
		const glow = Math.max(0, (nx * dx + ny * dy + nz * dz) * inv) / (1 + 0.4 * d2);
		const beam = inMoonBeam(x, y, z) ? Math.max(0, nx * TO_MOON[0] + ny * TO_MOON[1] + nz * TO_MOON[2]) : 0;
		for (let c = 0; c < 3; c++) out[CH_MOON * 3 + c] = AMBIENT[c] + SKY_GLOW[c] * glow + MOON_BEAM[c] * beam;

		// Fire: point light with a wrapped diffuse term (light reaches a little past the terminator,
		// which keeps round objects readable), a coarse shadow, and an unshadowed fill.
		dx = FIRE_LIGHT[0] - x;
		dy = FIRE_LIGHT[1] - y;
		dz = FIRE_LIGHT[2] - z;
		d2 = dx * dx + dy * dy + dz * dz;
		inv = 1 / Math.sqrt(d2);
		let wrap = Math.max(0, ((nx * dx + ny * dy + nz * dz) * inv + 0.35) / 1.35);
		const shadow = fireBlocked(x + nx * 0.03, y + ny * 0.03, z + nz * 0.03) ? FIRE_SHADOW : 1;
		let k = (FIRE_POWER * wrap * shadow * breastFalloff(x, y, z)) / (d2 + 0.35) + FIRE_FILL / (1 + 0.03 * d2);
		for (let c = 0; c < 3; c++) out[CH_FIRE * 3 + c] = FIRE_COLOR[c] * k;

		// Star: small unshadowed point light.
		dx = STAR[0] - x;
		dy = STAR[1] - y;
		dz = STAR[2] - z;
		d2 = dx * dx + dy * dy + dz * dz;
		inv = 1 / Math.sqrt(d2);
		wrap = Math.max(0, ((nx * dx + ny * dy + nz * dz) * inv + 0.35) / 1.35);
		k = (STAR_POWER * wrap) / (d2 + 0.08);
		for (let c = 0; c < 3; c++) out[CH_STAR * 3 + c] = STAR_COLOR[c] * k;

		// Bulbs: every bulb is its own small coloured point light, summed into its segment's channel.
		for (let i = 0; i < bulbs.length; i++) {
			const b = bulbs[i];
			dx = b.pos[0] - x;
			dy = b.pos[1] - y;
			dz = b.pos[2] - z;
			d2 = dx * dx + dy * dy + dz * dz;
			inv = 1 / Math.sqrt(d2);
			wrap = Math.max(0, ((nx * dx + ny * dy + nz * dz) * inv + 0.35) / 1.35);
			k = (BULB_POWER * wrap) / (d2 + 0.03);
			const o = (CH_BULBS + Math.floor(i / PER_SEGMENT)) * 3;
			out[o] += b.color[0] * k;
			out[o + 1] += b.color[1] * k;
			out[o + 2] += b.color[2] * k;
		}
	};
}

/** Channel intensities for this instant. */
export function intensities(show: ShowState, out: Float32Array): void {
	out[CH_MOON] = 1 + 0.06 * Math.sin(Math.PI * 2 * show.phase * perLoop(3));
	out[CH_FIRE] = show.fire;
	out[CH_STAR] = show.star;
	for (let s = 0; s < BULB_SEGMENTS; s++) {
		let sum = 0;
		for (let i = s * PER_SEGMENT; i < (s + 1) * PER_SEGMENT; i++) sum += show.bulb[i];
		out[CH_BULBS + s] = sum / PER_SEGMENT;
	}
}

/**
 * The per-frame relight: lit = sum(intensity[c] * resp[c]). Channel-outer loops over separate
 * arrays, so a channel at intensity 0 costs nothing. Returns the number of channels summed.
 */
export function relight(o: OpaquePoints, intensity: Float32Array): number {
	const lit = o.lit;
	const n = o.count * 3;
	let active = 0;
	for (let c = 0; c < o.resp.length; c++) {
		const a = intensity[c];
		if (a === 0) continue;
		const r = o.resp[c];
		if (active === 0) for (let j = 0; j < n; j++) lit[j] = a * r[j];
		else for (let j = 0; j < n; j++) lit[j] += a * r[j];
		active++;
	}
	if (active === 0) lit.fill(0);
	return active;
}
