// Plays the test sequence of strokes (scripts/strokes.mjs) into the paused simulation and saves stills:
// the whole view at DPR 1, and 100 % crops (one device pixel per image pixel) at DPR 1 and 2.
//
// Needs the dev server (`pnpm dev`). Usage: node scripts/shots.mjs [--grid 2048] [--out out/shots] [--tag name]

import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { openPage } from "./cdp.mjs";
import { testSequence } from "./strokes.mjs";

const { values } = parseArgs({
	options: {
		grid: { type: "string", default: "2048" },
		out: { type: "string", default: "out/shots" },
		tag: { type: "string", default: "" },
		url: { type: "string", default: "https://localhost:30005/" },
		look: { type: "string", default: "" },
	},
});
mkdirSync(values.out, { recursive: true });
const name = (n) => `${values.out}/${values.tag ? `${values.tag}-` : ""}${values.grid}-${n}.png`;

const page = await openPage({ url: `${values.url}?grid=${values.grid}&dpr=1&clean=1`, width: 1600, height: 1000 });
try {
	console.log("renderer:", await page.evaluate("__lab.gl()"));
	if (values.look) await page.evaluate(`Object.assign(__lab.look, ${values.look})`);
	await page.evaluate("__lab.pause(true); __lab.reset(1)");
	const { events } = testSequence(0.1);
	const before = await page.evaluate("__lab.mass()");
	const t0 = Date.now();
	const steps = await page.evaluate(`__lab.play(${JSON.stringify(events)}, 1.0)`);
	const after = await page.evaluate("__lab.mass()");
	console.log(`${steps} steps in ${Date.now() - t0} ms; mass ${before.toFixed(3)} -> ${after.toFixed(3)}`);

	await page.evaluate("__lab.draw()");
	writeFileSync(name("full"), await page.screenshot());
	const plate = await page.evaluate("__lab.plate()");
	// Plate mm (y up) to CSS px.
	const at = (x, y, w, h) => ({
		x: plate.x + (x / 400) * plate.w,
		y: plate.y + (1 - y / 250) * plate.h,
		width: w,
		height: h,
	});
	const crops = {
		crossing: at(70, 230, 480, 300),
		curve: at(250, 230, 480, 300),
		circle: at(220, 125, 480, 300),
		widths: at(120, 75, 480, 300),
	};
	for (const [key, clip] of Object.entries(crops)) writeFileSync(name(`dpr1-${key}`), await page.screenshot(clip));

	await page.setViewport(1600, 1000, 2);
	await page.evaluate("__lab.setDpr(2); __lab.draw()");
	for (const [key, clip] of Object.entries(crops)) {
		// Half the CSS size: the same number of image pixels as the DPR 1 crop.
		const half = { x: clip.x, y: clip.y, width: clip.width / 2, height: clip.height / 2 };
		writeFileSync(name(`dpr2-${key}`), await page.screenshot(half));
	}
	console.log("saved to", values.out);
} finally {
	page.close();
}
process.exit(0);
