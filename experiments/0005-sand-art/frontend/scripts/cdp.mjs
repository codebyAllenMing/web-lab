// Headless Chrome over the DevTools protocol, no packages (Node 24 has WebSocket and fetch built in).
// Chrome is killed with SIGKILL on every exit of the script: after a SIGTERM Node may exit first and leave Chrome
// rendering in the background, which ruins later measurements.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export async function openPage({ url, width = 1600, height = 1000, dpr = 1 }) {
	const port = 9400 + Math.floor(Math.random() * 500);
	const profile = mkdtempSync(join(tmpdir(), "sand-art-"));
	const chrome = spawn(
		CHROME,
		[
			"--headless=new",
			`--remote-debugging-port=${port}`,
			`--user-data-dir=${profile}`,
			"--use-angle=metal",
			"--ignore-certificate-errors",
			"--disable-background-timer-throttling",
			"--disable-renderer-backgrounding",
			"about:blank",
		],
		{ stdio: "ignore" },
	);
	const kill = () => {
		if (chrome.exitCode === null) chrome.kill("SIGKILL");
		try {
			rmSync(profile, { recursive: true, force: true });
		} catch {
			// Chrome may still hold files for a moment; the profile is in the temporary folder.
		}
	};
	process.on("exit", kill);
	for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(1));
	process.on("uncaughtException", (e) => {
		console.error(e);
		process.exit(1);
	});
	process.on("unhandledRejection", (e) => {
		console.error(e);
		process.exit(1);
	});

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
	const pageLog = [];
	ws.addEventListener("message", (event) => {
		const message = JSON.parse(event.data);
		if (message.id && pending.has(message.id)) {
			pending.get(message.id)(message);
			pending.delete(message.id);
			return;
		}
		const { method, params } = message;
		if (method === "Runtime.consoleAPICalled") {
			// Errors and warnings only, printed at once: three.js reports a shader that fails to compile with
			// console.error and carries on drawing nothing, which otherwise passes unnoticed.
			if (params.type === "error" || params.type === "warning") {
				const line = `page console.${params.type}: ${params.args.map((a) => a.value ?? a.description).join(" ")}`;
				pageLog.push(line);
				console.error(line.slice(0, 2000));
			}
		} else if (method === "Runtime.exceptionThrown") {
			const d = params.exceptionDetails;
			pageLog.push(`exception: ${d.exception?.description ?? d.text}`);
		} else if (method === "Log.entryAdded" && params.entry.level === "error") {
			pageLog.push(`${params.entry.source}: ${params.entry.text}`);
		}
	});
	const send = (method, params = {}, session = sessionId) =>
		new Promise((resolve, reject) => {
			const id = ++nextId;
			pending.set(id, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
			ws.send(JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) }));
		});
	const failure = (what) =>
		new Error(`${what}\npage messages:\n  ${pageLog.slice(-20).join("\n  ") || "(none)"}`);
	const evaluate = async (expression) => {
		const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (result.exceptionDetails) {
			const d = result.exceptionDetails;
			throw failure(d.exception?.description ?? d.text);
		}
		return result.result.value;
	};

	const { targetId } = await send("Target.createTarget", { url: "about:blank" }, undefined);
	({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }, undefined));
	await send("Page.enable");
	await send("Runtime.enable");
	await send("Log.enable");
	const setViewport = (w, h, scale) =>
		send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile: false });
	await setViewport(width, height, dpr);
	await send("Page.navigate", { url });
	let ready = false;
	for (let i = 0; i < 300 && !ready; i++) {
		await sleep(100);
		ready = await evaluate("!!(window.__lab && window.__lab.ready())").catch(() => false);
	}
	if (!ready) throw failure(`the page did not get ready; is the dev server running at ${url}?`);

	/** PNG of a region in CSS pixels at the device scale factor (scale 1 = 100 % of device pixels). */
	const screenshot = async (clip) => {
		const { data } = await send("Page.captureScreenshot", {
			format: "png",
			...(clip ? { clip: { ...clip, scale: 1 } } : {}),
			captureBeyondViewport: false,
		});
		return Buffer.from(data, "base64");
	};
	const close = () => {
		try {
			ws.close();
		} catch {
			// already closed
		}
		kill();
	};
	return { send, evaluate, screenshot, setViewport, close, pageLog };
}
