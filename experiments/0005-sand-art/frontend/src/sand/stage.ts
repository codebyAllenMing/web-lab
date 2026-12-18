import * as THREE from "three";
import { reachAngle, SHOULDER, type HandPose } from "@/sand/hand";
import { GestureInput } from "@/sand/input";
import { Lightbox, plateRect, type PlateRect } from "@/sand/lightbox";
import { SandSim, STEP } from "@/sand/sim";
import { PLATE_H, PLATE_W, type Gesture, type StrokeEvent } from "@/sand/strokes";

export interface StageOptions {
	grid: number;
	dpr: number;
}

export interface FrameStats {
	/** Average interval between animation frames, ms. */
	frameMs: number;
	/** Average CPU time spent in a frame (simulation submit + draw submit), ms. */
	cpuMs: number;
	stepsPerFrame: number;
}

/** Frames run before a benchmark starts timing (the GPU clocks up under load). */
const WARMUP = 60;

/** Steps run in one frame at most; beyond that the clock is moved on instead of catching up. */
const MAX_STEPS_PER_FRAME = 8;

/**
 * Owns the renderer, the simulation, the lightbox, the clock and the pointer input. Pointer handlers only turn
 * pointer events into StrokeEvents (data) for the simulation.
 */
export class Stage {
	readonly renderer: THREE.WebGLRenderer;
	readonly lightbox = new Lightbox();
	sim: SandSim;
	readonly input: GestureInput;
	/** Draw the hand's silhouette where the pointer is. */
	showHand = true;
	/** A pose set from outside (a script, later the performance): drawn instead of the pointer's hand. */
	handPose: HandPose | null = null;
	paused = false;
	readonly stats: FrameStats = { frameMs: 0, cpuMs: 0, stepsPerFrame: 0 };

	private readonly canvas: HTMLCanvasElement;
	private dpr: number;
	private rect: PlateRect = { x: 0, y: 0, w: 1, h: 1 };
	private cssW = 1;
	private cssH = 1;
	private origin = performance.now();
	private raf = 0;
	private lastFrame = 0;
	private nextStroke = 1_000_000;
	private handAngle = Math.PI / 2;
	private handThumb = 1;
	private bladeDir = { x: 1, y: 0 };
	private readonly disposers: (() => void)[] = [];
	private seed = 1;

	constructor(canvas: HTMLCanvasElement, options: StageOptions) {
		this.canvas = canvas;
		this.dpr = options.dpr;
		this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
		this.renderer.autoClear = false;
		this.renderer.setPixelRatio(this.dpr);
		this.sim = new SandSim(this.renderer, options.grid);
		this.resize();

		const onResize = () => this.resize();
		window.addEventListener("resize", onResize);
		this.disposers.push(() => window.removeEventListener("resize", onResize));
		this.input = new GestureInput(
			canvas,
			(cx, cy) => this.toPlate(cx, cy),
			() => this.clock(),
			(events) => this.sim.feed(events),
		);
		this.disposers.push(() => this.input.dispose());
		this.raf = requestAnimationFrame(this.frame);
	}

	get gridSize() {
		return this.sim.gridW;
	}

	/** Plate rectangle in CSS pixels, origin top-left. */
	get plate(): PlateRect {
		return this.rect;
	}

	get pixelRatio() {
		return this.dpr;
	}

	/** Simulation clock for live input, seconds. */
	clock() {
		return this.paused ? this.sim.time : (performance.now() - this.origin) / 1000;
	}

	setGrid(longSide: number) {
		if (longSide === this.sim.gridW) return;
		const settings = { ...this.sim.settings };
		this.sim.dispose();
		this.sim = new SandSim(this.renderer, longSide);
		this.sim.settings = settings;
		this.sim.reset(this.seed);
		this.restartClock();
	}

	setDpr(dpr: number) {
		this.dpr = dpr;
		this.renderer.setPixelRatio(dpr);
		this.resize();
	}

	reset(seed = this.seed) {
		this.seed = seed;
		this.input.clear();
		this.sim.reset(seed);
		this.restartClock();
	}

