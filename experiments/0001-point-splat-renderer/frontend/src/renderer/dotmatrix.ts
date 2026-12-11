// Dot-matrix output: every low-resolution pixel becomes one round "LED" on the visible canvas.
//
// Two implementations, switchable for measurement:
//   "mask": putImageData on a small canvas -> one nearest-neighbour upscale -> one mask blit
//   "arcs": one fillStyle + arc + fill per cell (the obvious version)

export type DotMode = "mask" | "arcs";

export interface DotMatrix {
	image: ImageData;
	draw(mode: DotMode): void;
}

/**
 * `cssWidth` is the wanted canvas width in CSS pixels. The cell is a whole number of device pixels,
 * so the real width is the nearest size that keeps every dot identical.
 */
export function createDotMatrix(canvas: HTMLCanvasElement, cols: number, rows: number, cssWidth: number): DotMatrix {
	const dpr = window.devicePixelRatio;
	const cell = Math.max(2, Math.round((cssWidth * dpr) / cols));
	canvas.width = cols * cell;
	canvas.height = rows * cell;
	canvas.style.width = `${(cols * cell) / dpr}px`;
	canvas.style.height = `${(rows * cell) / dpr}px`;
	const ctx = canvas.getContext("2d")!;

	const low = document.createElement("canvas");
	low.width = cols;
	low.height = rows;
	const lowCtx = low.getContext("2d")!;
	const image = lowCtx.createImageData(cols, rows);

	// Pre-rendered mask: an opaque disc per cell, transparent elsewhere.
	const mask = document.createElement("canvas");
	mask.width = canvas.width;
	mask.height = canvas.height;
	const maskCtx = mask.getContext("2d")!;
	const radius = cell * 0.43;
	maskCtx.fillStyle = "#fff";
	maskCtx.beginPath();
	for (let y = 0; y < rows; y++) {
		for (let x = 0; x < cols; x++) {
			const cx = (x + 0.5) * cell;
			const cy = (y + 0.5) * cell;
			maskCtx.moveTo(cx + radius, cy);
			maskCtx.arc(cx, cy, radius, 0, Math.PI * 2);
		}
	}
	maskCtx.fill();

	function drawMask(): void {
		lowCtx.putImageData(image, 0, 0);
		ctx.imageSmoothingEnabled = false;
		ctx.globalCompositeOperation = "copy";
		ctx.drawImage(low, 0, 0, canvas.width, canvas.height);
		ctx.globalCompositeOperation = "destination-in";
		ctx.drawImage(mask, 0, 0);
	}

	function drawArcs(): void {
		const data = image.data;
		ctx.globalCompositeOperation = "source-over";
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		for (let y = 0; y < rows; y++) {
			for (let x = 0; x < cols; x++) {
				const o = (y * cols + x) * 4;
				ctx.fillStyle = `rgb(${data[o]},${data[o + 1]},${data[o + 2]})`;
				ctx.beginPath();
				ctx.arc((x + 0.5) * cell, (y + 0.5) * cell, radius, 0, Math.PI * 2);
				ctx.fill();
			}
		}
	}

	return {
		image,
		draw(mode) {
			if (mode === "mask") drawMask();
			else drawArcs();
		},
	};
}
