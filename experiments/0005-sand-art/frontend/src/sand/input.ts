import { PLATE_H, PLATE_W, WIDTH_RANGE, type Gesture, type StrokeEvent } from "@/sand/strokes";

/** How far a contact may wander (mm) and still count as held still. */
const STILL_MM = 1.5;
/** Holding still this long (s) turns a press into a sprinkle. */
const HOLD_S = 0.45;

/** What the hand is doing, for its shadow: a pose, not part of the simulation. */
export interface HandState {
	visible: boolean;
	/** Touching the sand (a stroke in progress). */
	down: boolean;
	gesture: Gesture;
	/** Contact point, plate mm. */
	x: number;
	y: number;
	width: number;
	/** Stroke in progress (for the blade's direction), or 0. */
	stroke: number;
}

interface Contact {
	x: number;
	y: number;
}

/**
 * Pointer input to StrokeEvents. The rules:
 * - mouse: left = fingertip; right button or Shift = palm; middle button or Alt = side of the hand; holding the left
 *   button still for 0.45 s = sprinkle (the pinch then follows the pointer); the wheel changes the width of the
 *   gesture in use (or of the one the modifier keys select).
 * - touch: one finger = fingertip, held still = sprinkle; two fingers = palm (their distance is the palm's width,
 *   the midpoint its centre); three fingers = side of the hand (the widest pair gives the length). A stroke ends when
 *   any of its fingers lifts; nothing new starts until all are lifted.
 * A press is undecided until it moves (fingertip) or is held (sprinkle); its events are fed when decided.
 */
export class GestureInput {
	readonly hand: HandState = { visible: false, down: false, gesture: "fingertip", x: 0, y: 0, width: 9, stroke: 0 };
	readonly widths: Record<Gesture, number> = { fingertip: 9, palm: 80, side: 80, sprinkle: 16 };

	private nextStroke = 1;
	private readonly touches = new Map<number, Contact>();
	/** The touches that make up the current touch gesture, in order of arrival. */
	private group: number[] = [];
	/** Touch: all fingers must lift before a new gesture. */
	private spent = false;
	private mode: Gesture | "pending" | null = null;
	private stroke = 0;
	private pressAt = { x: 0, y: 0, t: 0 };
	private mousePointer: number | null = null;
	private readonly disposers: (() => void)[] = [];

	private readonly canvas: HTMLCanvasElement;
	private readonly toPlate: (cx: number, cy: number) => { x: number; y: number; inside: boolean };
	private readonly clock: () => number;
	private readonly feed: (events: StrokeEvent[]) => void;

	constructor(
		canvas: HTMLCanvasElement,
		toPlate: (cx: number, cy: number) => { x: number; y: number; inside: boolean },
		clock: () => number,
		feed: (events: StrokeEvent[]) => void,
	) {
		this.canvas = canvas;
		this.toPlate = toPlate;
		this.clock = clock;
		this.feed = feed;
		this.listen();
	}

	/** Called every frame: a press held still long enough becomes a sprinkle. */
	update() {
		if (this.mode === "pending" && this.clock() - this.pressAt.t >= HOLD_S) {
			this.begin("sprinkle", this.pressAt.x, this.pressAt.y);
		}
	}

	private event(phase: StrokeEvent["phase"], x: number, y: number, pressure = 1): StrokeEvent {
		const gesture = this.mode as Gesture;
		return {
			t: this.clock(),
			stroke: this.stroke,
			phase,
			gesture,
			x: Math.min(Math.max(x, 0), PLATE_W),
			y: Math.min(Math.max(y, 0), PLATE_H),
			width: this.widths[gesture],
			pressure,
		};
	}

	private begin(gesture: Gesture, x: number, y: number) {
		this.mode = gesture;
		this.stroke = this.nextStroke++;
		this.feed([this.event("down", x, y)]);
		this.setHand(x, y, true);
	}

