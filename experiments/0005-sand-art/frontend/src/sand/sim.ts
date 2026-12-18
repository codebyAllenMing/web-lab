import * as THREE from "three";
import {
	amountFragment,
	copyFragment,
	depositFragment,
	depositVertex,
	initFragment,
	loadFragment,
	quadVertex,
	reduceFragment,
	removeFragment,
	slumpFragment,
	sprinkleVertex,
	storeFragment,
} from "@/sand/shaders";
import { PLATE_H, PLATE_W, type Gesture, type StrokeEvent } from "@/sand/strokes";

/** Simulation step: 120 per second, whatever the frame rate. */
export const STEP = 1 / 120;

/** Sides of the square work windows that stamps run in, cells. A stamp too large for the big one runs on the field. */
const SMALL = 512;
const BIG = 1024;

/**
 * Fixed-point scale: heights are whole multiples of 1 / Q mm (see shaders.ts), exact in float32 below 2^24 / Q =
 * 512 mm. Stage 1 used 2^19 (exact below 32 mm); a wall pushed by the side of the hand along the frame stood over
 * 128 mm for a moment, inside a step, before slumping spread it. 2^-15 mm (3e-5 mm) is still far below a grain.
 */
export const FIXED_Q = 32768;
const Q = FIXED_Q;

/** Half the thickness of the side of the hand on the sand, mm. */
const BLADE_R = 3.5;

/** Volume of one sprinkled grain, mm³ (a grain of about 0.2 mm). */
const GRAIN_VOLUME = 0.004;

/** Sprinkled sand at pressure 1, mm³ per second: a pinch of sand covers a 15 mm spot in one to two seconds. */
const SPRINKLE_RATE = 40;

export interface SimSettings {
	/** Angle of repose in degrees: steeper slopes slump. */
	repose: number;
	/** Slump iterations per step (each a full-grid pass); rounded to an even number. */
	slumpIterations: number;
}

interface ActiveStroke {
	gesture: Gesture;
	id: number;
	/** Last path point seen. */
	px: number;
	py: number;
	/** Where the last stamp ended. */
	sx: number;
	sy: number;
	/** Path length since the last stamp. */
	carry: number;
	width: number;
	pressure: number;
	/** Smoothed speed, mm/s. */
	speed: number;
	/** Smoothed direction of motion (unit; 0, 0 until the first movement). The blade lies across it. */
	dirX: number;
	dirY: number;
	/** Sprinkle: grains owed (the fraction carried to the next step). */
	grains: number;
	/** New path points of the current step. */
	points: { x: number; y: number; width: number; pressure: number }[];
	ended: boolean;
	started: boolean;
}

/** One stamp, as data: everything the GPU passes need. */
interface Stamp {
	kind: "cut" | "sprinkle";
	x0: number;
	y0: number;
	x1: number;
	y1: number;
	/** cut: contact radius; sprinkle: Gaussian spread of the falling sand. */
	r: number;
	/** cut: 0 fingertip, 1 palm, 2 side. */
	mode: number;
	half: number;
	dirX: number;
	dirY: number;
	remove: number;
	spread: number;
	jitter: number;
	fling: number;
	keep: number;
	rim: number;
	ragged: number;
	streak: number;
	profile: number;
	stroke: number;
	seed: number;
	/** sprinkle: number of grains. */
	grains: number;
	/** Cells the contact touches (sources), inclusive. */
	sx0: number;
	sx1: number;
	sy0: number;
	sy1: number;
	/** Cells any of its sand can land on, inclusive. */
	ex0: number;
	ex1: number;
	ey0: number;
	ey1: number;
}

/** Heights and amounts of a window; `full` is the field itself. */
interface WindowTargets {
	h: THREE.WebGLRenderTarget;
	m: THREE.WebGLRenderTarget;
	size: number;
}

/** A window of the grid held in work textures: cells touched (inclusive) and where the texture starts. */
interface Window {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
	ox: number;
	oy: number;
	targets: WindowTargets;
	/** Running on the field itself (no load and store). */
	full: boolean;
}

