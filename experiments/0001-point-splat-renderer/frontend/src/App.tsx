import { useEffect, useMemo, useRef, useState } from "react";
import { AudioPlayer } from "@/audio/player";
import { type Engine, type Options, type Stats, type ToneMode, createEngine, emptyStats } from "@/engine";
import type { DotMode } from "@/renderer/dotmatrix";
import { CHANNEL_NAMES } from "@/scene/lighting";
import { type Scene, buildScene } from "@/scene/room";
import { LOOP_SECONDS, score } from "@/score/score";
import { BULBS } from "@/score/timetable";

// React is only the shell: one <canvas>, the controls and the HUD text.
// The render loop writes the HUD through refs, so React never re-renders per frame.

/** Internal resolutions (16:9). The dots shrink so the canvas stays about CSS_WIDTH wide. */
const RESOLUTIONS = ["128x72", "192x108", "256x144"] as const;
type Resolution = (typeof RESOLUTIONS)[number];
const CSS_WIDTH = 896;
const SCALES = [0.25, 0.5, 1, 2, 4];
const GLOWS = [0.5, 1, 2];
const ON_OFF = ["on", "off"] as const;
const BENCH_FRAMES = 120;
/** Top of the slider and of `?t=`: just below the loop length, which would wrap to the t = 0 frame. */
const T_MAX = LOOP_SECONDS - 0.01;
const PHASES = ["sim", "relight", "project", "splat", "bloom", "tone", "grain", "dots", "total"] as const;

function formatPhases(s: Stats): string {
	return PHASES.map((p) => `${p} ${s[p].toFixed(2)}`).join(" | ");
}

/** `?t=12.5` in the URL pins the show to that second (dev aid: every frame is a pure function of t). */
function pinnedFromUrl(): number | null {
	const raw = new URLSearchParams(window.location.search).get("t");
	if (raw === null || raw === "") return null;
	const t = Number(raw);
	return Number.isFinite(t) ? Math.min(T_MAX, Math.max(0, t)) : null;
}

const INITIAL_PIN = pinnedFromUrl();

function Choice<T extends string | number>(props: {
	label: string;
	values: readonly T[];
	value: T;
	suffix?: string;
	disabled?: boolean;
	onChange: (value: T) => void;
}) {
	return (
		<div className="choice" data-choice={props.label}>
			<span>{props.label}</span>
			{props.values.map((v) => (
				<button key={v} className={v === props.value ? "on" : ""} disabled={props.disabled} onClick={() => props.onChange(v)}>
					{v}
					{props.suffix}
				</button>
			))}
		</div>
	);
}

/** One button per tagged range; lit = drawn. */
function Toggles(props: { label: string; names: string[]; hidden: Set<string>; onToggle: (name: string) => void }) {
	return (
		<div className="choice toggles" data-choice={props.label}>
			<span>{props.label}</span>
			{props.names.map((n) => (
				<button key={n} className={props.hidden.has(n) ? "" : "on"} onClick={() => props.onToggle(n)}>
					{n}
				</button>
			))}
		</div>
	);
}

