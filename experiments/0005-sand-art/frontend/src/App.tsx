import { useEffect, useRef, useState } from "react";
import type { HandPose } from "@/sand/hand";
import { FIXED_Q } from "@/sand/sim";
import { Stage } from "@/sand/stage";
import type { Gesture, StrokeEvent } from "@/sand/strokes";
import { DevPanel } from "@/Components/DevPanel";

const params = new URLSearchParams(location.search);
const initialGrid = Number(params.get("grid") ?? 2048);
const initialDpr = Number(params.get("dpr") ?? Math.min(window.devicePixelRatio || 1, 2));

/** Hooks for scripts (headless Chrome over the DevTools protocol): scripted strokes, mass, benchmarks. */
function exposeLab(stage: Stage) {
	(window as unknown as { __lab: unknown }).__lab = {
		ready: () => true,
		/** Heights are whole multiples of 1 / fixedQ mm. */
		fixedQ: FIXED_Q,
		stage,
		pause: (paused: boolean) => stage.setPaused(paused),
		reset: (seed?: number) => stage.reset(seed),
		time: () => stage.sim.time,
		/** Feed events and run the simulation for `seconds` past the last event, then draw once. */
		play: (events: StrokeEvent[], settle = 0.5) => {
			stage.sim.feed(events);
			const end = Math.max(stage.sim.time, ...events.map((e) => e.t)) + settle;
			const steps = stage.sim.advanceTo(end);
			stage.draw();
			return steps;
		},
		draw: () => stage.draw(),
		/** Every event the simulation consumed since the last reset, with its effective time. */
		log: () => stage.sim.log.slice(),
		plate: () => stage.plate,
		mass: () => stage.sim.mass(),
		massExact: () => ({ sum: stage.sim.massExact(), ...stage.sim.lastRange }),
		/** Sand sprinkled since the reset (exact, in the units of mass()): the total is the reset's total plus this. */
		sprinkled: () => stage.sim.sprinkled,
		bench: (frames: number, stroke: boolean, gesture?: Gesture) => stage.bench(frames, stroke, gesture),
		throughput: (kind: "step" | "draw" | "stroke", n: number, gesture?: Gesture) =>
			stage.throughput(kind, n, gesture),
		setGrid: (n: number) => stage.setGrid(n),
		setDpr: (d: number) => stage.setDpr(d),
		look: stage.lightbox.look,
		settings: () => stage.sim.settings,
		setWidth: (gesture: Gesture, mm: number) => {
			stage.input.widths[gesture] = mm;
		},
		widths: () => ({ ...stage.input.widths }),
		/** The hand's pose as last drawn (null: none). */
		hand: () => stage.lightbox.hand,
		/** Pose the hand from a script (null: back to the pointer). */
		setHand: (pose: HandPose | null) => {
			stage.handPose = pose;
			stage.lightbox.hand = pose;
		},
		gl: () => {
			const gl = stage.renderer.getContext();
			const info = gl.getExtension("WEBGL_debug_renderer_info");
			return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
		},
	};
}

export default function App() {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const [stage, setStage] = useState<Stage | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let created: Stage | null = null;
		try {
			created = new Stage(canvasRef.current!, { grid: initialGrid, dpr: initialDpr });
			exposeLab(created);
			setStage(created);
		} catch (e) {
			setError(String(e));
		}
		return () => created?.dispose();
	}, []);

	return (
		<>
			<canvas ref={canvasRef} className="lightbox" />
			{error && <div className="error">{error}</div>}
			{stage && !params.has("clean") && <DevPanel stage={stage} />}
		</>
	);
}
