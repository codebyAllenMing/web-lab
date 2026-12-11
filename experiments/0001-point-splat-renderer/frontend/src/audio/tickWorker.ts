// Copied unchanged from experiment 0002 (audio-clock-sync). No imports across experiments.
// A timer that lives in a Worker. Background-tab timer throttling applies to the
// page's main thread; this lets the experiment compare both.
// The page stops it with worker.terminate().
let id: ReturnType<typeof setInterval> | undefined;

self.onmessage = (e: MessageEvent<{ intervalMs: number }>) => {
	if (id !== undefined) clearInterval(id);
	id = setInterval(() => self.postMessage(0), e.data.intervalMs);
};