export default function App() {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const hudRef = useRef<HTMLPreElement>(null);
	const statusRef = useRef<HTMLDivElement>(null);
	const sliderRef = useRef<HTMLInputElement>(null);
	const engineRef = useRef<Engine | null>(null);
	const playerRef = useRef<AudioPlayer | null>(null);
	const optionsRef = useRef<Options>({ glow: 1, dotMode: "mask", tone: "lut", bloom: true, grain: true, hidden: new Set() });
	/** performance.now() at show time 0 for the silent clock. */
	const startRef = useRef(0);
	/** True while the audio clock is before second 0 (lead-in + output latency): nothing has sounded yet. */
	const leadInRef = useRef(false);
	/** Pinned show time in seconds, or null while the clock runs. */
	const pinnedRef = useRef<number | null>(INITIAL_PIN);

	const [resolution, setResolution] = useState<Resolution>("256x144");
	const [scale, setScale] = useState(1);
	const [glow, setGlow] = useState(1);
	const [dotMode, setDotMode] = useState<DotMode>("mask");
	const [tone, setTone] = useState<ToneMode>("lut");
	const [bloom, setBloom] = useState(true);
	const [grain, setGrain] = useState(true);
	const [hidden, setHidden] = useState<Set<string>>(new Set());
	const [pinned, setPinned] = useState(INITIAL_PIN !== null);
	const [audio, setAudio] = useState<"off" | "on" | "unavailable">("off");
	const [benchLog, setBenchLog] = useState<string[]>([]);

	// The scene depends only on the point scale, not on the resolution.
	const scene: Scene = useMemo(() => buildScene(scale), [scale]);
	const objectNames = useMemo(() => Object.keys(scene.ranges).filter((n) => !n.includes(".")), [scene]);
	const partNames = useMemo(() => Object.keys(scene.ranges).filter((n) => n.includes(".")), [scene]);
	const particleNames = useMemo(() => Object.keys(scene.particleRanges), [scene]);

	/**
	 * Show time for this frame. Pinned -> the pinned value. Audio running -> the audio clock
	 * (currentTime - outputLatency), so picture and sound cannot drift. Otherwise performance.now().
	 */
	function showTime(now: number): number {
		leadInRef.current = false;
		if (pinnedRef.current !== null) return pinnedRef.current;
		const player = playerRef.current;
		if (player?.running) {
			const t = player.time();
			// Keep the silent clock in step, so that if the context stops running (device change,
			// "interrupted", closing) the picture continues from the audio time instead of jumping.
			startRef.current = now - t * 1000;
			leadInRef.current = t < 0;
			return t;
		}
		return (now - startRef.current) / 1000;
	}

	useEffect(() => {
		const [cols, rows] = resolution.split("x").map(Number);
		const engine = createEngine(canvasRef.current!, cols, rows, CSS_WIDTH, optionsRef.current, scene);
		engineRef.current = engine;
		// Dev aid: inspect the scene (ranges, timetable, show state) from the console.
		if (import.meta.env.DEV) (window as unknown as { lab: Engine }).lab = engine;
		if (startRef.current === 0) startRef.current = performance.now();
		const avg = emptyStats();
		let interval = 1000 / 60;
		let last = performance.now();
		let lastHud = 0;
		let lastStatus = "";
		let raf = requestAnimationFrame(function tick(now) {
			raf = requestAnimationFrame(tick);
			const s = engine.frame(showTime(now));
			// Exponential moving averages; long pauses (hidden tab) are clamped.
			interval += (Math.min(now - last, 250) - interval) * 0.05;
			last = now;
			for (const p of PHASES) avg[p] += (s[p] - avg[p]) * 0.05;

			const show = scene.show;
			// During the lead-in the frame drawn is the wrapped one (end of the loop, dark); its note
			// and phase would be the last chord and "fade", before any sound. Show a neutral state.
			const leadIn = leadInRef.current;
			const status =
				`${(leadIn ? "" : show.note).padEnd(7)} · ${(leadIn ? "ready" : show.phaseName).padEnd(6)} · bulbs ${String(show.bulbsLit).padStart(2)}/${BULBS}` +
				` · fire ${show.fire.toFixed(1)} · snow ${scene.particleRanges.snow.end - scene.particleRanges.snow.start}`;
			if (status !== lastStatus && statusRef.current) {
				lastStatus = status;
				statusRef.current.textContent = status;
			}
			if (now - lastHud > 250 && hudRef.current) {
				lastHud = now;
				const points = s.opaque + s.emissive;
				const player = playerRef.current;
				const clock = pinnedRef.current !== null ? "pinned" : player?.running ? "audio" : "performance.now()";
				hudRef.current.textContent =
					`fps ${(1000 / interval).toFixed(1)}   frame ${avg.total.toFixed(2)} ms   ${cols}x${rows}   ` +
					`t ${show.t.toFixed(2)} s (${clock})\n` +
					`points ${points.toLocaleString("en-US")} ` +
					`(opaque ${s.opaque.toLocaleString("en-US")} + emissive ${s.emissive.toLocaleString("en-US")})   ` +
					`taps ${s.taps.toLocaleString("en-US")} (${(s.taps / points).toFixed(2)} per point)\n` +
					`ms: ${formatPhases(avg)}\n` +
					`light channels summed ${s.channels}/${CHANNEL_NAMES.length}   scene build ${scene.buildMs.toFixed(0)} ms` +
					(player ? `   audio: scheduled ${player.scheduler.scheduled}, dropped ${player.scheduler.dropped}, ` +
						`output latency ${(player.outputLatency * 1000).toFixed(0)} ms` : "");
				if (sliderRef.current && pinnedRef.current === null) sliderRef.current.value = show.t.toFixed(2);
			}
		});
		return () => cancelAnimationFrame(raf);
	}, [resolution, scene]);

	useEffect(() => {
		const options = optionsRef.current;
		options.glow = glow;
		options.dotMode = dotMode;
		options.tone = tone;
		options.bloom = bloom;
		options.grain = grain;
		options.hidden = hidden;
	}, [glow, dotMode, tone, bloom, grain, hidden]);

	// Also runs on Fast Refresh, where the component stays mounted: the ref and the button
	// state must not keep pointing at a closed context.
	useEffect(
		() => () => {
			playerRef.current?.dispose();
			playerRef.current = null;
			setAudio("off");
		},
		[],
	);

	function toggle(name: string) {
		setHidden((old) => {
			const next = new Set(old);
			if (!next.delete(name)) next.add(name);
			return next;
		});
	}

	function pinAt(t: number | null) {
		// Releasing the pin continues the silent clock from the pinned time.
		if (t === null && pinnedRef.current !== null) startRef.current = performance.now() - pinnedRef.current * 1000;
		pinnedRef.current = t;
		setPinned(t !== null);
	}

	function toggleAudio() {
		if (playerRef.current) {
			playerRef.current.dispose();
			playerRef.current = null;
			// startRef already tracks the audio time, so the silent clock continues from here.
			setAudio("off");
			return;
		}
		try {
			playerRef.current = new AudioPlayer(score);
			setAudio("on");
		} catch {
			setAudio("unavailable");
		}
	}

	// Renders frames back to back (not tied to vsync), spread evenly over the loop so every
	// lighting state is included, and reports the mean time per stage. first20 / last20 are
	// NOT comparable here (different parts of the show); `max` is the slowest single frame.
	function bench() {
		const engine = engineRef.current;
		if (!engine) return;
		const sum = emptyStats();
		let points = 0;
		let max = 0;
		for (let i = -20; i < BENCH_FRAMES; i++) {
			const s = engine.frame((Math.max(0, i) / BENCH_FRAMES) * LOOP_SECONDS);
			if (i < 0) continue; // warm-up
			for (const p of PHASES) sum[p] += s[p] / BENCH_FRAMES;
			max = Math.max(max, s.total);
			points = s.opaque + s.emissive;
		}
		const line =
			`${resolution} ${scale}x glow ${glow} ${dotMode} ${tone} bloom ${bloom ? "on" : "off"} grain ${grain ? "on" : "off"}` +
			` | points ${points} | ${formatPhases(sum)} | max ${max.toFixed(2)}`;
		setBenchLog((log) => [...log, line]);
	}

	return (
		<main>
			<canvas ref={canvasRef} />
			<div ref={statusRef} className="status" data-testid="status" />
			<div className="controls">
				<div className="choice">
					<button className={audio === "on" ? "on" : ""} onClick={toggleAudio} data-testid="audio">
						{audio === "on" ? "Stop" : "Start"} music
					</button>
					{audio === "unavailable" && <span>audio unavailable, running silently</span>}
					{audio === "on" && <span>points and bench are locked while the music plays (they stall the scheduler)</span>}
				</div>
				<div className="choice time">
					<span>t</span>
					<input
						ref={sliderRef}
						type="range"
						min={0}
						max={T_MAX}
						step={0.01}
						defaultValue={INITIAL_PIN ?? 0}
						onInput={(e) => pinAt(Number(e.currentTarget.value))}
					/>
					<button className={pinned ? "on" : ""} onClick={() => pinAt(pinned ? null : (engineRef.current?.scene.show.t ?? 0))}>
						{pinned ? "pinned" : "pin"}
					</button>
				</div>
			</div>
			<pre ref={hudRef} className="hud" data-testid="hud" />
			<div className="controls">
				<Choice label="resolution" values={RESOLUTIONS} value={resolution} onChange={setResolution} />
				<Choice label="points" values={SCALES} value={scale} suffix="x" disabled={audio === "on"} onChange={setScale} />
				<Choice label="glow radius" values={GLOWS} value={glow} suffix="x" onChange={setGlow} />
				<Choice label="bloom" values={ON_OFF} value={bloom ? "on" : "off"} onChange={(v) => setBloom(v === "on")} />
				<Choice label="grain" values={ON_OFF} value={grain ? "on" : "off"} onChange={(v) => setGrain(v === "on")} />
				<Choice label="dots" values={["mask", "arcs"] as const} value={dotMode} onChange={setDotMode} />
				<Choice label="tone map" values={["lut", "exact"] as const} value={tone} onChange={setTone} />
				<div className="choice">
					<button onClick={bench} disabled={audio === "on"}>
						bench {BENCH_FRAMES} frames
					</button>
				</div>
			</div>
			<div className="controls">
				<Toggles label="objects" names={objectNames} hidden={hidden} onToggle={toggle} />
				<Toggles label="parts" names={partNames} hidden={hidden} onToggle={toggle} />
				<Toggles label="particles" names={particleNames} hidden={hidden} onToggle={toggle} />
			</div>
			{benchLog.length > 0 && (
				<pre className="hud" data-testid="bench">
					{benchLog.join("\n")}
				</pre>
			)}
		</main>
	);
}
