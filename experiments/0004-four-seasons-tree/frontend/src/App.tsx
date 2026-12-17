import { useEffect, useRef, useState } from "react";
import { isLookName, looks, type LookName } from "@/scene/looks";
import { createStage, type Stage, type StageStats } from "@/stage";

function readSeed(): number {
	const value = Number(new URLSearchParams(window.location.search).get("seed"));
	return Number.isInteger(value) && value > 0 ? value : 1;
}

function readLook(): LookName {
	const value = new URLSearchParams(window.location.search).get("look");
	return isLookName(value) ? value : "summer";
}

export default function App() {
	const host = useRef<HTMLDivElement>(null);
	const stage = useRef<Stage | null>(null);
	const [seed, setSeed] = useState(readSeed);
	const [look, setLook] = useState(readLook);
	const [stats, setStats] = useState<StageStats | null>(null);

	useEffect(() => {
		const created = createStage(host.current!, setStats);
		stage.current = created;
		return () => {
			created.dispose();
			stage.current = null;
		};
	}, []);

	// Look first: the leaves of a new seed are lit by the current look.
	useEffect(() => {
		stage.current?.setLook(look);
	}, [look]);

	useEffect(() => {
		stage.current?.setSeed(seed);
	}, [seed]);

	useEffect(() => {
		const url = new URL(window.location.href);
		url.searchParams.set("seed", String(seed));
		url.searchParams.set("look", look);
		window.history.replaceState(null, "", url);
	}, [seed, look]);

	return (
		<>
			<div ref={host} className="stage" />
			<div className="panel">
				<div className="seed">
					<button type="button" onClick={() => setSeed((s) => Math.max(1, s - 1))}>
						‹
					</button>
					<span>seed {seed}</span>
					<button type="button" onClick={() => setSeed((s) => s + 1)}>
						›
					</button>
				</div>
				<div className="looks">
					{(Object.keys(looks) as LookName[]).map((name) => (
						<button
							key={name}
							type="button"
							className={name === look ? "active" : undefined}
							onClick={() => setLook(name)}
						>
							{name}
						</button>
					))}
				</div>
				{stats && (
					<dl>
						<dt>branches</dt>
						<dd>{stats.branches.toLocaleString()}</dd>
						<dt>tube vertices</dt>
						<dd>{stats.tubeVertices.toLocaleString()}</dd>
						<dt>twig segments</dt>
						<dd>{stats.twigSegments.toLocaleString()}</dd>
						<dt>leaves</dt>
						<dd>{stats.leaves.toLocaleString()}</dd>
						<dt>height × spread</dt>
						<dd>
							{stats.height.toFixed(1)} m × {(stats.spread * 2).toFixed(1)} m
						</dd>
						<dt>build tree / leaves</dt>
						<dd>
							{stats.treeMs.toFixed(0)} / {stats.leavesMs.toFixed(0)} ms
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
