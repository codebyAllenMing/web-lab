// GPU frame cost, back to back: each frame advances the simulation by 1/60 s (two steps, with or without a stroke
// being drawn), draws the lightbox and reads one pixel back, so the time includes the GPU's work (see Stage.bench).
// All combinations are measured interleaved, in rounds, in one Chrome; let the machine rest before running it.
// With --gestures: the cost of each gesture instead (throughput of a stroke step, frame time at the last DPR), and of
// drawing the hand's silhouette.
//
// Needs the dev server (`pnpm dev`). Usage: node scripts/bench.mjs [--grids 1024,2048] [--dprs 1,2] [--frames 300]
//                                                            [--rounds 2] [--width 1600] [--height 1000] [--gestures]

import { parseArgs } from "node:util";
import { openPage, sleep } from "./cdp.mjs";

const { values } = parseArgs({
	options: {
		grids: { type: "string", default: "1024,2048" },
		dprs: { type: "string", default: "1,2" },
		frames: { type: "string", default: "300" },
		rounds: { type: "string", default: "2" },
		width: { type: "string", default: "1600" },
		height: { type: "string", default: "1000" },
		url: { type: "string", default: "https://localhost:30005/" },
		gestures: { type: "boolean", default: false },
	},
});
const GESTURES = ["fingertip", "palm", "side", "sprinkle"];
const width = Number(values.width);
const height = Number(values.height);
const grids = values.grids.split(",").map(Number);
const dprs = values.dprs.split(",").map(Number);

const page = await openPage({ url: `${values.url}?grid=${grids[0]}&dpr=1&clean=1`, width, height });
try {
	console.log("renderer:", await page.evaluate("__lab.gl()"));
	await page.evaluate("__lab.pause(true)");
	if (values.gestures) {
		await gestureBench();
		page.close();
		process.exit(0);
	}
	const results = {};
	for (let round = 0; round < Number(values.rounds); round++) {
		for (const grid of grids) {
			await page.evaluate(`__lab.setGrid(${grid}); __lab.reset(1)`);
			for (const dpr of dprs) {
				await page.setViewport(width, height, dpr);
				await page.evaluate(`__lab.setDpr(${dpr})`);
				await sleep(200);
				for (const stroke of [false, true]) {
					const r = await page.evaluate(`__lab.bench(${values.frames}, ${stroke})`);
					const key = `grid ${grid}, DPR ${dpr} (${width * dpr}x${height * dpr}), ${stroke ? "stroke" : "idle  "}`;
					(results[key] ??= []).push(r);
					console.log(
						`round ${round + 1}  ${key}: median ${r.median.toFixed(2)} ms, mean ${r.mean.toFixed(2)}, ` +
							`p95 ${r.p95.toFixed(2)}, max ${r.max.toFixed(2)}`,
					);
				}
			}
		}
	}
	// Throughput per unit of work (no read-back after each unit), interleaved, two rounds.
	for (let round = 0; round < 2; round++) {
		for (const grid of grids) {
			await page.evaluate(`__lab.settings().slumpIterations = 2; __lab.setGrid(${grid}); __lab.reset(1)`);
			for (const kind of ["step", "stroke"]) {
				const ms = await page.evaluate(`__lab.throughput("${kind}", 600)`);
				console.log(`throughput round ${round + 1}  grid ${grid}: one ${kind} step ${ms.toFixed(3)} ms`);
			}
		}
		for (const dpr of dprs) {
			await page.setViewport(width, height, dpr);
			await page.evaluate(`__lab.setDpr(${dpr})`);
			const ms = await page.evaluate(`__lab.throughput("draw", 300)`);
			console.log(`throughput round ${round + 1}  draw at DPR ${dpr}: ${ms.toFixed(3)} ms`);
		}
	}
	// What one frame costs without the simulation: draw only (the simulation idle, nothing to slump is still
	// two full slump passes per step; this isolates the lightbox shader).
	await page.evaluate("__lab.settings().slumpIterations = 0");
	for (const dpr of dprs) {
		await page.setViewport(width, height, dpr);
		await page.evaluate(`__lab.setDpr(${dpr})`);
		const r = await page.evaluate(`__lab.bench(${values.frames}, false)`);
		console.log(`draw only, DPR ${dpr}: median ${r.median.toFixed(2)} ms, p95 ${r.p95.toFixed(2)}`);
	}
} finally {
	page.close();
}
process.exit(0);

async function gestureBench() {
	const dpr = dprs[dprs.length - 1];
	for (let round = 0; round < Number(values.rounds); round++) {
		for (const grid of grids) {
			await page.evaluate(`__lab.setGrid(${grid}); __lab.reset(1)`);
			for (const g of GESTURES) {
				await page.evaluate("__lab.reset(1)");
				const ms = await page.evaluate(`__lab.throughput("stroke", 600, "${g}")`);
				console.log(`throughput round ${round + 1}  grid ${grid}: one ${g} stroke step ${ms.toFixed(3)} ms`);
			}
		}
	}
	await page.setViewport(width, height, dpr);
	await page.evaluate(`__lab.setDpr(${dpr})`);
	for (let round = 0; round < Number(values.rounds); round++) {
		for (const grid of grids) {
			await page.evaluate(`__lab.setGrid(${grid})`);
			for (const g of GESTURES) {
				await page.evaluate("__lab.reset(1)");
				const r = await page.evaluate(`__lab.bench(${values.frames}, true, "${g}")`);
				console.log(
					`round ${round + 1}  grid ${grid}, DPR ${dpr}, ${g} stroke: median ${r.median.toFixed(2)} ms, ` +
						`p95 ${r.p95.toFixed(2)}, max ${r.max.toFixed(2)}`,
				);
			}
		}
		// The hand's silhouette: draw cost with and without it (palm pose, the largest).
		const pose = { gesture: "palm", x: 200, y: 125, width: 120, angle: 1.8, thumb: 1, down: true };
		for (const hand of [false, true]) {
			await page.evaluate(`__lab.setHand(${hand ? JSON.stringify(pose) : "null"}); __lab.stage.showHand = false`);
			const ms = await page.evaluate(`__lab.throughput("draw", 300)`);
			const r = await page.evaluate(`__lab.settings().slumpIterations = 0; __lab.bench(${values.frames}, false)`);
			await page.evaluate("__lab.settings().slumpIterations = 2");
			console.log(
				`round ${round + 1}  draw, DPR ${dpr}, ${hand ? "with" : "no  "} hand: frame median ${r.median.toFixed(2)} ` +
					`ms, p95 ${r.p95.toFixed(2)} (throughput ${ms.toFixed(3)} ms)`,
			);
		}
		await page.evaluate("__lab.setHand(null); __lab.stage.showHand = true");
	}
}
