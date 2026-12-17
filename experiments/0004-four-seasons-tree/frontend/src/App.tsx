import { useEffect, useRef, useState } from "react";
import { type Season, seasonOf, seasonYear, YEAR_SECONDS } from "@/scene/calendar";
import { shotName } from "@/scene/film";
import { type CameraMode, createStage, type Stage, type StageStats } from "@/stage";

const params = new URLSearchParams(window.location.search);

function readSeed(): number {
	const value = Number(params.get("seed"));
	return Number.isInteger(value) && value > 0 ? value : 1;
}

/** `?year=0.375` starts at that moment, without the opening growth; `?play=0` starts paused (for stills). */
function readYear(): number | null {
	if (!params.has("year")) return null;
	const value = Number(params.get("year"));
	return Number.isFinite(value) && value >= 0 && value < 1 ? value : null;
}

export default function App() {
	const host = useRef<HTMLDivElement>(null);
	const stage = useRef<Stage | null>(null);
	/** The first tree grows unless the URL says `grow=0` or names a moment. */
	const firstGrow = useRef(params.get("grow") !== "0" && readYear() === null);
	const [seed, setSeed] = useState(readSeed);
	const [playing, setPlaying] = useState(() => params.get("play") !== "0");
	const [turning, setTurning] = useState(() => params.get("turn") !== "0");
	/** `?mode=film`: the camera follows the shot list. */
	const [mode, setMode] = useState<CameraMode>(() => (params.get("mode") === "film" ? "film" : "free"));
	const [year, setYear] = useState(() => readYear() ?? 0);
	const [growing, setGrowing] = useState(false);
	const [stats, setStats] = useState<StageStats | null>(null);
	/** `?clean=1`: the scene alone, without the panel (for video frames). */
	const clean = params.get("clean") === "1";

	useEffect(() => {
		// `?post=0`: the pipeline before post-processing (tone mapped on the canvas, hemisphere light), to compare.
		const created = createStage(
			host.current!,
			setStats,
			(y, g) => {
				setYear(y);
				setGrowing(g);
			},
			{ post: params.get("post") !== "0" },
		);
		stage.current = created;
		// For measuring from outside (step 6, over the DevTools protocol); not in a production build.
		if (import.meta.env.DEV) (window as Window & { __lab?: Stage }).__lab = created;
		return () => {
			created.dispose();
			stage.current = null;
		};
	}, []);

	useEffect(() => {
		const s = stage.current;
		if (!s) return;
		s.setSeed(seed, firstGrow.current);
		const start = readYear();
		if (!firstGrow.current && start !== null) s.setYear(start);
		// Every tree after the first grows.
		firstGrow.current = true;
		const url = new URL(window.location.href);
		url.searchParams.set("seed", String(seed));
		window.history.replaceState(null, "", url);
	}, [seed]);

	useEffect(() => {
		stage.current?.setPlaying(playing);
	}, [playing]);

	useEffect(() => {
		stage.current?.setTurning(turning);
	}, [turning]);

	useEffect(() => {
		stage.current?.setMode(mode);
		const url = new URL(window.location.href);
		if (mode === "film") url.searchParams.set("mode", "film");
		else url.searchParams.delete("mode");
		window.history.replaceState(null, "", url);
	}, [mode]);

	const jump = (season: Season) => {
		stage.current?.setYear(seasonYear[season]);
		setPlaying(false);
	};

	return (
		<>
			<div ref={host} className="stage" />
			<div className="panel" hidden={clean}>
				<div className="seed">
					<button type="button" onClick={() => setSeed((s) => Math.max(1, s - 1))}>
						‹
					</button>
					<span>seed {seed}</span>
					<button type="button" onClick={() => setSeed((s) => s + 1)}>
						›
					</button>
				</div>
				<div className="clock">
					<button type="button" className="play" onClick={() => setPlaying((p) => !p)}>
						{playing ? "pause" : "play"}
					</button>
					<span>
						{growing ? "growing" : `${seasonOf(year)} · ${(year * YEAR_SECONDS).toFixed(1)} s`}
						{mode === "film" && ` · ${shotName(growing, year)}`}
					</span>
				</div>
				<input
					className="slider"
					type="range"
					min={0}
					max={0.999}
					step={0.001}
					value={year}
					aria-label="time of year"
					onChange={(e) => stage.current?.setYear(Number(e.target.value))}
				/>
				<div className="seasons">
					{(Object.keys(seasonYear) as Season[]).map((season) => (
						<button key={season} type="button" onClick={() => jump(season)}>
							{season}
						</button>
					))}
				</div>
				<div className="options">
					<label>
						<input
							type="checkbox"
							checked={mode === "film"}
							onChange={(e) => setMode(e.target.checked ? "film" : "free")}
						/>
						film
					</label>
					<label>
						<input
							type="checkbox"
							checked={turning}
							disabled={mode === "film"}
							onChange={(e) => setTurning(e.target.checked)}
						/>
						turn the camera
					</label>
					<button type="button" onClick={() => stage.current?.regrow()}>
						grow again
					</button>
				</div>
				{stats && (
					<dl>
						<dt>branches</dt>
						<dd>{stats.branches.toLocaleString()}</dd>
						<dt>leaves / blossoms / petals</dt>
						<dd>
							{stats.leaves.toLocaleString()} / {stats.blossoms.toLocaleString()} /{" "}
							{stats.petals.toLocaleString()}
						</dd>
						<dt>build tree / timetables</dt>
						<dd>
							{stats.treeMs.toFixed(0)} /{" "}
							{stats.timetableMs === null ? "…" : `${stats.timetableMs.toFixed(0)} ms (worker)`}
						</dd>
						<dt>draw calls</dt>
						<dd>{stats.drawCalls}</dd>
						<dt>triangles</dt>
						<dd>{stats.triangles.toLocaleString()}</dd>
					</dl>
				)}
			</div>
		</>
	);
}