	private move(x: number, y: number, pressure = 1) {
		if (this.mode === "pending") {
			if (Math.hypot(x - this.pressAt.x, y - this.pressAt.y) < STILL_MM) return;
			this.begin("fingertip", this.pressAt.x, this.pressAt.y);
		}
		if (!this.mode) return;
		this.feed([this.event("move", x, y, pressure)]);
		this.setHand(x, y, true);
	}

	private end(x: number, y: number) {
		if (this.mode === "pending") {
			// A tap: a fingertip dimple.
			this.begin("fingertip", this.pressAt.x, this.pressAt.y);
		}
		if (this.mode) this.feed([this.event("up", x, y)]);
		this.mode = null;
		this.stroke = 0;
		this.hand.down = false;
		this.hand.stroke = 0;
	}

	private press(x: number, y: number) {
		this.mode = "pending";
		this.pressAt = { x, y, t: this.clock() };
		this.setHand(x, y, true);
		this.hand.gesture = "fingertip";
	}

	private setHand(x: number, y: number, down: boolean) {
		const h = this.hand;
		h.visible = true;
		h.down = down;
		h.x = Math.min(Math.max(x, 0), PLATE_W);
		h.y = Math.min(Math.max(y, 0), PLATE_H);
		if (this.mode && this.mode !== "pending") h.gesture = this.mode;
		h.width = this.widths[h.gesture];
		h.stroke = this.stroke;
	}

	/** Gesture a mouse press or hover selects. */
	private mouseGesture(button: number, shift: boolean, alt: boolean): Gesture {
		if (button === 2 || shift) return "palm";
		if (button === 1 || alt) return "side";
		return "fingertip";
	}

