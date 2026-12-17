// Renders the opening growth and one year into an mp4, frame by frame: every frame is set to its exact moment
// (Stage.setTimeline) and captured, so nothing depends on how fast the machine draws.
//
// Needs: the dev server running (`pnpm dev`, which provides window.__lab), Google Chrome, ffmpeg. No packages:
// Node 24 has WebSocket and fetch built in; Chrome is driven over the DevTools protocol.
//
//   node scripts/export-video.mjs [--seed 1] [--mode free|film] [--fps 30] [--from 0] [--to 69] [--crf 18]
//                                 [--out out/four-seasons-tree.mp4]
//
// Times are seconds of the timeline: 0 to 9 the tree grows (GROW_SECONDS in stage.ts), then 60 s of the year.

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

const GROW_SECONDS = 9;
const YEAR_SECONDS = 60;
const WIDTH = 1920;
const HEIGHT = 1080;

const { values } = parseArgs({
	options: {
		seed: { type: "string", default: "1" },
		// "free": the camera turning once a year, as in free mode; "film": the shot list.
		mode: { type: "string", default: "free" },
		fps: { type: "string", default: "30" },
		from: { type: "string", default: "0" },
		to: { type: "string", default: String(GROW_SECONDS + YEAR_SECONDS) },
		out: { type: "string", default: "out/four-seasons-tree.mp4" },
		// x264 quality: 18 is close to lossless (about 160 MB for 69 s: falling leaves and snow compress badly).
		// A higher number is smaller.
		crf: { type: "string", default: "18" },
		url: { type: "string", default: "https://localhost:30004/" },
		chrome: { type: "string", default: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" },
	},
});
const fps = Number(values.fps);
const from = Number(values.from);
const to = Number(values.to);
const frames = Math.round((to - from) * fps);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Chrome, headless, with its own throwaway profile.
const port = 9400 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "four-seasons-export-"));
const chrome = spawn(
	values.chrome,
	[
		"--headless=new",
		`--remote-debugging-port=${port}`,
		`--user-data-dir=${profile}`,
		"--use-angle=metal",
		"about:blank",
	],
	{ stdio: "ignore" },
);

let version;
for (let i = 0; i < 100 && !version; i++) {
	try {
		version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
	} catch {
		await sleep(100);
	}
}
if (!version) throw new Error("Chrome did not start");

const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve));
let nextId = 0;
let sessionId;
const pending = new Map();
ws.addEventListener("message", (event) => {
	const message = JSON.parse(event.data);
	if (message.id && pending.has(message.id)) {
		pending.get(message.id)(message);
		pending.delete(message.id);
	}
});
const send = (method, params = {}, session = sessionId) =>
	new Promise((resolve, reject) => {
		const id = ++nextId;
		pending.set(id, (message) =>
			message.error ? reject(new Error(message.error.message)) : resolve(message.result),
		);
		ws.send(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }));
	});
const evaluate = async (expression) => {
	const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
	if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
	return result.result.value;
};

const { targetId } = await send("Target.createTarget", { url: "about:blank" }, undefined);
({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }, undefined));
await send("Page.enable");
await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false });

// The scene alone, paused, no opening of its own: the timeline below decides every frame.
const page = new URL(values.url);
page.search = new URLSearchParams({
	seed: values.seed,
	clean: "1",
	play: "0",
	grow: "0",
	...(values.mode === "film" ? { mode: "film" } : {}),
}).toString();
await send("Page.navigate", { url: page.toString() });
let ready = false;
for (let i = 0; i < 300 && !ready; i++) {
	await sleep(100);
	ready = await evaluate("!!(window.__lab && window.__lab.isReady())").catch(() => false);
}
if (!ready) throw new Error(`the page did not get ready; is the dev server running at ${values.url}?`);

// ffmpeg reads PNG frames from a pipe: nothing is written to disk but the video.
mkdirSync(dirname(values.out), { recursive: true });
const ffmpeg = spawn(
	"ffmpeg",
	[
		"-y",
		"-loglevel", "error",
		"-f", "image2pipe",
		"-framerate", String(fps),
		"-c:v", "png",
		"-i", "-",
		"-c:v", "libx264",
		"-preset", "slow",
		"-crf", values.crf,
		"-pix_fmt", "yuv420p",
		"-movflags", "+faststart",
		values.out,
	],
	{ stdio: ["pipe", "inherit", "inherit"] },
);
const done = new Promise((resolve, reject) =>
	ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`)))),
);

const started = Date.now();
for (let i = 0; i < frames; i++) {
	const seconds = from + i / fps;
	// Set the moment, then let two frames draw it (the first may still show the previous moment).
	await evaluate(
		`window.__lab.setTimeline(${seconds}); ` +
			"new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
	);
	const { data } = await send("Page.captureScreenshot", { format: "png" });
	if (!ffmpeg.stdin.write(Buffer.from(data, "base64"))) {
		await new Promise((resolve) => ffmpeg.stdin.once("drain", resolve));
	}
	if ((i + 1) % (fps * 5) === 0 || i + 1 === frames) {
		const elapsed = (Date.now() - started) / 1000;
		const left = (elapsed / (i + 1)) * (frames - i - 1);
		console.log(`${i + 1}/${frames} frames, ${elapsed.toFixed(0)} s, about ${left.toFixed(0)} s left`);
	}
}
ffmpeg.stdin.end();
await done;
ws.close();
// Chrome writes to its profile until it has exited.
const exited = new Promise((resolve) => chrome.once("exit", resolve));
chrome.kill();
await exited;
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
console.log(`wrote ${values.out}: ${frames} frames, ${(frames / fps).toFixed(1)} s at ${fps} fps, ${WIDTH}x${HEIGHT}`);
