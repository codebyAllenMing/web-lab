import { useEffect, useRef, useState } from "react";
import type { TimerSource } from "./audio/scheduler.ts";
import { score } from "./audio/score.ts";
import { CLOCK_MODES, Engine, type ClockMode, type Snapshot, type StatView } from "./engine.ts";

// React is only the shell: buttons, and a HUD repainted a few times per second.
// Timing-critical work happens in engine.ts, outside React.

const ms = (x: number, digits = 1) => (Number.isFinite(x) ? `${x.toFixed(digits)} ms` : "–");

function StatRow({ label, s }: { label: string; s: StatView }) {
	return (
		<tr>
			<th>{label}</th>
			<td>{ms(s.last)}</td>
			<td>{ms(s.mean, 2)}</td>
			<td>{ms(s.min)}</td>
			<td>{ms(s.max)}</td>
			<td>{s.n}</td>
		</tr>
	);
}

export default function App() {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const engineRef = useRef<Engine | null>(null);
	const [running, setRunning] = useState(false);
	const [mode, setMode] = useState<ClockMode>("output-latency");
	const [lookaheadMs, setLookaheadMs] = useState(100);
	const [timerSource, setTimerSource] = useState<TimerSource>("main");
	const [volume, setVolume] = useState(0.04);
	const [snap, setSnap] = useState<Snapshot | null>(null);

	useEffect(() => {
		if (!running) return;
		const id = setInterval(() => setSnap(engineRef.current?.snapshot() ?? null), 200);
		return () => clearInterval(id);
	}, [running]);

	useEffect(() => () => engineRef.current?.dispose(), []);

	const start = () => {
		const engine = new Engine(canvasRef.current!, volume, lookaheadMs, timerSource);
		engine.setMode(mode);
		engineRef.current = engine;
		// Handle for reading the numbers from the console / automation.
		(window as unknown as { lab?: Engine }).lab = engine;
		setRunning(true);
	};

	const stop = () => {
		engineRef.current?.dispose();
		engineRef.current = null;
		setRunning(false);
	};

	const c = snap?.clock;
	return (
		<main>
			<h1>0002 · audio-clock-sync</h1>
			<p className="sub">
				{score.bpm} bpm · {score.loopBeats}-beat loop · {score.events.length} notes · lights are driven by the
				selected clock
			</p>

			<div className="controls">
				{running ? <button onClick={stop}>Stop</button> : <button onClick={start}>Start</button>}
				<label>
					visual clock{" "}
					<select
						value={mode}
						onChange={(e) => {
							const m = e.target.value as ClockMode;
							setMode(m);
							engineRef.current?.setMode(m);
						}}
					>
						{CLOCK_MODES.map((m) => (
							<option key={m.value} value={m.value}>
								{m.label}
							</option>
						))}
					</select>
				</label>
				<label>
					lookahead {lookaheadMs} ms{" "}
					<input
						type="range"
						min={25}
						max={2500}
						step={25}
						value={lookaheadMs}
						onChange={(e) => {
							const v = Number(e.target.value);
							setLookaheadMs(v);
							engineRef.current?.setLookahead(v);
						}}
					/>
				</label>
				<label>
					timer{" "}
					<select
						value={timerSource}
						onChange={(e) => {
							const v = e.target.value as TimerSource;
							setTimerSource(v);
							engineRef.current?.setTimerSource(v);
						}}
					>
						<option value="main">setInterval (main thread)</option>
						<option value="worker">setInterval (Worker)</option>
					</select>
				</label>
				<label>
					volume{" "}
					<input
						type="range"
						min={0}
						max={0.3}
						step={0.01}
						value={volume}
						onChange={(e) => {
							const v = Number(e.target.value);
							setVolume(v);
							engineRef.current?.setVolume(v);
						}}
					/>
				</label>
				<button onClick={() => engineRef.current?.resetStats()} disabled={!running}>
					Reset stats / re-anchor naive clocks
				</button>
			</div>

			<canvas ref={canvasRef} />

			{snap && c && (
				<section className="hud">
					<table>
						<tbody>
							<tr>
								<th>AudioContext</th>
								<td>
									{snap.contextState} · {snap.sampleRate} Hz
								</td>
							</tr>
							<tr>
								<th>currentTime</th>
								<td>{c.currentTime.toFixed(3)} s</td>
							</tr>
							<tr>
								<th>baseLatency</th>
								<td>{ms(c.baseLatency * 1000, 2)}</td>
							</tr>
							<tr>
								<th>outputLatency</th>
								<td>{ms(c.outputLatency * 1000, 2)}</td>
							</tr>
							<tr>
								<th>scheduler</th>
								<td>
									lookahead {snap.lookaheadMs} ms · tick {snap.tickMs} ms ({snap.timerSource}) · scheduled{" "}
									{snap.scheduler.scheduled} · dropped {snap.scheduler.dropped} · min lead{" "}
									{ms(snap.scheduler.minLeadMs)}
								</td>
							</tr>
							<tr>
								<th>timer gap</th>
								<td>
									last {ms(snap.scheduler.lastTickGapMs)} · max visible{" "}
									{ms(snap.scheduler.maxTickGapVisibleMs)} · max hidden{" "}
									{ms(snap.scheduler.maxTickGapHiddenMs)}
								</td>
							</tr>
							<tr>
								<th>naive drift vs audio clock</th>
								<td>
									rAF deltas {ms(snap.driftDeltaMs, 2)} · frame counter {ms(snap.driftFramesMs, 1)} · after{" "}
									{snap.elapsed.toFixed(1)} s
								</td>
							</tr>
						</tbody>
					</table>

					<table className="stats">
						<thead>
							<tr>
								<th />
								<th>last</th>
								<th>mean</th>
								<th>min</th>
								<th>max</th>
								<th>n</th>
							</tr>
						</thead>
						<tbody>
							<StatRow label="note → first frame (ref: currentTime − outputLatency)" s={snap.offsetVsLatencyMs} />
							<StatRow label="note → first frame (ref: getOutputTimestamp)" s={snap.offsetVsTimestampMs} />
							<StatRow label="currentTime − getOutputTimestamp" s={snap.timestampLagMs} />
							<StatRow label="frame interval" s={snap.frameIntervalMs} />
						</tbody>
					</table>

					<pre className="log">{snap.log.join("\n") || "(no visibility / state events yet)"}</pre>
				</section>
			)}
		</main>
	);
}
