// Plays the gesture test sequence (scripts/strokes.mjs) into the paused simulation and saves stills: the whole view
// at DPR 1, 100 % crops at DPR 2 (palm, wall, sprinkle), the hand's silhouette in its four poses, and the total sand
// against the reset's total plus what was sprinkled.
//
// Needs the dev server (`pnpm dev`). Usage: node scripts/gestures.mjs [--grid 2048] [--out out/gestures] [--tag name]

import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { openPage } from "./cdp.mjs";
import { gestureSequence } from "./strokes.mjs";

const { values } = parseArgs({
	options: {
		grid: { type: "string", default: "2048" },
		out: { type: "string", default: "out/gestures" },
		tag: { type: "string", default: "" },
		url: { type: "string", default: "https://localhost:30005/" },
	},
});
mkdirSync(values.out, { recursive: true });
const name = (n) => `${values.out}/${values.tag ? `${values.tag}-` : ""}${values.grid}-${n}.png`;

const page = await openPage({ url: `${values.url}?grid=${values.grid}&dpr=1&clean=1`, width: 1600, height: 1000 });
try {
	await page.evaluate("__lab.pause(true); __lab.reset(1)");
	const start = (await page.evaluate("__lab.massExact()")).sum;
	const { events } = gestureSequence(0.1);
	const t0 = Date.now();
	const steps = await page.evaluate(`__lab.play(${JSON.stringify(events)}, 1.0)`);
	const end = await page.evaluate("__lab.massExact()");
	const sprinkled = await page.evaluate("__lab.sprinkled()");
	const drift = Math.round((end.sum - start - sprinkled) * (await page.evaluate("__lab.fixedQ")));
	console.log(`${steps} steps in ${Date.now() - t0} ms; ${await page.evaluate("__lab.stage.sim.stampCount")} stamps`);
	console.log(
		`total ${start.toFixed(4)} + sprinkled ${sprinkled.toFixed(4)} -> ${end.sum.toFixed(4)}: ` +
			`drift ${drift} fixed-point steps; max ${end.max.toFixed(3)} mm, off grid ${end.offGrid}`,
	);

	await page.evaluate("__lab.draw()");
	writeFileSync(name("full"), await page.screenshot());
	const plate = await page.evaluate("__lab.plate()");
	const at = (x, y, w, h) => ({
		x: plate.x + (x / 400) * plate.w,
		y: plate.y + (1 - y / 250) * plate.h,
		width: w,
		height: h,
	});
	const crops = { palm: at(95, 240, 480, 300), wall: at(225, 185, 480, 300), sprinkle: at(315, 100, 480, 300) };
	await page.setViewport(1600, 1000, 2);
	await page.evaluate("__lab.setDpr(2); __lab.draw()");
	for (const [key, clip] of Object.entries(crops)) {
		const half = { x: clip.x, y: clip.y, width: clip.width / 2, height: clip.height / 2 };
		writeFileSync(name(`dpr2-${key}`), await page.screenshot(half));
	}

	// The hand in its four poses over the finished picture (DPR 1, whole view).
	await page.setViewport(1600, 1000, 1);
	await page.evaluate("__lab.setDpr(1)");
	const poses = {
		fingertip: { gesture: "fingertip", x: 150, y: 120, width: 9, angle: 1.9, thumb: 1, down: true },
		palm: { gesture: "palm", x: 150, y: 120, width: 80, angle: 1.85, thumb: 1, down: true },
		side: { gesture: "side", x: 250, y: 150, width: 80, angle: 1.62, thumb: -1, down: true },
		sprinkle: { gesture: "sprinkle", x: 345, y: 70, width: 18, angle: 1.55, thumb: 1, down: false },
	};
	for (const [key, pose] of Object.entries(poses)) {
		await page.evaluate(`__lab.setHand(${JSON.stringify(pose)}); __lab.draw()`);
		writeFileSync(name(`hand-${key}`), await page.screenshot());
	}
	console.log("saved to", values.out);
} finally {
	page.close();
}
process.exit(0);
