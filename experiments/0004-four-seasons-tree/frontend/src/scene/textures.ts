// Small pictures drawn on a canvas at load time. RGB is a brightness pattern that each item's tint multiplies;
// alpha is the outline.

import { CanvasTexture, NoColorSpace } from "three";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
	const c = document.createElement("canvas");
	c.width = w;
	c.height = h;
	return [c, c.getContext("2d")!];
}

function texture(c: HTMLCanvasElement): CanvasTexture {
	const t = new CanvasTexture(c);
	t.colorSpace = NoColorSpace;
	t.anisotropy = 4;
	return t;
}

/** Tip at the top (flipY puts the canvas top at v = 1, the far end of the quad), petiole at the bottom. */
export function createLeafTexture(): CanvasTexture {
	const w = 64;
	const h = 128;
	const [c, ctx] = canvas(w, h);
	const outline = new Path2D();
	outline.moveTo(w / 2, 2);
	outline.bezierCurveTo(w * 0.78, h * 0.18, w * 0.98, h * 0.45, w * 0.9, h * 0.68);
	outline.bezierCurveTo(w * 0.82, h * 0.86, w * 0.62, h * 0.95, w / 2, h - 3);
	outline.bezierCurveTo(w * 0.38, h * 0.95, w * 0.18, h * 0.86, w * 0.1, h * 0.68);
	outline.bezierCurveTo(w * 0.02, h * 0.45, w * 0.22, h * 0.18, w / 2, 2);

	const fill = ctx.createLinearGradient(0, 0, w, 0);
	fill.addColorStop(0, "#c8c8c8");
	fill.addColorStop(0.5, "#f2f2f2");
	fill.addColorStop(1, "#c8c8c8");
	ctx.fillStyle = fill;
	ctx.fill(outline);

	ctx.save();
	ctx.clip(outline);
	ctx.strokeStyle = "#ffffff";
	ctx.lineWidth = 2;
	ctx.beginPath();
	ctx.moveTo(w / 2, h);
	ctx.lineTo(w / 2, 4);
	ctx.stroke();
	ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
	ctx.lineWidth = 1;
	for (let k = 1; k <= 6; k++) {
		const y = h - k * h * 0.13;
		ctx.beginPath();
		ctx.moveTo(w / 2, y);
		ctx.lineTo(w * 0.12, y - h * 0.1);
		ctx.moveTo(w / 2, y);
		ctx.lineTo(w * 0.88, y - h * 0.1);
		ctx.stroke();
	}
	ctx.restore();
	return texture(c);
}

/** One petal, the notch at its tip: an ellipse with a small bite out of the top. */
function petalPath(cx: number, cy: number, length: number, width: number, angle: number): Path2D {
	const path = new Path2D();
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	// Local frame: base at (0, 0), tip at (0, -length).
	const pt = (x: number, y: number): [number, number] => [cx + x * cos - y * sin, cy + x * sin + y * cos];
	const w = width / 2;
	const l = length;
	path.moveTo(...pt(0, 0));
	path.bezierCurveTo(...pt(w * 1.1, -l * 0.25), ...pt(w * 1.15, -l * 0.85), ...pt(w * 0.35, -l));
	path.lineTo(...pt(0, -l * 0.9));
	path.lineTo(...pt(-w * 0.35, -l));
	path.bezierCurveTo(...pt(-w * 1.15, -l * 0.85), ...pt(-w * 1.1, -l * 0.25), ...pt(0, 0));
	return path;
}

function flower(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, turn: number) {
	for (let k = 0; k < 5; k++) {
		const angle = turn + (k / 5) * Math.PI * 2;
		const path = petalPath(cx, cy, r, r * 0.8, angle);
		const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
		g.addColorStop(0, "#d8a0b0");
		g.addColorStop(0.35, "#f4e4ea");
		g.addColorStop(1, "#ffffff");
		ctx.fillStyle = g;
		ctx.fill(path);
		ctx.strokeStyle = "rgba(200, 160, 170, 0.6)";
		ctx.lineWidth = 0.8;
		ctx.stroke(path);
	}
	// Stamens and the deep pink eye.
	ctx.fillStyle = "#a8305a";
	ctx.beginPath();
	ctx.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = "#e8c060";
	for (let k = 0; k < 10; k++) {
		const a = (k / 10) * Math.PI * 2 + turn;
		ctx.beginPath();
		ctx.arc(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3, r * 0.05, 0, Math.PI * 2);
		ctx.fill();
	}
}

/** A bunch of three flowers, centred on the quad. */
export function createBlossomTexture(): CanvasTexture {
	const s = 128;
	const [c, ctx] = canvas(s, s);
	flower(ctx, s * 0.34, s * 0.62, s * 0.2, 0.3);
	flower(ctx, s * 0.66, s * 0.6, s * 0.19, 1.1);
	flower(ctx, s * 0.5, s * 0.34, s * 0.21, 0.7);
	return texture(c);
}

/** One loose petal, base at the bottom. */
export function createPetalTexture(): CanvasTexture {
	const w = 32;
	const h = 48;
	const [c, ctx] = canvas(w, h);
	const path = petalPath(w / 2, h - 2, h - 4, w * 0.85, 0);
	const g = ctx.createLinearGradient(0, h, 0, 0);
	g.addColorStop(0, "#e6c0cc");
	g.addColorStop(0.4, "#fbf0f3");
	g.addColorStop(1, "#ffffff");
	ctx.fillStyle = g;
	ctx.fill(path);
	return texture(c);
}

/** A soft round flake for point sprites. */
export function createFlakeTexture(): CanvasTexture {
	const s = 32;
	const [c, ctx] = canvas(s, s);
	const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
	g.addColorStop(0, "rgba(255, 255, 255, 1)");
	g.addColorStop(0.5, "rgba(255, 255, 255, 0.9)");
	g.addColorStop(1, "rgba(255, 255, 255, 0)");
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, s, s);
	return texture(c);
}
