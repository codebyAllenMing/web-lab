// "Desk at night": a desk, a lamp with a warm glow, a mug of tea with steam, a window with rain.
//
// Opaque surfaces are sampled once into points (lighting baked, see builder.ts).
// Everything that moves is emissive and is a pure function of time: `animate(scene, t)` rewrites
// the emissive arrays from immutable per-particle seeds. There is no per-frame particle state,
// so any `t` can be rendered directly and the animation loops every LOOP seconds.

import { type Camera, lookAt } from "../renderer/raster";
import { type V3, TAU, add, basis, fract, mul, mulberry32, normalize, smoothstep } from "../renderer/math";
import { type OpaquePoints, PointBuilder } from "./builder";

/** Loop length in seconds. Every time-dependent term completes an integer number of cycles in it. */
export const LOOP = 12;

// ---- layout (y up, desk top at y = 0, camera on +z looking towards -z) ----
const WALL_Z = -1.2;
const WIN = { x0: -1.45, x1: -0.25, y0: 0.5, y1: 1.7 };
const WIN_CENTER: V3 = [(WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, WALL_Z];

const LAMP_BASE: V3 = [1.05, 0, 0.3];
const LAMP_ELBOW: V3 = [1.3, 0.62, 0.25];
const LAMP_HEAD: V3 = [0.85, 1.0, 0.6];
const LAMP_AXIS = normalize([-0.5, -1, -0.25]);
const BULB = add(LAMP_HEAD, mul(LAMP_AXIS, 0.14));
const [CONE_E1, CONE_E2] = basis(LAMP_AXIS);

const MUG = { x: -0.34, z: 0.3, radius: 0.16, height: 0.27, tea: 0.225 };

const STREETLIGHT: V3 = [-2.1, 1.75, -4];

// ---- light colours (linear) ----
const AMBIENT: V3 = [0.008, 0.01, 0.018];
const WINDOW_LIGHT: V3 = [0.1, 0.17, 0.28];
const LAMP_LIGHT: V3 = [1.0, 0.6, 0.27];
const LAMP_POWER = 1.1;

/** Is the segment from p to the bulb blocked by the mug wall? (the only shadow caster) */
function mugShadow(x: number, y: number, z: number): boolean {
	const dx = BULB[0] - x;
	const dy = BULB[1] - y;
	const dz = BULB[2] - z;
	const ox = x - MUG.x;
	const oz = z - MUG.z;
	const a = dx * dx + dz * dz;
	const b = 2 * (ox * dx + oz * dz);
	const c = ox * ox + oz * oz - MUG.radius * MUG.radius;
	const disc = b * b - 4 * a * c;
	if (disc <= 0) return false;
	const root = Math.sqrt(disc);
	const s0 = (-b - root) / (2 * a);
	const s1 = (-b + root) / (2 * a);
	const eps = 1e-3;
	// Blocked if the ray crosses the side wall (entering or leaving) below the rim.
	if (s0 > eps && s0 < 1 && y + dy * s0 < MUG.height) return true;
	if (s1 > eps && s1 < 1 && y + dy * s1 < MUG.height) return true;
	return false;
}

function light(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: Float64Array): void {
	// Cool light coming in through the window.
	let dx = WIN_CENTER[0] - x;
	let dy = WIN_CENTER[1] - y;
	let dz = WIN_CENTER[2] + 0.3 - z;
	let d2 = dx * dx + dy * dy + dz * dz;
	let inv = 1 / Math.sqrt(d2);
	const win = Math.max(0, (nx * dx + ny * dy + nz * dz) * inv) / (1 + 0.5 * d2);
	out[0] = AMBIENT[0] + WINDOW_LIGHT[0] * win;
	out[1] = AMBIENT[1] + WINDOW_LIGHT[1] * win;
	out[2] = AMBIENT[2] + WINDOW_LIGHT[2] * win;

	// Desk lamp: spot light along LAMP_AXIS, plus a small unshadowed bounce term.
	dx = BULB[0] - x;
	dy = BULB[1] - y;
	dz = BULB[2] - z;
	d2 = dx * dx + dy * dy + dz * dz;
	inv = 1 / Math.sqrt(d2);
	// Wrapped diffuse term: the light reaches a little past the terminator, which keeps round
	// objects readable at this resolution.
	const ndl = Math.max(0, ((nx * dx + ny * dy + nz * dz) * inv + 0.4) / 1.4);
	const cosAngle = -(dx * LAMP_AXIS[0] + dy * LAMP_AXIS[1] + dz * LAMP_AXIS[2]) * inv;
	const spot = smoothstep(0.1, 0.85, cosAngle);
	const shadow = mugShadow(x, y, z) ? 0.06 : 1;
	const k = (LAMP_POWER * ndl * spot * shadow) / (d2 + 0.25) + 0.03 / (d2 + 0.4);
	out[3] = LAMP_LIGHT[0] * k;
	out[4] = LAMP_LIGHT[1] * k;
	out[5] = LAMP_LIGHT[2] * k;
}

function buildOpaque(scale: number): OpaquePoints {
	const b = new PointBuilder(scale, light);
	const up: V3 = [0, 1, 0];
	const front: V3 = [0, 0, 1];

	// Desk: top with a faint wood grain, and its front edge.
	const wood: V3 = [0.5, 0.31, 0.18];
	b.quad([-4.2, 0, WALL_Z], [7.8, 0, 0], [0, 0, 2.5], up, wood, 16500, {
		tint: (x, _y, z) => 0.82 + 0.18 * Math.sin(z * 38 + 1.5 * Math.sin(x * 4)),
	});
	b.quad([-4.2, -0.09, 1.3], [7.8, 0, 0], [0, 0.09, 0], front, mul(wood, 0.8), 900);

	// Back wall with a window opening.
	b.quad([-4.2, -0.1, WALL_Z], [7.8, 0, 0], [0, 2.9, 0], front, [0.46, 0.45, 0.47], 11000, {
		reject: (x, y) => x > WIN.x0 && x < WIN.x1 && y > WIN.y0 && y < WIN.y1,
	});

	// Window frame, mullions and sill.
	const frame: V3 = [0.16, 0.13, 0.11];
	const fz = WALL_Z + 0.02;
	const t = 0.08;
	const ww = WIN.x1 - WIN.x0;
	const wh = WIN.y1 - WIN.y0;
	b.quad([WIN.x0 - t, WIN.y0 - t, fz], [ww + 2 * t, 0, 0], [0, t, 0], front, frame, 260);
	b.quad([WIN.x0 - t, WIN.y1, fz], [ww + 2 * t, 0, 0], [0, t, 0], front, frame, 260);
	b.quad([WIN.x0 - t, WIN.y0, fz], [t, 0, 0], [0, wh, 0], front, frame, 240);
	b.quad([WIN.x1, WIN.y0, fz], [t, 0, 0], [0, wh, 0], front, frame, 240);
	b.quad([WIN_CENTER[0] - t / 2, WIN.y0, fz], [t, 0, 0], [0, wh, 0], front, frame, 240);
	b.quad([WIN.x0, WIN_CENTER[1] + 0.2, fz], [ww, 0, 0], [0, t, 0], front, frame, 240);
	b.quad([WIN.x0 - 0.1, WIN.y0 - t, WALL_Z], [ww + 0.2, 0, 0], [0, 0, 0.13], up, [0.7, 0.7, 0.68], 500);

	// Desk lamp: base, two arm segments, shade (outside enamel, inside glowing) with a brass rim.
	const enamel: V3 = [0.16, 0.55, 0.5];
	const brass: V3 = [0.8, 0.62, 0.3];
	const baseTop: V3 = [LAMP_BASE[0], 0.035, LAMP_BASE[2]];
	b.tube(LAMP_BASE, baseTop, 0.18, 0.18, enamel, 300);
	b.disc(baseTop, up, 0.18, enamel, 500);
	b.tube(baseTop, LAMP_ELBOW, 0.026, 0.026, brass, 450);
	b.tube(LAMP_ELBOW, LAMP_HEAD, 0.026, 0.026, brass, 450);
	b.torusArc(LAMP_ELBOW, [1, 0, 0], [0, 1, 0], 0.02, 0.03, 0, TAU, brass, 120);
	const shadeEnd = add(LAMP_HEAD, mul(LAMP_AXIS, 0.26));
	b.tube(LAMP_HEAD, shadeEnd, 0.05, 0.21, enamel, 2400);
	// The glowing inside sits well inside the outer shell: with only 0.01 between them, splats of
	// the inner surface won single pixels through the outer one (z-fighting between point sets).
	b.tube(add(LAMP_HEAD, mul(LAMP_AXIS, 0.07)), shadeEnd, 0.035, 0.185, [0.9, 0.85, 0.8], 900, {
		inward: true,
		emission: [0.9, 0.55, 0.25],
	});
	b.torusArc(shadeEnd, CONE_E1, CONE_E2, 0.21, 0.012, 0, TAU, brass, 350, { emission: [0.45, 0.27, 0.1] });

	// Mug of tea: pale enamel body, bright rim, dark tea, a handle towards the lamp.
	const glaze: V3 = [0.88, 0.86, 0.8];
	const inner = MUG.radius - 0.014;
	const mugBottom: V3 = [MUG.x, 0, MUG.z];
	const mugTop: V3 = [MUG.x, MUG.height, MUG.z];
	b.tube(mugBottom, mugTop, MUG.radius, MUG.radius, glaze, 2600);
	b.tube([MUG.x, MUG.tea, MUG.z], mugTop, inner, inner, glaze, 500, { inward: true });
	b.disc([MUG.x, MUG.tea, MUG.z], up, inner, [0.42, 0.15, 0.03], 600);
	b.torusArc(mugTop, [1, 0, 0], [0, 0, 1], MUG.radius - 0.007, 0.009, 0, TAU, [1, 1, 0.96], 500);
	b.torusArc(
		[MUG.x + MUG.radius, MUG.height * 0.52, MUG.z],
		[1, 0, 0],
		[0, 1, 0],
		0.085,
		0.022,
		-Math.PI / 2,
		Math.PI / 2,
		glaze,
		700,
	);

	// Notebook with a pencil on it.
	const angle = 0.35;
	const nc: V3 = [0.3, 0, 0.75];
	const u: V3 = [0.4 * Math.cos(angle), 0, -0.4 * Math.sin(angle)];
	const v: V3 = [0.28 * Math.sin(angle), 0, 0.28 * Math.cos(angle)];
	const corner = add(nc, add(mul(u, -0.5), mul(v, -0.5)));
	const lift: V3 = [0, 0.035, 0];
	const paper: V3 = [0.75, 0.74, 0.68];
	b.quad(add(corner, lift), v, u, up, [0.12, 0.18, 0.42], 1200);
	b.quad(add(corner, v), u, lift, normalize(v), paper, 150);
	b.quad(add(corner, u), v, lift, normalize(u), paper, 110);
	b.quad(corner, v, lift, normalize(mul(u, -1)), paper, 110);
	b.tube(add(nc, [-0.1, 0.043, 0.03]), add(nc, [0.12, 0.043, -0.05]), 0.008, 0.008, [0.9, 0.68, 0.1], 120);

	return b.finish();
}

export interface EmissivePoints {
	count: number;
	/** xyz, stride 3 */
	pos: Float32Array;
	/** rgb, stride 3 */
	col: Float32Array;
	/** world-space radius, stride 1 */
	radius: Float32Array;
}

export interface Scene {
	scale: number;
	opaque: OpaquePoints;
	emissive: EmissivePoints;
	/** Immutable per-particle random numbers, stride SEEDS. */
	seeds: Float32Array;
	nDust: number;
	nSteam: number;
	nRain: number;
	nDroplets: number;
}

const SEEDS = 6;
const RAIN_GAIN = 1.3;
const N_FAR_LIGHTS = 10;
const N_GLOWS = 5;
/** Samples per rain drop, laid out along its velocity so a drop reads as a streak. */
const STREAK = 8;

export function buildScene(scale: number): Scene {
	const nDust = Math.round(1500 * scale);
	const nSteam = Math.round(4000 * scale);
	const nRain = Math.round(700 * scale);
	const nDroplets = Math.round(60 * scale);
	const particles = nDust + nSteam + nRain + nDroplets + N_FAR_LIGHTS;
	const rand = mulberry32(20261211);
	const seeds = new Float32Array(particles * SEEDS);
	for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
	const count = nDust + nSteam + nRain * STREAK + nDroplets + N_FAR_LIGHTS + N_GLOWS;
	return {
		scale,
		opaque: buildOpaque(scale),
		emissive: {
			count,
			pos: new Float32Array(count * 3),
			col: new Float32Array(count * 3),
			radius: new Float32Array(count),
		},
		seeds,
		nDust,
		nSteam,
		nRain,
		nDroplets,
	};
}

// Write cursor for animate(); module-level so the hot loop does not allocate.
let outPos: Float32Array;
let outCol: Float32Array;
let outRadius: Float32Array;
let cursor = 0;

function emit(x: number, y: number, z: number, r: number, g: number, b: number, radius: number): void {
	const i = cursor++;
	outPos[i * 3] = x;
	outPos[i * 3 + 1] = y;
	outPos[i * 3 + 2] = z;
	outCol[i * 3] = r;
	outCol[i * 3 + 1] = g;
	outCol[i * 3 + 2] = b;
	outRadius[i] = radius;
}

/**
 * Fills the emissive arrays for absolute time `t` (seconds) and returns lampOn (0..1+).
 * Motion uses `t % LOOP`; the intro envelopes use absolute `t`, so they play once.
 */
export function animate(scene: Scene, t: number): number {
	const phase = (t % LOOP) / LOOP; // 0..1, every cycle below is an integer multiple of it
	const lampOn = smoothstep(0.3, 1.8, t) * (1 + 0.025 * Math.sin(TAU * phase * 9));
	const steamOn = smoothstep(2.0, 4.5, t);
	const rainOn = smoothstep(3.5, 6.5, t);
	// Additive brightness grows with particle count, so intensity is divided by the scale.
	const k = 1 / scene.scale;
	const seeds = scene.seeds;
	outPos = scene.emissive.pos;
	outCol = scene.emissive.col;
	outRadius = scene.emissive.radius;
	cursor = 0;
	let s = 0;

	// Dust motes drifting inside the lamp's light cone.
	for (let j = 0; j < scene.nDust; j++, s += SEEDS) {
		const along = 0.15 + 1.2 * seeds[s];
		const ang = TAU * seeds[s + 1];
		const edge = seeds[s + 2];
		const rr = along * 0.7 * Math.sqrt(edge);
		const w = TAU * (phase * (1 + Math.floor(seeds[s + 3] * 3)) + seeds[s + 4]);
		const ca = Math.cos(ang) * rr;
		const sa = Math.sin(ang) * rr;
		const x = BULB[0] + LAMP_AXIS[0] * along + CONE_E1[0] * ca + CONE_E2[0] * sa + 0.03 * Math.sin(w);
		const y = BULB[1] + LAMP_AXIS[1] * along + CONE_E1[1] * ca + CONE_E2[1] * sa + 0.02 * Math.cos(w);
		const z = BULB[2] + LAMP_AXIS[2] * along + CONE_E1[2] * ca + CONE_E2[2] * sa + 0.03 * Math.sin(w + 1.7);
		const twinkle = 0.6 + 0.4 * Math.sin(2 * w + seeds[s + 5] * TAU);
		const e = (lampOn * k * 0.2 * twinkle * (1 - 0.8 * edge)) / (along * along + 0.1);
		emit(x, y, z, e, e * 0.7, e * 0.38, 0.007);
	}

	// Steam rising from the tea. age = fract(t * rate + offset), rate = cycles / LOOP.
	// Particles belong to one of three strands; a strand is a sine ribbon that travels upwards,
	// so the steam reads as wisps instead of a fuzzy column.
	for (let j = 0; j < scene.nSteam; j++, s += SEEDS) {
		const cycles = 2 + Math.floor(seeds[s] * 3); // lifetime 6 s, 4 s or 3 s
		const age = fract(phase * cycles + seeds[s + 1]);
		const pick = seeds[s + 2] * 3;
		const strand = Math.floor(pick);
		const a0 = TAU * (pick - strand);
		const r0 = 0.11 * Math.sqrt(seeds[s + 3]) * (1 - 0.55 * age) + 0.03 * age;
		const rise = (0.75 + 0.45 * seeds[s + 4]) * Math.pow(age, 0.9);
		const y = MUG.tea + 0.02 + rise;
		const amp = 0.015 + 0.24 * age;
		const x = MUG.x + r0 * Math.cos(a0) + amp * Math.sin(TAU * (rise * 1.1 - phase * 2 + strand * 0.37));
		const z = MUG.z + r0 * Math.sin(a0) + amp * 0.6 * Math.cos(TAU * (rise * 0.8 - phase + strand * 0.61));
		const fade = smoothstep(0, 0.1, age) * Math.pow(1 - age, 2);
		// Steam has no light of its own: it scatters the lamp (warm) and the window (cool).
		const dx = x - BULB[0];
		const dy = y - BULB[1];
		const dz = z - BULB[2];
		const warm = (lampOn * 0.35) / (dx * dx + dy * dy + dz * dz + 0.2);
		const e = steamOn * k * fade * 0.06 * (0.6 + 0.8 * seeds[s + 5]);
		emit(x, y, z, e * (0.1 + warm), e * (0.13 + warm * 0.75), e * (0.18 + warm * 0.5), 0.02 + 0.05 * age);
	}

	// Rain outside the window: each drop is STREAK samples along its velocity, fading towards the tail.
	for (let j = 0; j < scene.nRain; j++, s += SEEDS) {
		const cycles = 10 + Math.floor(seeds[s] * 10); // lifetime 1.2 s .. 0.63 s
		const age = fract(phase * cycles + seeds[s + 1]);
		const z = -1.4 - 2.0 * seeds[s + 3];
		const x = -3.4 + 4.4 * seeds[s + 2] + 0.35 * age;
		const y = 3.0 - 3.6 * age;
		const dx = x - STREETLIGHT[0];
		const dy = y - STREETLIGHT[1];
		const e = rainOn * k * RAIN_GAIN * (0.4 + 0.6 * seeds[s + 4]) * (0.3 + 2.5 / (1 + 3 * (dx * dx + dy * dy)));
		for (let p = 0; p < STREAK; p++) {
			const f = e * (1 - (0.8 * p) / STREAK);
			emit(x - 0.0034 * p, y + 0.035 * p, z, f * 0.55, f * 0.85, f, 0.014);
		}
	}

	// Droplets trickling down the glass (stick-slip: the sine makes them hesitate).
	for (let j = 0; j < scene.nDroplets; j++, s += SEEDS) {
		const cycles = 1 + Math.floor(seeds[s] * 3);
		const age = fract(phase * cycles + seeds[s + 1]);
		const slide = age + 0.04 * Math.sin(TAU * age * 5);
		const x = WIN.x0 + (WIN.x1 - WIN.x0) * seeds[s + 2] + 0.015 * Math.sin(TAU * (age * 3 + seeds[s + 3]));
		const y = WIN.y1 - (WIN.y1 - WIN.y0) * fract(slide + seeds[s + 4]);
		const e = rainOn * k * 1.0 * (0.4 + 0.6 * seeds[s + 5]);
		emit(x, y, WALL_Z - 0.01, e * 0.45, e * 0.7, e * 0.75, 0.012);
	}

	// Distant lights seen through the rain, twinkling a little.
	for (let j = 0; j < N_FAR_LIGHTS; j++, s += SEEDS) {
		const tw = 0.75 + 0.25 * Math.sin(TAU * (phase * (2 + j) + seeds[s + 4]));
		const warm = seeds[s + 3] > 0.5;
		const e = 0.5 * tw * (0.5 + 0.5 * seeds[s + 5]);
		emit(
			-5.2 + 4.2 * seeds[s],
			0.3 + 1.2 * seeds[s + 1],
			-9 - 2 * seeds[s + 2],
			e * (warm ? 1 : 0.4),
			e * (warm ? 0.6 : 0.7),
			e * (warm ? 0.25 : 1),
			0.09,
		);
	}

	// Large soft glows: street light (core, halo, wide haze) outside, bulb core and bulb halo.
	emit(STREETLIGHT[0], STREETLIGHT[1], STREETLIGHT[2], 0.9, 1.0, 0.8, 0.13);
	emit(STREETLIGHT[0], STREETLIGHT[1], STREETLIGHT[2], 0.07, 0.2, 0.19, 1.0);
	emit(STREETLIGHT[0], STREETLIGHT[1] - 0.4, STREETLIGHT[2], 0.02, 0.055, 0.06, 3.0);
	emit(BULB[0], BULB[1], BULB[2], 1.1 * lampOn, 0.7 * lampOn, 0.33 * lampOn, 0.16);
	emit(BULB[0], BULB[1], BULB[2], 0.11 * lampOn, 0.065 * lampOn, 0.028 * lampOn, 0.6);

	return lampOn;
}

/** Slow camera sway, periodic over LOOP. */
export function placeCamera(cam: Camera, t: number, w: number, h: number): void {
	const a = TAU * ((t % LOOP) / LOOP);
	lookAt(cam, 0.25 + 0.09 * Math.sin(a), 1.0 + 0.03 * Math.sin(2 * a), 2.6, -0.05, 0.52, -0.2, 44, w, h);
}
