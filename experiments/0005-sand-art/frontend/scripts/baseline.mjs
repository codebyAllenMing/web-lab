// Regression fingerprint: the fingertip test sequence and 100 random strokes played into a reset, paused simulation;
// prints the exact total and the position-weighted checksum per grid. A refactor that must not change the fingertip
// prints the same numbers before and after.
//
// Needs the dev server (`pnpm dev`). Usage: node scripts/baseline.mjs [--grids 1024,2048]

import { parseArgs } from "node:util";
import { openPage } from "./cdp.mjs";
import { randomStrokes, testSequence } from "./strokes.mjs";

const { values } = parseArgs({
	options: {
		grids: { type: "string", default: "1024,2048" },
		url: { type: "string", default: "https://localhost:30005/" },
	},
});

for (const grid of values.grids.split(",").map(Number)) {
	const page = await openPage({ url: `${values.url}?grid=${grid}&dpr=1&clean=1`, width: 1200, height: 800 });
	try {
		await page.evaluate("__lab.pause(true); __lab.reset(1)");
		const start = (await page.evaluate("__lab.massExact()")).sum;
		const seq = testSequence(0.1);
		const rnd = randomStrokes(100, seq.end + 0.2, 4242);
		await page.evaluate(`__lab.play(${JSON.stringify([...seq.events, ...rnd.events])}, 0.5)`);
		const r = await page.evaluate("__lab.massExact()");
		const sprinkled = await page.evaluate("__lab.stage.sim.sprinkled ?? 0");
		const drift = Math.round((r.sum - start - sprinkled) * (await page.evaluate("__lab.fixedQ")));
		console.log(
			`grid ${grid}: drift ${drift} steps, sum ${r.sum} checksum ${r.checksum} ` +
				`max ${r.max.toFixed(4)} offGrid ${r.offGrid}`,
		);
	} finally {
		page.close();
	}
}
process.exit(0);
