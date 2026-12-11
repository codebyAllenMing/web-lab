import { useEffect, useRef, useState } from "react";
import { type Engine, type Options, type Stats, type Storage, type ToneMode, createEngine } from "./engine";
import type { DotMode } from "./renderer/dotmatrix";

// React is only the shell: one <canvas>, the controls and the HUD text.
// The render loop writes the HUD through refs, so React never re-renders per frame.

/** Internal resolutions (16:9). The dots shrink so the canvas stays about CSS_WIDTH wide. */
const RESOLUTIONS = ["128x72", "192x108", "256x144"] as const;
type Resolution = (typeof RESOLUTIONS)[number];
const CSS_WIDTH = 896;
const SCALES = [0.25, 1, 2, 4, 6, 8, 12, 16, 24, 32, 64];
const GLOWS = [0.5, 1, 2];
const BENCH_FRAMES = 120;
const PHASES = ["sim", "project", "splat", "tone", "dots", "total"] as const;

function emptyStats(): Stats {
	return { sim: 0, project: 0, splat: 0, tone: 0, dots: 0, total: 0, opaque: 0, emissive: 0, taps: 0 };
}

function formatPhases(s: Stats): string {
	return PHASES.map((p) => `${p} ${s[p].toFixed(2)}`).join(" | ");
}

function Choice<T extends string | number>(props: {
	label: string;
	values: readonly T[];
	value: T;
	suffix?: string;
	onChange: (value: T) => void;
}) {
	return (
		<div className="choice" data-choice={props.label}>
			<span>{props.label}</span>
			{props.values.map((v) => (
				<button key={v} className={v === props.value ? "on" : ""} onClick={() => props.onChange(v)}>
					{v}
					{props.suffix}
				</button>
			))}
		</div>
	);
}

export default function App() {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const hudRef = useRef<HTMLPreElement>(null);
	const engineRef = useRef<Engine | null>(null);
	const optionsRef = useRef<Options>({ glow: 1, dotMode: "mask", storage: "typed", tone: "lut" });
	const scaleRef = useRef(1);
	const startRef = useRef(0);
	const [resolution, setResolution] = useState<Resolution>("256x144");
	const [scale, setScale] = useState(1);
	const [glow, setGlow] = useState(1);
	const [dotMode, setDotMode] = useState<DotMode>("mask");
	const [storage, setStorage] = useState<Storage>("typed");
	const [tone, setTone] = useState<ToneMode>("lut");
	const [benchLog, setBenchLog] = useState<string[]>([]);

	// One engine (and one scene build) per resolution; the options object and the clock are shared.
	useEffect(() => {
		const [cols, rows] = resolution.split("x").map(Number);
		const engine = createEngine(canvasRef.current!, cols, rows, CSS_WIDTH, optionsRef.current, scaleRef.current);
		engineRef.current = engine;
		if (startRef.current === 0) startRef.current = performance.now();
		const avg = emptyStats();
		let interval = 1000 / 60;
		let last = performance.now();
		let lastHud = 0;
		let raf = requestAnimationFrame(function tick(now) {
			raf = requestAnimationFrame(tick);
			const s = engine.frame((now - startRef.current) / 1000);
			// Exponential moving averages; long pauses (hidden tab) are clamped.
			interval += (Math.min(now - last, 250) - interval) * 0.05;
			last = now;
			for (const p of PHASES) avg[p] += (s[p] - avg[p]) * 0.05;
			if (now - lastHud > 250 && hudRef.current) {
				lastHud = now;
				const points = s.opaque + s.emissive;
				hudRef.current.textContent =
					`fps ${(1000 / interval).toFixed(1)}   frame ${avg.total.toFixed(2)} ms   ${cols}x${rows}\n` +
					`points ${points.toLocaleString("en-US")} ` +
					`(opaque ${s.opaque.toLocaleString("en-US")} + emissive ${s.emissive.toLocaleString("en-US")})   ` +
					`taps ${s.taps.toLocaleString("en-US")} (${(s.taps / points).toFixed(2)} per point)\n` +
					`ms: ${formatPhases(avg)}`;
			}
		});
		return () => cancelAnimationFrame(raf);
	}, [resolution]);

	useEffect(() => {
		scaleRef.current = scale;
		engineRef.current?.setScale(scale); // no-op when the engine already has this scale
	}, [scale]);

	useEffect(() => {
		const options = optionsRef.current;
		options.glow = glow;
		options.dotMode = dotMode;
		options.storage = storage;
		options.tone = tone;
	}, [glow, dotMode, storage, tone]);

	// Renders frames back to back (not tied to vsync) and reports the mean time per phase.
	// first20 / last20 are the mean frame time of the first and last 20 frames: if they disagree,
	// or the whole run is several times slower than usual, the CPU changed speed during the run.
	function bench() {
		const engine = engineRef.current;
		if (!engine) return;
		const sum = emptyStats();
		let points = 0;
		let taps = 0;
		let min = Infinity;
		let head = 0;
		let tail = 0;
		for (let i = -20; i < BENCH_FRAMES; i++) {
			const s = engine.frame(20 + i / 60);
			if (i < 0) continue; // warm-up
			for (const p of PHASES) sum[p] += s[p] / BENCH_FRAMES;
			min = Math.min(min, s.total);
			if (i < 20) head += s.total / 20;
			if (i >= BENCH_FRAMES - 20) tail += s.total / 20;
			points = s.opaque + s.emissive;
			taps = s.taps;
		}
		const line =
			`${resolution} ${scale}x glow ${glow} ${dotMode} ${storage} ${tone} | points ${points} taps ${taps} | ` +
			`${formatPhases(sum)} | min ${min.toFixed(2)} first20 ${head.toFixed(2)} last20 ${tail.toFixed(2)} | ` +
			`${(points / sum.total / 1000).toFixed(2)} Mpts/s`;
		setBenchLog((log) => [...log, line]);
	}

	return (
		<main>
			<canvas ref={canvasRef} />
			<pre ref={hudRef} className="hud" data-testid="hud" />
			<div className="controls">
				<Choice label="resolution" values={RESOLUTIONS} value={resolution} onChange={setResolution} />
				<Choice label="points" values={SCALES} value={scale} suffix="x" onChange={setScale} />
				<Choice label="glow radius" values={GLOWS} value={glow} suffix="x" onChange={setGlow} />
				<Choice label="dots" values={["mask", "arcs"] as const} value={dotMode} onChange={setDotMode} />
				<Choice label="opaque storage" values={["typed", "objects"] as const} value={storage} onChange={setStorage} />
				<Choice label="tone map" values={["lut", "exact"] as const} value={tone} onChange={setTone} />
				<div className="choice">
					<button onClick={() => (startRef.current = performance.now())}>replay intro</button>
					<button onClick={bench}>bench {BENCH_FRAMES} frames</button>
				</div>
			</div>
			{benchLog.length > 0 && (
				<pre className="hud" data-testid="bench">
					{benchLog.join("\n")}
				</pre>
			)}
		</main>
	);
}
