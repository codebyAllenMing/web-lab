// Scripted strokes as StrokeEvent lists (see src/sand/strokes.ts). Plate in mm, 400 x 250, origin bottom-left.

/** A stroke along `path(u)` for u in 0..1, at `speed` mm/s, sampled at `hz` like a pointer. */
export function stroke(id, t0, path, { speed = 150, hz = 120, width = 9, pressure = 1, gesture = "fingertip" } = {}) {
	// Arc length by fine sampling, then events at equal time steps.
	const fine = 2000;
	const pts = [];
	let length = 0;
	let prev = path(0);
	pts.push({ ...prev, s: 0 });
	for (let i = 1; i <= fine; i++) {
		const p = path(i / fine);
		length += Math.hypot(p.x - prev.x, p.y - prev.y);
		pts.push({ ...p, s: length });
		prev = p;
	}
	const duration = length / speed;
	const n = Math.max(1, Math.ceil(duration * hz));
	const events = [];
	let j = 0;
	for (let i = 0; i <= n; i++) {
		const s = (i / n) * length;
		while (j < pts.length - 2 && pts[j + 1].s < s) j++;
		const a = pts[j];
		const b = pts[j + 1];
		const f = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
		const phase = i === 0 ? "down" : i === n ? "up" : "move";
		events.push({
			t: t0 + (i / n) * duration,
			stroke: id,
			phase,
			gesture,
			x: a.x + (b.x - a.x) * f,
			y: a.y + (b.y - a.y) * f,
			width,
			pressure,
		});
	}
	return { events, end: t0 + duration };
}

export const line = (x0, y0, x1, y1) => (u) => ({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u });

/** The test picture: slow and fast lines, a crossing, a curve, a circle, a press, a fast wave. */
export function testSequence(t0) {
	const list = [
		[line(30, 205, 190, 205), { speed: 50 }],
		[line(30, 175, 190, 175), { speed: 250 }],
		[line(30, 145, 190, 145), { speed: 900 }],
		[line(110, 225, 110, 120), { speed: 120 }],
		[line(40, 230, 180, 120), { speed: 400 }],
		[(u) => ({ x: 230 + 140 * u, y: 170 + 45 * Math.sin(u * Math.PI * 2.5) }), { speed: 150 }],
		[(u) => ({ x: 300 + 40 * Math.cos(u * Math.PI * 2), y: 75 + 40 * Math.sin(u * Math.PI * 2) }), { speed: 300 }],
		[(u) => ({ x: 40 + 180 * u, y: 70 + 25 * Math.sin(u * Math.PI * 4) }), { speed: 700 }],
		[line(240, 70, 240, 70.01), { speed: 5 }],
		[(u) => ({ x: 150 + 70 * u, y: 40 + 30 * u * u }), { speed: 120, width: 5 }],
		[(u) => ({ x: 150 + 70 * u, y: 25 + 30 * u * u }), { speed: 120, width: 16 }],
	];
	const events = [];
	let t = t0;
	list.forEach(([path, options], i) => {
		const s = stroke(1000 + i, t, path, options);
		events.push(...s.events);
		t = s.end + 0.15;
	});
	return { events, end: t };
}

/** A sprinkle held at (x, y) for `seconds`, the pinch drifting slightly, events at `hz`. */
export function hold(id, t0, x, y, seconds, { hz = 60, width = 16, pressure = 1 } = {}) {
	const events = [];
	const n = Math.max(1, Math.round(seconds * hz));
	for (let i = 0; i <= n; i++) {
		const u = i / n;
		events.push({
			t: t0 + u * seconds,
			stroke: id,
			phase: i === 0 ? "down" : i === n ? "up" : "move",
			gesture: "sprinkle",
			x: x + 0.6 * Math.sin(u * 17),
			y: y + 0.6 * Math.cos(u * 13),
			width,
			pressure,
		});
	}
	return { events, end: t0 + seconds };
}

/**
 * The gesture test picture: fingertip lines to work on, a palm sweep across them, a side push building a wall, a
 * slow and a fast palm, a sprinkle covering a cut, a sprinkled line.
 */
export function gestureSequence(t0) {
	const parts = [
		() => [line(20, 215, 380, 215), { speed: 150 }],
		() => [line(20, 195, 380, 195), { speed: 150 }],
		() => [line(20, 175, 380, 175), { speed: 150 }],
		() => [line(60, 230, 60, 150), { speed: 150 }],
		// Palm sweeps: slow across the lines, fast below.
		() => [line(110, 240, 190, 140), { speed: 120, width: 70, gesture: "palm" }],
		() => [(u) => ({ x: 30 + 150 * u, y: 95 + 18 * Math.sin(u * Math.PI) }), { speed: 500, width: 55, gesture: "palm" }],
		// Side push: a wall built from the right, then a short curved push.
		() => [line(390, 150, 250, 150), { speed: 140, width: 80, gesture: "side" }],
		() => [(u) => ({ x: 230 + 60 * u, y: 40 + 40 * u * u }), { speed: 200, width: 50, gesture: "side" }],
		// A fingertip cut to be covered.
		() => [line(320, 30, 370, 110), { speed: 150, width: 10 }],
	];
	const events = [];
	let t = t0;
	parts.forEach((make, i) => {
		const [path, options] = make();
		const s = stroke(2000 + i, t, path, options);
		events.push(...s.events);
		t = s.end + 0.15;
	});
	// Cover the middle of the cut with sand, and pour a line.
	const h = hold(2100, t, 345, 70, 2.5, { width: 18 });
	events.push(...h.events);
	t = h.end + 0.15;
	const pour = stroke(2101, t, line(200, 20, 290, 20), { speed: 40, width: 8, gesture: "sprinkle" });
	events.push(...pour.events);
	t = pour.end + 0.15;
	return { events, end: t };
}

/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * `count` random strokes: lines and curves anywhere on the plate (edges included), random speeds and widths. With
 * `gestures`, each stroke picks one of them (widths in each gesture's range).
 */
export function randomStrokes(count, t0, seed = 7, gestures = null) {
	const r = rng(seed);
	const events = [];
	let t = t0;
	for (let i = 0; i < count; i++) {
		const x0 = r() * 400;
		const y0 = r() * 250;
		const x1 = r() * 400;
		const y1 = r() * 250;
		const bend = (r() - 0.5) * 120;
		const path = (u) => ({
			x: Math.min(Math.max(x0 + (x1 - x0) * u + bend * Math.sin(u * Math.PI), 0), 400),
			y: Math.min(Math.max(y0 + (y1 - y0) * u + bend * 0.5 * Math.sin(u * Math.PI * 2), 0), 250),
		});
		const speed = 40 + r() * 900;
		const width = 4 + r() * 16;
		const hz = 60 + r() * 60;
		let s;
		const gesture = gestures ? gestures[Math.floor(r() * gestures.length)] : "fingertip";
		if (gesture === "fingertip") s = stroke(5000 + i, t, path, { speed, width, hz });
		else if (gesture === "sprinkle") {
			s = r() < 0.5
				? hold(5000 + i, t, x0, y0, 0.3 + r() * 1.5, { width: 6 + r() * 30, hz })
				: stroke(5000 + i, t, path, { speed: speed / 4, width: 6 + r() * 30, hz, gesture });
		} else s = stroke(5000 + i, t, path, { speed, width: 30 + r() * 100, hz, gesture });
		events.push(...s.events);
		t = s.end + 0.02;
	}
	return { events, end: t };
}
