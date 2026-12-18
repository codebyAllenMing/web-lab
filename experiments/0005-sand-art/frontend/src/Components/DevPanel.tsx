import { useEffect, useState } from "react";
import type { Stage } from "@/sand/stage";
import { GESTURES, WIDTH_RANGE, type Gesture } from "@/sand/strokes";

const LABELS: Record<Gesture, string> = { fingertip: "finger", palm: "palm", side: "side", sprinkle: "sprinkle" };

interface SliderProps {
	label: string;
	min: number;
	max: number;
	step: number;
	value: number;
	unit?: string;
	onChange: (v: number) => void;
}

function Slider({ label, min, max, step, value, unit = "", onChange }: SliderProps) {
	return (
		<label className="row">
			<span>{label}</span>
			<input
				type="range"
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(e) => onChange(Number(e.target.value))}
			/>
			<span className="value">
				{value}
				{unit}
			</span>
		</label>
	);
}

/** Small developer panel: look and simulation settings, grid and pixel ratio, frame time. */
export function DevPanel({ stage }: { stage: Stage }) {
	const look = stage.lightbox.look;
	const widths = stage.input.widths;
	const [, setTick] = useState(0);
	const refresh = () => setTick((t) => t + 1);
	const set = (change: () => void) => {
		change();
		refresh();
	};
	const [open, setOpen] = useState(true);

	useEffect(() => {
		const id = setInterval(refresh, 500);
		return () => clearInterval(id);
	}, []);

	if (!open) {
		return (
			<button className="panel-toggle" onClick={() => setOpen(true)}>
				dev
			</button>
		);
	}
	const s = stage.stats;
	return (
		<div className="panel">
			<div className="row head">
				<strong>sand</strong>
				<button onClick={() => setOpen(false)}>hide</button>
			</div>
			<button
				onClick={() => {
					stage.reset();
					refresh();
				}}
			>
				reset sand
			</button>
			<Slider
				label="k"
				min={1}
				max={14}
				step={0.2}
				value={look.k}
				unit="/mm"
				onChange={(v) => set(() => (look.k = v))}
			/>
			<Slider
				label="grain"
				min={0}
				max={1}
				step={0.05}
				value={look.grain}
				onChange={(v) => set(() => (look.grain = v))}
			/>
			<Slider
				label="exposure"
				min={0.5}
				max={4}
				step={0.1}
				value={look.exposure}
				onChange={(v) => set(() => (look.exposure = v))}
			/>
			{GESTURES.map((g) => (
				<Slider
					key={g}
					label={LABELS[g]}
					min={WIDTH_RANGE[g][0]}
					max={WIDTH_RANGE[g][1]}
					step={0.5}
					value={Math.round(widths[g] * 2) / 2}
					unit=" mm"
					onChange={(v) => set(() => (widths[g] = v))}
				/>
			))}
			<Slider
				label="repose"
				min={20}
				max={60}
				step={1}
				value={stage.sim.settings.repose}
				unit="°"
				onChange={(v) => set(() => (stage.sim.settings.repose = v))}
			/>
			<label className="row">
				<span>hand</span>
				<input
					type="checkbox"
					checked={stage.showHand}
					onChange={(e) => set(() => (stage.showHand = e.target.checked))}
				/>
			</label>
			<label className="row">
				<span>grid</span>
				<select
					value={stage.gridSize}
					onChange={(e) => {
						stage.setGrid(Number(e.target.value));
						refresh();
					}}
				>
					{[1024, 1536, 2048].map((n) => (
						<option key={n} value={n}>
							{n} x {Math.round((n * 10) / 16)}
						</option>
					))}
				</select>
			</label>
			<label className="row">
				<span>DPR</span>
				<select
					value={stage.pixelRatio}
					onChange={(e) => {
						stage.setDpr(Number(e.target.value));
						refresh();
					}}
				>
					{[1, 1.5, 2].map((n) => (
						<option key={n} value={n}>
							{n}
						</option>
					))}
				</select>
			</label>
			<div className="help">
				left drag: fingertip · hold still: sprinkle · right / Shift: palm · middle / Alt: side · wheel: width
				<br />
				touch: 1 finger, hold, 2 fingers (palm), 3 fingers (side)
			</div>
			<div className="readout">
				frame {s.frameMs.toFixed(1)} ms · cpu {s.cpuMs.toFixed(2)} ms · {s.stepsPerFrame.toFixed(1)} steps
			</div>
		</div>
	);
}