	/** The live clock continues from the simulation's time (after a pause, a reset or a new grid). */
	restartClock() {
		this.origin = performance.now() - this.sim.time * 1000;
	}

	setPaused(paused: boolean) {
		this.paused = paused;
		if (!paused) this.restartClock();
	}

	draw() {
		this.lightbox.render(
			this.renderer,
			this.sim.texture,
			this.sim.gridW,
			this.sim.gridH,
			this.sim.dx,
			this.rect,
			this.cssH,
			this.dpr,
		);
	}

	private resize() {
		this.cssW = window.innerWidth;
		this.cssH = window.innerHeight;
		this.renderer.setSize(this.cssW, this.cssH);
		this.rect = plateRect(this.cssW, this.cssH);
	}

	private readonly frame = (now: number) => {
		this.raf = requestAnimationFrame(this.frame);
		const start = performance.now();
		let steps = 0;
		this.input.update();
		this.updateHand();
		if (!this.paused) {
			const t = this.clock();
			steps = this.sim.advanceTo(t, MAX_STEPS_PER_FRAME);
			// Too far behind (a hidden tab, a long stall): move the clock on rather than run a burst of steps.
			if (t - this.sim.time > STEP * 2) this.restartClock();
		}
		this.draw();
		const cpu = performance.now() - start;
		if (this.lastFrame) {
			const a = 0.05;
			this.stats.frameMs += (now - this.lastFrame - this.stats.frameMs) * a;
			this.stats.cpuMs += (cpu - this.stats.cpuMs) * a;
			this.stats.stepsPerFrame += (steps - this.stats.stepsPerFrame) * a;
		}
		this.lastFrame = now;
	};

	/** CSS pixel position to plate millimetres (y up). */
	toPlate(clientX: number, clientY: number) {
		const box = this.canvas.getBoundingClientRect();
		const x = ((clientX - box.left - this.rect.x) / this.rect.w) * PLATE_W;
		const y = (1 - (clientY - box.top - this.rect.y) / this.rect.h) * PLATE_H;
		return { x, y, inside: x >= 0 && y >= 0 && x <= PLATE_W && y <= PLATE_H };
	}

	/** The hand's pose from the input, eased a little (it is only a picture; the simulation never sees it). */
	private updateHand() {
		if (this.handPose) {
			this.lightbox.hand = this.handPose;
			return;
		}
		const h = this.input.hand;
		if (!h.visible || !this.showHand) {
			this.lightbox.hand = null;
			return;
		}
		let target = reachAngle(h.x, h.y);
		let thumb = this.handThumb;
		if (h.gesture === "side") {
			// The blade lies across the motion; the hand points along it, away from the shoulder.
			const d = (h.stroke && this.sim.strokeDirection(h.stroke)) || this.bladeDir;
			this.bladeDir = d;
			let ax = -d.y;
			let ay = d.x;
			if (ax * (h.x - SHOULDER.x) + ay * (h.y - SHOULDER.y) < 0) {
				ax = -ax;
				ay = -ay;
			}
			target = Math.atan2(ay, ax);
			// The palm (and thumb) faces the way the blade pushes: local +x is the fingers turned clockwise.
			thumb = d.x * Math.sin(target) - d.y * Math.cos(target) > 0 ? 1 : -1;
		}
		const wasSide = this.lightbox.hand?.gesture === "side";
		let a = this.handAngle;
		if (!this.lightbox.hand || wasSide !== (h.gesture === "side")) a = target;
		else {
			let delta = target - a;
			delta = Math.atan2(Math.sin(delta), Math.cos(delta));
			a += delta * 0.35;
		}
		this.handAngle = a;
		this.handThumb = thumb;
		this.lightbox.hand = {
			gesture: h.gesture,
			x: h.x,
			y: h.y,
			width: h.width,
			angle: a,
			thumb,
			down: h.down,
		};
	}