	private touchGroup() {
		const pts = this.group.map((id) => this.touches.get(id)!).filter(Boolean);
		let x = 0;
		let y = 0;
		for (const p of pts) {
			x += p.x;
			y += p.y;
		}
		x /= pts.length;
		y /= pts.length;
		let spread = 0;
		for (let i = 0; i < pts.length; i++)
			for (let j = i + 1; j < pts.length; j++)
				spread = Math.max(spread, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
		return { x, y, spread };
	}

	private clampWidth(g: Gesture, w: number) {
		const [lo, hi] = WIDTH_RANGE[g];
		return Math.min(Math.max(w, lo), hi);
	}

	private listen() {
		const c = this.canvas;
		const plate = (e: PointerEvent | MouseEvent) => this.toPlate(e.clientX, e.clientY);

		const down = (e: PointerEvent) => {
			const p = plate(e);
			if (e.pointerType === "touch") {
				e.preventDefault();
				c.setPointerCapture(e.pointerId);
				this.touches.set(e.pointerId, { x: p.x, y: p.y });
				if (this.spent || this.group.length >= 3) return;
				if (this.group.length === 0 && !p.inside) return;
				this.group.push(e.pointerId);
				if (this.group.length === 1) {
					this.press(p.x, p.y);
					return;
				}
				// A second or third finger: what the first ones did ends, the wider gesture starts.
				if (this.mode && this.mode !== "pending") this.feed([this.event("up", this.hand.x, this.hand.y)]);
				const g = this.touchGroup();
				const gesture: Gesture = this.group.length === 2 ? "palm" : "side";
				this.widths[gesture] = this.clampWidth(gesture, g.spread);
				this.begin(gesture, g.x, g.y);
				return;
			}
			if (this.mousePointer !== null || !p.inside) return;
			e.preventDefault();
			c.setPointerCapture(e.pointerId);
			this.mousePointer = e.pointerId;
			const gesture = e.pointerType === "pen" ? "fingertip" : this.mouseGesture(e.button, e.shiftKey, e.altKey);
			if (gesture === "fingertip") this.press(p.x, p.y);
			else this.begin(gesture, p.x, p.y);
		};

		const move = (e: PointerEvent) => {
			if (e.pointerType === "touch") {
				const t = this.touches.get(e.pointerId);
				if (!t) return;
				const list = e.getCoalescedEvents?.() ?? [];
				for (const q of list.length ? list : [e]) {
					const p = plate(q);
					t.x = p.x;
					t.y = p.y;
					if (!this.group.includes(e.pointerId) || this.spent) continue;
					if (this.mode === "palm" || this.mode === "side") {
						const g = this.touchGroup();
						this.widths[this.mode] = this.clampWidth(this.mode, g.spread);
						this.move(g.x, g.y);
					} else {
						this.move(p.x, p.y);
					}
				}
				return;
			}
			const p = plate(e);
			if (e.pointerId !== this.mousePointer) {
				// Hovering: the hand follows, posed by the modifier keys.
				if (e.pointerType === "mouse" && e.buttons === 0) {
					this.hand.gesture = this.mouseGesture(0, e.shiftKey, e.altKey);
					this.setHand(p.x, p.y, false);
				}
				return;
			}
			const pressure = e.pointerType === "pen" ? Math.max(e.pressure, 0.05) : 1;
			const list = e.getCoalescedEvents?.() ?? [];
			for (const q of list.length ? list : [e]) {
				const pq = plate(q);
				this.move(pq.x, pq.y, pressure);
			}
		};

		const up = (e: PointerEvent) => {
			const p = plate(e);
			if (e.pointerType === "touch") {
				this.touches.delete(e.pointerId);
				if (this.group.includes(e.pointerId) && !this.spent) {
					const at = this.group.length > 1 ? this.touchGroup() : p;
					this.end(at.x, at.y);
					this.spent = true;
				}
				if (this.touches.size === 0) {
					this.group = [];
					this.spent = false;
					this.hand.visible = false;
				}
				return;
			}
			if (e.pointerId !== this.mousePointer) return;
			this.mousePointer = null;
			this.end(p.x, p.y);
			this.setHand(p.x, p.y, false);
		};

		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			const g: Gesture =
				this.mode && this.mode !== "pending" ? this.mode : this.mouseGesture(0, e.shiftKey, e.altKey);
			this.widths[g] = this.clampWidth(g, this.widths[g] * Math.exp(-e.deltaY * 0.0015));
			this.hand.width = this.widths[this.hand.gesture];
			// A stroke in progress takes the new width at once.
			if (this.mode && this.mode !== "pending") this.move(this.hand.x, this.hand.y);
		};

		const leave = (e: PointerEvent) => {
			if (e.pointerType === "mouse" && this.mousePointer === null) this.hand.visible = false;
		};
		const key = (e: KeyboardEvent) => {
			if (!this.mode && this.hand.visible && !this.hand.down) {
				this.hand.gesture = this.mouseGesture(0, e.shiftKey, e.altKey);
				this.hand.width = this.widths[this.hand.gesture];
			}
		};
		const menu = (e: Event) => e.preventDefault();

		c.addEventListener("pointerdown", down);
		c.addEventListener("pointermove", move);
		c.addEventListener("pointerup", up);
		c.addEventListener("pointercancel", up);
		c.addEventListener("pointerleave", leave);
		c.addEventListener("wheel", wheel, { passive: false });
		c.addEventListener("contextmenu", menu);
		window.addEventListener("keydown", key);
		window.addEventListener("keyup", key);
		this.disposers.push(() => {
			c.removeEventListener("pointerdown", down);
			c.removeEventListener("pointermove", move);
			c.removeEventListener("pointerup", up);
			c.removeEventListener("pointercancel", up);
			c.removeEventListener("pointerleave", leave);
			c.removeEventListener("wheel", wheel);
			c.removeEventListener("contextmenu", menu);
			window.removeEventListener("keydown", key);
			window.removeEventListener("keyup", key);
		});
	}

	/** Forget contacts in progress (after a reset). */
	clear() {
		this.mode = null;
		this.stroke = 0;
		this.touches.clear();
		this.group = [];
		this.spent = false;
		this.mousePointer = null;
		this.hand.down = false;
	}

	dispose() {
		for (const d of this.disposers) d();
	}
}
