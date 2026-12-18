// Mass conservation: total sand before and after many scripted strokes (random lines and curves, random speeds and
// widths, edges included), at each grid size. Totals two ways: the GPU 4x4 reduction read back from a few texels
// (what the app would use) and a full read-back of the field summed in double precision (the reference). With
// --gestures, strokes are fingertip, palm, side and sprinkle at random; the expected total is then the start plus
// the sand sprinkled (counted exactly by the simulation).
//
// Needs the dev server (`pnpm dev`). Usage: node scripts/mass.mjs [--strokes 500] [--grids 1024,2048] [--gestures]

import { parseArgs } from "node:util";
import { openPage } from "./cdp.mjs";
import { randomStrokes } from "./strokes.mjs";

const { values } = parseArgs({
	options: {
		strokes: { type: "string", default: "500" },
		grids: { type: "string", default: "1024,2048" },
		gestures: { type: "boolean", default: false },
		url: { type: "string", default: "https://localhost:30005/" },
	},
});
const count = Number(values.strokes);

for (const grid of values.grids.split(",").map(Number)) {
	const page = await openPage({ url: `${values.url}?grid=${grid}&dpr=1&clean=1`, width: 1200, height: 800 });
	try {
		await page.evaluate("__lab.pause(true); __lab.reset(1)");
		const q = await page.evaluate("__lab.fixedQ");
		const mix = values.gestures ? ["fingertip", "palm", "side", "sprinkle"] : null;
		const start = await page.evaluate("__lab.massExact()");
		const startReduced = await page.evaluate("__lab.mass()");
		console.log(`grid ${grid}: start exact ${start.sum.toFixed(4)}, reduced ${startReduced.toFixed(4)}`);
		const batch = 100;
		let t = 0.1;
		const began = Date.now();
		for (let done = 0; done < count; done += batch) {
			const { events, end } = randomStrokes(Math.min(batch, count - done), t, 1000 + done, mix);
			t = end;
			await page.evaluate(`__lab.play(${JSON.stringify(events)}, 0.3)`);
			t = (await page.evaluate("__lab.time()")) + 0.01;
			const exact = await page.evaluate("__lab.massExact()");
			const reduced = await page.evaluate("__lab.mass()");
			const sprinkled = await page.evaluate("__lab.sprinkled()");
			const drift = exact.sum - start.sum - sprinkled;
			console.log(
				`  after ${done + batch} strokes: exact ${exact.sum.toFixed(4)} (sprinkled ${sprinkled.toFixed(4)}, ` +
					`drift ${Math.round(drift * q)} fixed-point steps), reduced ${reduced.toFixed(4)} ` +
					`(reduction - exact ${(reduced - exact.sum).toExponential(2)}), min ${exact.min.toExponential(2)}, ` +
					`max ${exact.max.toFixed(3)} mm, off grid ${exact.offGrid}`,
			);
		}
		const steps = await page.evaluate("__lab.stage.sim.stepIndex");
		const stamps = await page.evaluate("__lab.stage.sim.stampCount");
		console.log(`  ${steps} steps, ${stamps} stamps, ${((Date.now() - began) / 1000).toFixed(1)} s`);
	} finally {
		page.close();
	}
}
process.exit(0);