	/**
	 * GPU cost, measured back to back: each frame advances the simulation by 1/60 s (two steps, with a stroke
	 * running through it when `stroke` is set), draws, and reads one pixel back so the GPU has finished.
	 */
	bench(frames: number, stroke: boolean, gesture: Gesture = "fingertip") {
		const wasPaused = this.paused;
		this.paused = true;
		const gl = this.renderer.getContext();
		const pixel = new Uint8Array(4);
		const times: number[] = [];
		const id = this.nextStroke++;
		const speed = 250; // mm/s
		let x = 60;
		let y = 60;
		let dir = 1;
		if (stroke) this.sim.feed([this.benchEvent(id, "down", this.sim.time, x, y, gesture)]);
		for (let i = 0; i < frames + WARMUP; i++) {
			const t0 = performance.now();
			if (stroke) {
				const events: StrokeEvent[] = [];
				for (let k = 1; k <= 4; k++) {
					x += (dir * speed) / 240;
					if (x > PLATE_W - 60 || x < 60) {
						dir = -dir;
						y += 12;
						if (y > PLATE_H - 40) y = 40;
					}
					events.push(this.benchEvent(id, "move", this.sim.time + (k * STEP) / 2, x, y, gesture));
				}
				this.sim.feed(events);
			}
			this.sim.advanceTo(this.sim.time + 2 * STEP);
			this.draw();
			gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
			if (i >= WARMUP) times.push(performance.now() - t0);
		}
		if (stroke) this.sim.feed([this.benchEvent(id, "up", this.sim.time, x, y, gesture)]);
		this.sim.advanceTo(this.sim.time + 2 * STEP);
		this.paused = wasPaused;
		if (!wasPaused) this.restartClock();
		times.sort((p, q) => p - q);
		const mean = times.reduce((s, v) => s + v, 0) / times.length;
		const at = (q: number) => times[Math.min(times.length - 1, Math.floor(q * times.length))];
		return { mean, median: at(0.5), p95: at(0.95), max: times[times.length - 1] };
	}

	/**
	 * Throughput of one kind of GPU work: `n` units submitted back to back and one read-back at the end, so the
	 * per-unit time excludes the cost of waiting for the GPU after every unit. "step": one idle simulation step
	 * (its slump passes); "draw": one lightbox draw; "stroke": one step of a stroke at 250 mm/s (stamps + slump),
	 * made with `gesture`.
	 */
	throughput(kind: "step" | "draw" | "stroke", n: number, gesture: Gesture = "fingertip") {
		const wasPaused = this.paused;
		this.paused = true;
		const gl = this.renderer.getContext();
		const pixel = new Uint8Array(4);
		const id = this.nextStroke++;
		let x = 60;
		let dir = 1;
		const unit = () => {
			if (kind === "draw") return this.draw();
			if (kind === "stroke") {
				x += (dir * 250) / 120;
				if (x > PLATE_W - 60 || x < 60) dir = -dir;
				this.sim.feed([this.benchEvent(id, "move", this.sim.time + STEP / 2, x, 125, gesture)]);
			}
			this.sim.step();
		};
		if (kind === "stroke") this.sim.feed([this.benchEvent(id, "down", this.sim.time, x, 125, gesture)]);
		for (let i = 0; i < 30; i++) unit();
		gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
		const t0 = performance.now();
		for (let i = 0; i < n; i++) unit();
		const cpu = (performance.now() - t0) / n;
		gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
		const ms = (performance.now() - t0) / n;
		this.lastThroughputCpu = cpu;
		if (kind === "stroke") this.sim.feed([this.benchEvent(id, "up", this.sim.time, x, 125, gesture)]);
		this.sim.advanceTo(this.sim.time + STEP);
		this.paused = wasPaused;
		if (!wasPaused) this.restartClock();
		return ms;
	}

	/** CPU (submit) time per unit of the last `throughput` call, ms. */
	lastThroughputCpu = 0;

	private benchEvent(
		stroke: number,
		phase: StrokeEvent["phase"],
		t: number,
		x: number,
		y: number,
		gesture: Gesture,
	): StrokeEvent {
		return { t, stroke, phase, gesture, x, y, width: this.input.widths[gesture], pressure: 1 };
	}

	dispose() {
		cancelAnimationFrame(this.raf);
		for (const d of this.disposers) d();
		this.sim.dispose();
		this.renderer.dispose();
	}
}