const smoothstep = (a: number, b: number, x: number) => {
	const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
	return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

const redTarget = (w: number, h: number) =>
	new THREE.WebGLRenderTarget(w, h, {
		type: THREE.FloatType,
		format: THREE.RedFormat,
		minFilter: THREE.NearestFilter,
		magFilter: THREE.NearestFilter,
		depthBuffer: false,
		generateMipmaps: false,
	});

/**
 * Sand thickness on the plate as a height field on the GPU (R32F, millimetres), advanced at fixed steps.
 *
 * Target `a` always holds the current field, `b` is the other half of the slump ping-pong. A step collects its
 * stamps as data, then runs them in a work window loaded from `a` (512 or 1024 cells square, several windows if the
 * stamps spread further) and stores the window's cells back into `a` once (scissor). A stamp works in place: its
 * amounts go to a second texture, and the removal and the deposit are blended into the window (fixed point, so the
 * blending is exact); every pass is scissored to the stamp, so its cost follows the stamp's size, not the window's.
 */
export class SandSim {
	readonly gridW: number;
	readonly gridH: number;
	/** Millimetres per cell. */
	readonly dx: number;
	settings: SimSettings = { repose: 45, slumpIterations: 2 };

	/** End of the last simulated step, seconds. */
	time = 0;
	stepIndex = 0;
	stampCount = 0;
	/** Every event the simulation has consumed, in order, with its effective time: a replayable record. */
	readonly log: StrokeEvent[] = [];

	private readonly renderer: THREE.WebGLRenderer;
	private a: THREE.WebGLRenderTarget;
	private b: THREE.WebGLRenderTarget;
	private readonly small: WindowTargets;
	private big: WindowTargets | null = null;
	/** Amounts for stamps run on the field itself (allocated the first time one comes). */
	private mFull: THREE.WebGLRenderTarget | null = null;
	private readonly reduceTargets: THREE.WebGLRenderTarget[] = [];
	private readonly quadScene = new THREE.Scene();
	private readonly quad: THREE.Mesh;
	private readonly pointScene = new THREE.Scene();
	private readonly points: THREE.Points;
	private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
	private readonly initMat: THREE.RawShaderMaterial;
	private readonly loadMat: THREE.RawShaderMaterial;
	private readonly storeMat: THREE.RawShaderMaterial;
	private readonly amountMat: THREE.RawShaderMaterial;
	private readonly removeMat: THREE.RawShaderMaterial;
	private readonly depositMat: THREE.RawShaderMaterial;
	private readonly sprinkleMat: THREE.RawShaderMaterial;
	private readonly pointGeometry = new THREE.BufferGeometry();
	private readonly copyMat: THREE.RawShaderMaterial;
	private readonly slumpMat: THREE.RawShaderMaterial;
	private readonly reduceMat: THREE.RawShaderMaterial;
	private readonly stampUniforms: Record<string, THREE.IUniform>;
	private readonly sprinkleUniforms: Record<string, THREE.IUniform>;
	private queue: StrokeEvent[] = [];
	private readonly strokes = new Map<number, ActiveStroke>();
	private readonly pending: Stamp[] = [];
	private readonly readBuffer: Float32Array;
	/** Mass of one sprinkled grain in fixed-point units (cell heights summed). */
	private readonly grainUnits: number;
	/** Sand sprinkled since the reset, in fixed-point units: exact (an integer below 2^53). */
	private sprinkledUnits = 0;

	constructor(renderer: THREE.WebGLRenderer, longSide: number) {
		this.renderer = renderer;
		const gl = renderer.getContext() as WebGL2RenderingContext;
		// Additive blending into float32 targets (removal, deposit, sprinkle) needs this extension in WebGL2.
		if (!gl.getExtension("EXT_float_blend")) throw new Error("EXT_float_blend is not available");
		if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("EXT_color_buffer_float is not available");
		const pointRange = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array;
		if (pointRange[1] < 2) throw new Error("points of 2 pixels are not supported");

		this.gridW = longSide;
		this.gridH = Math.round((longSide * PLATE_H) / PLATE_W);
		this.dx = PLATE_W / this.gridW;
		this.grainUnits = Math.max(1, Math.round((GRAIN_VOLUME / (this.dx * this.dx)) * Q));

		this.a = redTarget(this.gridW, this.gridH);
		this.b = redTarget(this.gridW, this.gridH);
		this.small = { h: redTarget(SMALL, SMALL), m: redTarget(SMALL, SMALL), size: SMALL };

		// Mass reduction: 4x4 sums down to at most 8x8, kept in RGBA32F so it can be read back on every platform.
		let w = this.gridW;
		let h = this.gridH;
		while (w > 8 || h > 8) {
			w = Math.ceil(w / 4);
			h = Math.ceil(h / 4);
			this.reduceTargets.push(
				new THREE.WebGLRenderTarget(w, h, {
					type: THREE.FloatType,
					format: THREE.RGBAFormat,
					minFilter: THREE.NearestFilter,
					magFilter: THREE.NearestFilter,
					depthBuffer: false,
				}),
			);
		}
		this.readBuffer = new Float32Array(w * h * 4);

		const raw = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, vertexShader = quadVertex) =>
			new THREE.RawShaderMaterial({
				glslVersion: THREE.GLSL3,
				vertexShader,
				fragmentShader,
				uniforms,
				depthTest: false,
				depthWrite: false,
				blending: THREE.NoBlending,
			});
		const additive = (m: THREE.RawShaderMaterial) => {
			m.blending = THREE.CustomBlending;
			m.blendEquation = THREE.AddEquation;
			m.blendSrc = THREE.OneFactor;
			m.blendDst = THREE.OneFactor;
			return m;
		};
		const grid = new THREE.Vector2(this.gridW, this.gridH);
		this.initMat = raw(initFragment, {
			uBase: { value: 0.5 },
			uAmp: { value: 0.1 },
			uFine: { value: 0.09 },
			uDx: { value: this.dx },
			uSeed: { value: 1 },
		});
		this.loadMat = raw(loadFragment, {
			uSrc: { value: this.a.texture },
			uOrigin: { value: new THREE.Vector2() },
			uGrid: { value: grid },
		});
		this.storeMat = raw(storeFragment, { uSrc: { value: null }, uOrigin: { value: new THREE.Vector2() } });
		this.stampUniforms = {
			uP0: { value: new THREE.Vector2() },
			uP1: { value: new THREE.Vector2() },
			uR: { value: 4 },
			uMode: { value: 0 },
			uHalf: { value: 0 },
			uDir: { value: new THREE.Vector2(1, 0) },
			uRemove: { value: 0.5 },
			uSpread: { value: 4 },
			uJitter: { value: 0.2 },
			uFling: { value: 0 },
			uKeep: { value: 0 },
			uRim: { value: 0.8 },
			uRagged: { value: 0.14 },
			uStreak: { value: 0 },
			uProfile: { value: 0 },
			uStroke: { value: 0 },
			uSeed: { value: 0 },
			uDx: { value: this.dx },
			uGrid: { value: grid },
			uOrigin: { value: new THREE.Vector2() },
			uOut: { value: new THREE.Vector2(SMALL, SMALL) },
			uH: { value: null },
			uM: { value: null },
			uBoxMin: { value: new THREE.Vector2() },
			uBoxW: { value: 1 },
		};
		this.sprinkleUniforms = {
			uP0: { value: new THREE.Vector2() },
			uP1: { value: new THREE.Vector2() },
			uSigma: { value: 1 },
			uGrainMass: { value: this.grainUnits / Q },
			uSeed: { value: 0 },
			uDx: { value: this.dx },
			uGrid: { value: grid },
			uOrigin: { value: new THREE.Vector2() },
			uOut: { value: new THREE.Vector2(SMALL, SMALL) },
		};
		this.amountMat = raw(amountFragment, this.stampUniforms);
		this.removeMat = additive(raw(removeFragment, this.stampUniforms));
		this.depositMat = additive(raw(depositFragment, this.stampUniforms, depositVertex));
		this.sprinkleMat = additive(raw(depositFragment, this.sprinkleUniforms, sprinkleVertex));
		this.copyMat = raw(copyFragment, { uSrc: { value: this.b.texture } });
		this.slumpMat = raw(slumpFragment, {
			uH: { value: this.a.texture },
			uGrid: { value: grid },
			uT: { value: 0 },
		});
		this.reduceMat = raw(reduceFragment, {
			uSrc: { value: this.a.texture },
			uSrcSize: { value: new THREE.Vector2() },
		});

		this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.initMat);
		this.quad.frustumCulled = false;
		this.quadScene.add(this.quad);
		// No attributes: the point vertex shaders work from gl_VertexID; drawRange sets the count.
		this.points = new THREE.Points(this.pointGeometry, this.depositMat);
		this.points.frustumCulled = false;
		this.pointScene.add(this.points);

		this.reset(1);
	}

	/** The current height field (millimetres of sand per cell). */
	get texture(): THREE.Texture {
		return this.a.texture;
	}

	/**
	 * Sand sprinkled since the reset, in the units of `mass()` (cell heights summed, mm). Exact: the total after any
	 * strokes is the total after the reset plus this.
	 */
	get sprinkled(): number {
		return this.sprinkledUnits / Q;
	}

	/**
	 * A fresh, even layer at time 0; forgets strokes in progress and the log. From here the same events give the
	 * same sand: the log of one session fed into a reset simulation replays it exactly (same machine and GPU).
	 */
	reset(seed: number) {
		this.initMat.uniforms.uSeed.value = seed >>> 0;
		this.pass(this.initMat, this.a);
		this.queue = [];
		this.strokes.clear();
		this.pending.length = 0;
		this.log.length = 0;
		this.time = 0;
		this.stepIndex = 0;
		this.stampCount = 0;
		this.sprinkledUnits = 0;
	}

	/** Add events. Times at or before the last simulated step move to just after it, as they would be consumed. */
	feed(events: readonly StrokeEvent[]) {
		for (const e of events) this.queue.push({ ...e, t: Math.max(e.t, this.time + 1e-9) });
		this.queue.sort((p, q) => p.t - q.t);
	}

	/** Run steps until `t`; at most `maxSteps` (the rest is dropped: the clock is moved on). Returns steps run. */
	advanceTo(t: number, maxSteps = Infinity) {
		let n = 0;
		while (this.time + STEP <= t + 1e-9 && n < maxSteps) {
			this.step();
			n++;
		}
		return n;
	}

	/** True while strokes are in progress or waiting. */
	get busy() {
		return this.queue.length > 0 || this.strokes.size > 0;
	}

	/** Smoothed direction of motion of a stroke in progress (unit vector), or null before it has moved. */
	strokeDirection(stroke: number): { x: number; y: number } | null {
		const s = this.strokes.get(stroke);
		return s && (s.dirX || s.dirY) ? { x: s.dirX, y: s.dirY } : null;
	}

	step() {
		const t1 = (this.stepIndex + 1) * STEP;
		let consumed = 0;
		for (const e of this.queue) {
			if (e.t > t1) break;
			consumed++;
			this.log.push(e);
			// Contacts stay on the plate whatever an event says (the reach of a stamp and the mirroring of sand off
			// the frame assume it: a sprinkle centred just off the plate lost mirrored grains outside its window).
			const ex = Math.min(Math.max(e.x, 0), PLATE_W);
			const ey = Math.min(Math.max(e.y, 0), PLATE_H);
			let s = this.strokes.get(e.stroke);
			if (e.phase === "down" || !s) {
				s = {
					gesture: e.gesture,
					id: e.stroke,
					px: ex,
					py: ey,
					sx: ex,
					sy: ey,
					carry: 0,
					width: e.width,
					pressure: e.pressure,
					speed: 0,
					dirX: 0,
					dirY: 0,
					grains: 0,
					points: [],
					ended: false,
					started: false,
				};
				this.strokes.set(e.stroke, s);
			} else {
				s.points.push({ x: ex, y: ey, width: e.width, pressure: e.pressure });
			}
			if (e.phase === "up") s.ended = true;
		}
		if (consumed) this.queue.splice(0, consumed);

		for (const [id, s] of this.strokes) {
			if (s.gesture === "sprinkle") {
				this.sprinkleStep(s);
				if (s.ended) this.strokes.delete(id);
				continue;
			}
			if (!s.started) {
				s.started = true;
				// Touching down with a fingertip presses a small round dimple; a flat hand or its side does not.
				if (s.gesture === "fingertip") this.addCut(s, s.sx, s.sy, s.sx, s.sy, s.width, s.pressure, true);
			}
			let length = 0;
			let x = s.px;
			let y = s.py;
			for (const p of s.points) {
				length += Math.hypot(p.x - x, p.y - y);
				x = p.x;
				y = p.y;
			}
			// Speed smoothed over about 40 ms: pointer events and steps do not line up, raw speed would jitter.
			s.speed += (length / STEP - s.speed) * (1 - Math.exp(-STEP / 0.04));
			for (const p of s.points) this.walk(s, p.x, p.y, p.width, p.pressure);
			s.points.length = 0;
			if (s.ended) {
				if (s.carry > 0) this.addCut(s, s.sx, s.sy, s.px, s.py, s.width, s.pressure, false);
				this.strokes.delete(id);
			}
		}

		const win = this.runStamps();
		if (win) this.finish(win);
		const iterations = Math.max(0, Math.round(this.settings.slumpIterations / 2) * 2);
		if (iterations > 0) {
			this.slumpMat.uniforms.uT.value = Math.tan((this.settings.repose * Math.PI) / 180) * this.dx;
			for (let i = 0; i < iterations; i++) {
				const [src, dst] = i % 2 === 0 ? [this.a, this.b] : [this.b, this.a];
				this.slumpMat.uniforms.uH.value = src.texture;
				this.pass(this.slumpMat, dst);
			}
		}
		this.stepIndex++;
		this.time = t1;
	}

	/** A sprinkle in one step: grains owed for the step's time, falling along the path the pinch moved. */
	private sprinkleStep(s: ActiveStroke) {
		const x0 = s.px;
		const y0 = s.py;
		for (const p of s.points) {
			s.px = p.x;
			s.py = p.y;
			s.width = p.width;
			s.pressure = p.pressure;
		}
		s.points.length = 0;
		s.grains += (SPRINKLE_RATE * clamp01(s.pressure) * STEP) / GRAIN_VOLUME;
		const n = Math.floor(s.grains);
		s.grains -= n;
		if (n > 0) this.addSprinkle(x0, y0, s.px, s.py, s.width, n);
	}

	/** Follow the path to (x, y), stamping every `spacing` millimetres. */
	private walk(s: ActiveStroke, x: number, y: number, width: number, pressure: number) {
		const spacing = this.spacing(s.gesture, width);
		let fx = s.px;
		let fy = s.py;
		let remaining = Math.hypot(x - fx, y - fy);
		if (remaining > 1e-9) {
			// Direction smoothed over about 5 mm of path, so a blade does not swivel with every wobble of the pointer.
			const ux = (x - fx) / remaining;
			const uy = (y - fy) / remaining;
			if (!s.dirX && !s.dirY) {
				s.dirX = ux;
				s.dirY = uy;
			} else {
				const k = 1 - Math.exp(-remaining / 5);
				const dx = s.dirX + (ux - s.dirX) * k;
				const dy = s.dirY + (uy - s.dirY) * k;
				const len = Math.hypot(dx, dy);
				if (len > 1e-6) {
					s.dirX = dx / len;
					s.dirY = dy / len;
				}
			}
		}
		while (s.carry + remaining >= spacing) {
			const need = spacing - s.carry;
			const t = need / remaining;
			const nx = fx + (x - fx) * t;
			const ny = fy + (y - fy) * t;
			this.addCut(s, s.sx, s.sy, nx, ny, width, pressure, false);
			s.sx = nx;
			s.sy = ny;
			s.carry = 0;
			remaining -= need;
			fx = nx;
			fy = ny;
		}
		s.carry += remaining;
		s.px = x;
		s.py = y;
		s.width = width;
		s.pressure = pressure;
	}

	private spacing(gesture: Gesture, width: number) {
		if (gesture === "side") return Math.max(BLADE_R * 0.5, this.dx * 0.75);
		// A palm stamps often, so the bands of sand it leaves in front overlap (sparser stamps left rings).
		if (gesture === "palm") return Math.max(width / 16, this.dx * 0.75);
		return Math.max(width * 0.125, this.dx * 0.75);
	}

	private cellX(v: number) {
		return Math.min(Math.max(Math.floor(v / this.dx), 0), this.gridW - 1);
	}

	private cellY(v: number) {
		return Math.min(Math.max(Math.floor(v / this.dx), 0), this.gridH - 1);
	}

	/** Queue one cutting stamp from (x0, y0) to (x1, y1); the GPU work happens in runStamps. */
	private addCut(
		s: ActiveStroke,
		x0: number,
		y0: number,
		x1: number,
		y1: number,
		width: number,
		pressure: number,
		press: boolean,
	) {
		const seed = this.stampCount++;
		const spacing = this.spacing(s.gesture, width);
		// Slow is clean and deep, fast is shallower and scattered.
		const fast = smoothstep(60, 600, s.speed);
		const firm = mix(0.55, 1, clamp01(pressure));
		const st: Stamp = {
			kind: "cut",
			x0,
			y0,
			x1,
			y1,
			r: 0,
			mode: s.gesture === "fingertip" ? 0 : s.gesture === "palm" ? 1 : 2,
			half: 0,
			dirX: s.dirX || s.dirY ? s.dirX : 1,
			dirY: s.dirY,
			remove: 0,
			spread: 0,
			jitter: 0,
			fling: 0,
			keep: 0,
			rim: 0.8,
			ragged: 0.14,
			streak: 0,
			profile: 0,
			stroke: s.id >>> 0,
			seed,
			grains: 0,
			sx0: 0,
			sx1: 0,
			sy0: 0,
			sy1: 0,
			ex0: 0,
			ex1: 0,
			ey0: 0,
			ey1: 0,
		};
		if (s.gesture === "fingertip") {
			// The contact is not a perfect disc: its width breathes a little along the path (fixed by the stamp
			// count, so a replay breathes the same way).
			const wobble = 1 + 0.05 * Math.sin(seed * 0.071) + 0.03 * Math.sin(seed * 0.23 + 1.3);
			st.r = (width / 2) * wobble;
			const clean = mix(0.99, 0.65, fast) * firm;
			// A cell on the centre line is covered by about 2r / spacing stamps; together they clear `clean`.
			const coverage = (2 * st.r) / spacing;
			st.remove = press ? clean * 0.9 : 1 - Math.pow(1 - clean, 1 / coverage);
			st.spread = st.r * mix(0.85, 1.4, fast);
			st.jitter = mix(0.15, 0.7, fast);
			st.fling = mix(0, 0.1, fast);
			st.keep = mix(0.03, 0.22, fast);
		} else if (s.gesture === "palm") {
			// A flat hand: a disc that pushes what is under it forward to just beyond its front edge (a bow wave that
			// rides along and spills round the sides), a soft rim, faint streaks of the skin. It thins the sand a lot
			// but does not clear to the glass.
			st.r = width / 2;
			st.rim = 0.45;
			const clean = mix(0.95, 0.7, fast) * firm;
			// A cell is under about 2r / spacing stamps, but under the soft rim for many of them: count those as
			// half, so together they clear about `clean`.
			const coverage = (2 * st.r * (1 + st.rim) * 0.5) / spacing;
			st.remove = 1 - Math.pow(1 - clean, 1 / coverage);
			// The band in front is wider than the spacing, so the bands of successive stamps overlap evenly.
			st.spread = spacing * mix(1.6, 2.4, fast);
			st.jitter = 1;
			st.fling = mix(0, 0.04, fast);
			st.keep = 0;
			st.ragged = 0.2;
			st.streak = 0.35;
			st.profile = 1;
		} else {
			// The side of the hand: a blade across the path. Everything its face sweeps goes ahead of it, all at once,
			// into a narrow band (a wall that rides along and grows); its ends let some sand round them. Hard rim:
			// sharp edges. (A share per stamp, as for the fingertip, left part of the wall behind at every stamp.)
			st.r = BLADE_R;
			st.half = width / 2;
			const clean = mix(0.995, 0.9, fast) * firm;
			// frac = remove x (0.7 .. 1.3), clamped to 1: at least `clean` in the face's path.
			st.remove = clean / 0.7;
			// The band ahead is spread + the height carried wide, capped at 3.5 spreads (the reach).
			st.spread = mix(2.2, 3.5, fast);
			st.jitter = 0.5;
			st.keep = mix(0.005, 0.03, fast);
			st.rim = 0.75;
			st.ragged = 0.05;
			st.profile = 1;
		}

		if (st.mode === 1) {
			// Palm: the disc at the end point; sand lands beyond its edge.
			const reach = st.r + 3.5 * st.spread + 0.5 * st.spread * st.jitter + 2 * this.dx;
			st.sx0 = this.cellX(x1 - st.r);
			st.sx1 = this.cellX(x1 + st.r);
			st.sy0 = this.cellY(y1 - st.r);
			st.sy1 = this.cellY(y1 + st.r);
			st.ex0 = this.cellX(x1 - reach);
			st.ex1 = this.cellX(x1 + reach);
			st.ey0 = this.cellY(y1 - reach);
			st.ey1 = this.cellY(y1 + reach);
		} else if (st.mode === 2) {
			// Bounding box of the swept, rounded box.
			const mx = (x0 + x1) / 2;
			const my = (y0 + y1) / 2;
			const hl = 0.5 * Math.abs((x1 - x0) * st.dirX + (y1 - y0) * st.dirY);
			const ex = Math.abs(st.dirX) * hl + Math.abs(st.dirY) * st.half + st.r;
			const ey = Math.abs(st.dirY) * hl + Math.abs(st.dirX) * st.half + st.r;
			const reach = 3.5 * st.spread + 0.5 * st.spread * st.jitter + 2 * this.dx;
			st.sx0 = this.cellX(mx - ex);
			st.sx1 = this.cellX(mx + ex);
			st.sy0 = this.cellY(my - ey);
			st.sy1 = this.cellY(my + ey);
			st.ex0 = this.cellX(mx - ex - reach);
			st.ex1 = this.cellX(mx + ex + reach);
			st.ey0 = this.cellY(my - ey - reach);
			st.ey1 = this.cellY(my + ey + reach);
		} else {
			const minX = Math.min(x0, x1);
			const maxX = Math.max(x0, x1);
			const minY = Math.min(y0, y1);
			const maxY = Math.max(y0, y1);
			// As far as stampTarget can send sand (radius + 3.5 spreads + tangential jitter), and one cell for the
			// bilinear split.
			const reach = st.r + 3.5 * st.spread + 0.5 * st.spread * st.jitter + 2 * this.dx;
			st.sx0 = this.cellX(minX - st.r);
			st.sx1 = this.cellX(maxX + st.r);
			st.sy0 = this.cellY(minY - st.r);
			st.sy1 = this.cellY(maxY + st.r);
			st.ex0 = this.cellX(minX - reach);
			st.ex1 = this.cellX(maxX + reach);
			st.ey0 = this.cellY(minY - reach);
			st.ey1 = this.cellY(maxY + reach);
		}
		this.pending.push(st);
	}

	/** Queue `grains` sprinkled grains falling around the segment (x0, y0) to (x1, y1). */
	private addSprinkle(x0: number, y0: number, x1: number, y1: number, width: number, grains: number) {
		const sigma = width / 4;
		const reach = 3 * sigma + 2 * this.dx;
		this.sprinkledUnits += grains * this.grainUnits;
		this.pending.push({
			kind: "sprinkle",
			x0,
			y0,
			x1,
			y1,
			r: sigma,
			mode: 0,
			half: 0,
			dirX: 1,
			dirY: 0,
			remove: 0,
			spread: 0,
			jitter: 0,
			fling: 0,
			keep: 0,
			rim: 0,
			ragged: 0,
			streak: 0,
			profile: 0,
			stroke: 0,
			seed: this.stampCount++,
			grains,
			sx0: 0,
			sx1: 0,
			sy0: 0,
			sy1: 0,
			ex0: this.cellX(Math.min(x0, x1) - reach),
			ex1: this.cellX(Math.max(x0, x1) + reach),
			ey0: this.cellY(Math.min(y0, y1) - reach),
			ey1: this.cellY(Math.max(y0, y1) + reach),
		});
	}

	/**
	 * Run the queued stamps in work windows. Stamps go in order; a window grows to hold the next stamp's reach while
	 * that stays inside its texture, otherwise it is stored and a new one loaded. The last window is returned to be
	 * finished. A stamp larger than the big window runs on the field itself.
	 */
	private runStamps(): Window | null {
		let win: Window | null = null;
		for (const st of this.pending) {
			const need = Math.max(st.ex1 - st.ex0 + 1, st.ey1 - st.ey0 + 1);
			if (
				win &&
				!win.full &&
				(st.ex0 < win.ox ||
					st.ey0 < win.oy ||
					st.ex1 >= win.ox + win.targets.size ||
					st.ey1 >= win.oy + win.targets.size)
			) {
				this.finish(win);
				win = null;
			}
			if (!win) {
				win = this.open(st, need);
			} else {
				win.x0 = Math.min(win.x0, st.ex0);
				win.y0 = Math.min(win.y0, st.ey0);
				win.x1 = Math.max(win.x1, st.ex1);
				win.y1 = Math.max(win.y1, st.ey1);
			}
			if (st.kind === "cut") this.cut(st, win);
			else this.sprinkle(st, win);
		}
		this.pending.length = 0;
		return win;
	}

	/** A window for a stamp that needs `need` cells square: small, big, or the field itself. */
	private open(st: Stamp, need: number): Window {
		if (need > BIG) {
			this.mFull ??= redTarget(this.gridW, this.gridH);
			return {
				x0: 0,
				y0: 0,
				x1: this.gridW - 1,
				y1: this.gridH - 1,
				ox: 0,
				oy: 0,
				targets: { h: this.a, m: this.mFull, size: 0 },
				full: true,
			};
		}
		let targets = this.small;
		if (need > SMALL) {
			this.big ??= { h: redTarget(BIG, BIG), m: redTarget(BIG, BIG), size: BIG };
			targets = this.big;
		}
		const size = targets.size;
		// The texture is centred on the first stamp's reach, so the window can grow in every direction.
		const centre = (lo: number, hi: number, gridSize: number) =>
			Math.min(Math.max(Math.floor((lo + hi + 1 - size) / 2), 0), Math.max(gridSize - size, 0));
		const win: Window = {
			x0: st.ex0,
			y0: st.ey0,
			x1: st.ex1,
			y1: st.ey1,
			ox: centre(st.ex0, st.ex1, this.gridW),
			oy: centre(st.ey0, st.ey1, this.gridH),
			targets,
			full: false,
		};
		const u = this.loadMat.uniforms;
		u.uSrc.value = this.a.texture;
		u.uOrigin.value.set(win.ox, win.oy);
		this.pass(this.loadMat, targets.h);
		return win;
	}

	/** Write the window back into the field, inside its cells only (nothing to do for the field itself). */
	private finish(win: Window) {
		if (win.full) return;
		const u = this.storeMat.uniforms;
		u.uSrc.value = win.targets.h.texture;
		u.uOrigin.value.set(win.ox, win.oy);
		this.a.scissor.set(win.x0, win.y0, win.x1 - win.x0 + 1, win.y1 - win.y0 + 1);
		this.a.scissorTest = true;
		this.pass(this.storeMat, this.a);
		this.a.scissorTest = false;
	}

	private outSize(win: Window): [number, number] {
		return win.full ? [this.gridW, this.gridH] : [win.targets.size, win.targets.size];
	}

	/** amount -> removal -> deposit, in place in the window, each pass scissored to the stamp. */
	private cut(st: Stamp, win: Window) {
		const u = this.stampUniforms;
		u.uP0.value.set(st.x0, st.y0);
		u.uP1.value.set(st.x1, st.y1);
		u.uR.value = st.r;
		u.uMode.value = st.mode;
		u.uHalf.value = st.half;
		u.uDir.value.set(st.dirX, st.dirY);
		u.uRemove.value = st.remove;
		u.uSpread.value = st.spread;
		u.uJitter.value = st.jitter;
		u.uFling.value = st.fling;
		u.uKeep.value = st.keep;
		u.uRim.value = st.rim;
		u.uRagged.value = st.ragged;
		u.uStreak.value = st.streak;
		u.uProfile.value = st.profile;
		u.uStroke.value = st.stroke;
		u.uSeed.value = st.seed >>> 0;
		u.uOrigin.value.set(win.ox, win.oy);
		u.uOut.value.set(...this.outSize(win));
		u.uBoxMin.value.set(st.sx0, st.sy0);
		u.uBoxW.value = st.sx1 - st.sx0 + 1;
		u.uH.value = win.targets.h.texture;
		u.uM.value = win.targets.m.texture;

		const { h, m } = win.targets;
		const box = [st.sx0 - win.ox, st.sy0 - win.oy, st.sx1 - st.sx0 + 1, st.sy1 - st.sy0 + 1] as const;
		m.scissor.set(...box);
		m.scissorTest = true;
		this.pass(this.amountMat, m);
		m.scissorTest = false;
		h.scissor.set(...box);
		h.scissorTest = true;
		this.pass(this.removeMat, h);
		h.scissorTest = false;
		this.points.material = this.depositMat;
		this.pointGeometry.setDrawRange(0, box[2] * box[3]);
		this.renderer.setRenderTarget(h);
		this.renderer.render(this.pointScene, this.camera);
	}

	/** Sprinkled grains added to the window. */
	private sprinkle(st: Stamp, win: Window) {
		const u = this.sprinkleUniforms;
		u.uP0.value.set(st.x0, st.y0);
		u.uP1.value.set(st.x1, st.y1);
		u.uSigma.value = st.r;
		u.uSeed.value = st.seed >>> 0;
		u.uOrigin.value.set(win.ox, win.oy);
		u.uOut.value.set(...this.outSize(win));
		this.points.material = this.sprinkleMat;
		this.pointGeometry.setDrawRange(0, st.grains);
		this.renderer.setRenderTarget(win.targets.h);
		this.renderer.render(this.pointScene, this.camera);
	}

	private pass(material: THREE.Material, target: THREE.WebGLRenderTarget) {
		this.quad.material = material;
		this.renderer.setRenderTarget(target);
		this.renderer.render(this.quadScene, this.camera);
	}

	/** Total sand (sum of all cells, mm), by a 4x4 reduction on the GPU and a double-precision sum of the last level. */
	mass(): number {
		let src: THREE.WebGLRenderTarget = this.a;
		let w = this.gridW;
		let h = this.gridH;
		for (const target of this.reduceTargets) {
			this.reduceMat.uniforms.uSrc.value = src.texture;
			this.reduceMat.uniforms.uSrcSize.value.set(w, h);
			this.pass(this.reduceMat, target);
			src = target;
			w = target.width;
			h = target.height;
		}
		this.renderer.readRenderTargetPixels(src, 0, 0, w, h, this.readBuffer);
		this.renderer.setRenderTarget(null);
		let sum = 0;
		for (let i = 0; i < w * h; i++) sum += this.readBuffer[i * 4];
		return sum;
	}

	/** Total sand from a full read-back of the field (copied to RGBA32F), summed in double precision. Slow; tests only. */
	massExact(): number {
		const rgba = new THREE.WebGLRenderTarget(this.gridW, this.gridH, {
			type: THREE.FloatType,
			format: THREE.RGBAFormat,
			minFilter: THREE.NearestFilter,
			magFilter: THREE.NearestFilter,
			depthBuffer: false,
		});
		this.copyMat.uniforms.uSrc.value = this.a.texture;
		this.pass(this.copyMat, rgba);
		const buffer = new Float32Array(this.gridW * this.gridH * 4);
		this.renderer.readRenderTargetPixels(rgba, 0, 0, this.gridW, this.gridH, buffer);
		this.renderer.setRenderTarget(null);
		rgba.dispose();
		let sum = 0;
		let weighted = 0;
		let offGrid = 0;
		let min = Infinity;
		let max = -Infinity;
		for (let i = 0; i < this.gridW * this.gridH; i++) {
			const v = buffer[i * 4];
			sum += v;
			weighted += v * ((i * 2654435761) % 1009);
			if (!Number.isInteger(v * Q)) offGrid++;
			if (v < min) min = v;
			if (v > max) max = v;
		}
		this.lastRange = { min, max, checksum: weighted, offGrid };
		return sum;
	}

	/**
	 * From the last `massExact`: smallest and largest cell, a position-weighted checksum, and how many cells are not a
	 * whole multiple of the fixed-point step (should be 0).
	 */
	lastRange = { min: 0, max: 0, checksum: 0, offGrid: 0 };

	dispose() {
		const targets = [this.a, this.b, this.small.h, this.small.m, ...this.reduceTargets];
		if (this.big) targets.push(this.big.h, this.big.m);
		if (this.mFull) targets.push(this.mFull);
		for (const t of targets) t.dispose();
		for (const m of [
			this.initMat,
			this.loadMat,
			this.storeMat,
			this.amountMat,
			this.removeMat,
			this.depositMat,
			this.sprinkleMat,
			this.copyMat,
			this.slumpMat,
			this.reduceMat,
		])
			m.dispose();
		this.quad.geometry.dispose();
		this.pointGeometry.dispose();
	}
}
