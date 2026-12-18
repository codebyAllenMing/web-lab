// Replay check: strokes made live with real input events through the DevTools protocol (mouse buttons, modifier
// keys, the wheel, holding still, one to three touch points), the simulation on its real-time clock; then the
// simulation's own log of consumed events replayed into a reset simulation, paused, as fast as it goes. The two
// fields must be identical (same total, same position-weighted checksum), and the total must be the reset's total
// plus the sand sprinkled, exactly.
//
// Needs the dev server (`pnpm dev`). Usage: node scripts/replay.mjs [--grid 1024]

import { parseArgs } from "node:util";
import { openPage, sleep } from "./cdp.mjs";

const { values } = parseArgs({
	options: {
		grid: { type: "string", default: "1024" },
		url: { type: "string", default: "https://localhost:30005/" },
	},
});

const page = await openPage({ url: `${values.url}?grid=${values.grid}&dpr=1&clean=1`, width: 1400, height: 900 });
try {
	await page.evaluate("__lab.reset(3)");
	const q = await page.evaluate("__lab.fixedQ");
	const start = (await page.evaluate("__lab.massExact()")).sum;
	const plate = await page.evaluate("__lab.plate()");
	const css = (x, y) => ({ x: plate.x + (x / 400) * plate.w, y: plate.y + (1 - y / 250) * plate.h });
	const BUTTONS = { left: 1, right: 2, middle: 4 };
	const MODIFIERS = { alt: 1, shift: 8 };
	const mouse = (type, p, { button = "left", modifiers = 0, pressed = true } = {}) =>
		page.send("Input.dispatchMouseEvent", {
			type,
			x: p.x,
			y: p.y,
			button,
			buttons: pressed ? BUTTONS[button] : 0,
			modifiers,
			clickCount: 1,
		});
	const path = (s) => (u) =>
		css(s.from[0] + (s.to[0] - s.from[0]) * u, s.from[1] + (s.to[1] - s.from[1]) * u + s.bend * Math.sin(u * Math.PI));
	/** A drag along `s` over `ms`, with uneven gaps between events; `during(u)` may add events on the way. */
	const drag = async (s, options = {}, during = null) => {
		const at = path(s);
		await mouse("mousePressed", at(0), options);
		const t0 = Date.now();
		for (;;) {
			const u = Math.min((Date.now() - t0) / s.ms, 1);
			await mouse("mouseMoved", at(u), options);
			if (during) await during(u, at(u));
			if (u >= 1) break;
			await sleep(4 + Math.random() * 20);
		}
		await mouse("mouseReleased", at(1), { ...options, pressed: false });
		await sleep(150);
	};

	// Mouse: fingertip; palm by the right button and by Shift (with the wheel widening it on the way); side by the
	// middle button and by Alt; a press held still (sprinkle) that then pours a short line.
	await drag({ from: [40, 220], to: [360, 220], ms: 1200, bend: 0 });
	await drag({ from: [60, 60], to: [340, 140], ms: 400, bend: 40 });
	await drag({ from: [40, 180], to: [200, 120], ms: 900, bend: 20 }, { button: "right" });
	let widened = false;
	await drag({ from: [220, 200], to: [360, 170], ms: 900, bend: -10 }, { modifiers: MODIFIERS.shift }, async (u, p) => {
		if (u > 0.5 && !widened) {
			widened = true;
			await page.send("Input.dispatchMouseEvent", {
				type: "mouseWheel",
				x: p.x,
				y: p.y,
				deltaX: 0,
				deltaY: -250,
				modifiers: MODIFIERS.shift,
			});
		}
	});
	await drag({ from: [380, 100], to: [250, 100], ms: 1000, bend: 0 }, { button: "middle" });
	await drag({ from: [120, 30], to: [200, 80], ms: 700, bend: 0 }, { modifiers: MODIFIERS.alt });
	{
		const p = css(300, 40);
		await mouse("mousePressed", p);
		for (let i = 0; i < 25; i++) {
			await sleep(40);
			await mouse("mouseMoved", { x: p.x + Math.sin(i) * 0.6, y: p.y + Math.cos(i) * 0.6 });
		}
		const at = path({ from: [300, 40], to: [340, 40], bend: 0 });
		for (let u = 0; u <= 1; u += 0.05) {
			await mouse("mouseMoved", at(u));
			await sleep(25);
		}
		await mouse("mouseReleased", at(1), { pressed: false });
		await sleep(150);
	}

	// Touch: one finger, a long press, two fingers (palm, spreading), three fingers (side).
	await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
	const touch = (type, points) =>
		page.send("Input.dispatchTouchEvent", {
			type,
			touchPoints: points.map(([x, y], id) => ({ ...css(x, y), id: id + 1, radiusX: 4, radiusY: 4, force: 1 })),
		});
	const touchDrag = async (fingers, dx, dy, ms, spread = 0) => {
		const now = (u) =>
			fingers.map(([x, y], i) => [x + dx * u + spread * u * (i - (fingers.length - 1) / 2), y + dy * u]);
		for (let i = 1; i <= fingers.length; i++) {
			await touch("touchStart", now(0).slice(0, i));
			await sleep(15);
		}
		const t0 = Date.now();
		for (;;) {
			const u = Math.min((Date.now() - t0) / ms, 1);
			await touch("touchMove", now(u));
			if (u >= 1) break;
			await sleep(8 + Math.random() * 12);
		}
		await touch("touchEnd", []);
		await sleep(150);
	};
	await touchDrag([[30, 140]], 120, 30, 600);
	{
		await touch("touchStart", [[80, 100]]);
		for (let i = 0; i < 25; i++) {
			await sleep(40);
			await touch("touchMove", [[80 + Math.sin(i) * 0.3, 100]]);
		}
		await touch("touchEnd", []);
		await sleep(150);
	}
	await touchDrag([[150, 60], [200, 60]], 60, 60, 800, 20);
	await touchDrag([[260, 230], [290, 230], [320, 230]], 0, -60, 800);

	await sleep(800);
	await page.evaluate("__lab.pause(true)");
	const live = await page.evaluate("__lab.massExact()");
	const sprinkled = await page.evaluate("__lab.sprinkled()");
	const log = await page.evaluate("__lab.log()");
	const time = await page.evaluate("__lab.time()");
	const strokes = new Map();
	for (const e of log) strokes.set(e.stroke, e.gesture);
	const kinds = {};
	for (const g of strokes.values()) kinds[g] = (kinds[g] ?? 0) + 1;
	console.log(`live: ${log.length} events, ${strokes.size} strokes ${JSON.stringify(kinds)}, to ${time.toFixed(3)} s`);
	for (const [id, g] of strokes) {
		const w = log.filter((e) => e.stroke === id).map((e) => e.width);
		console.log(`  stroke ${id} ${g}: width ${Math.min(...w).toFixed(1)} .. ${Math.max(...w).toFixed(1)} mm`);
	}
	console.log(`live: sum ${live.sum}, checksum ${live.checksum}`);
	const drift = Math.round((live.sum - start - sprinkled) * q);
	const verdict = drift === 0 ? "EXACT" : "OFF";
	console.log(`start ${start} + sprinkled ${sprinkled}: drift ${drift} fixed-point steps (${verdict})`);

	await page.evaluate("__lab.reset(3)");
	await page.evaluate(`__lab.stage.sim.feed(${JSON.stringify(log)}); __lab.stage.sim.advanceTo(${time}); __lab.draw()`);
	const replay = await page.evaluate("__lab.massExact()");
	const replaySprinkled = await page.evaluate("__lab.sprinkled()");
	console.log(`replay: sum ${replay.sum}, checksum ${replay.checksum}, sprinkled ${replaySprinkled}`);
	const same = replay.sum === live.sum && replay.checksum === live.checksum && replaySprinkled === sprinkled;
	console.log(same ? "IDENTICAL" : "DIFFERENT");
	await page.evaluate("__lab.reset(3)");
	const fresh = await page.evaluate("__lab.massExact()");
	console.log(`untouched layer for comparison: sum ${fresh.sum}, checksum ${fresh.checksum}`);
} finally {
	page.close();
}
process.exit(0);
