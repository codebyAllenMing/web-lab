// Stroke input as data. Everything that moves sand enters the simulation as a list of these events; pointer handlers
// only produce events, they never touch the simulation. A recorded list replayed through `SandSim.feed` gives the same
// sand (same machine and GPU), because the simulation consumes the events at fixed steps.

/**
 * fingertip: a round cut with ridges. palm: a wide, soft sweep. side: the side of the hand, a blade across the path
 * that pushes sand into a wall. sprinkle: sand falling from a pinch, added to the plate.
 */
export type Gesture = "fingertip" | "palm" | "side" | "sprinkle";

export const GESTURES: readonly Gesture[] = ["fingertip", "palm", "side", "sprinkle"];

export type StrokePhase = "down" | "move" | "up";

export interface StrokeEvent {
	/** Simulation time in seconds. Events of one stroke must not go back in time. */
	t: number;
	/** Which stroke (one contact from down to up). */
	stroke: number;
	phase: StrokePhase;
	/** Fixed for a stroke: the gesture of its "down" event counts. */
	gesture: Gesture;
	/** Position on the plate in millimetres, origin bottom-left, y up. */
	x: number;
	y: number;
	/**
	 * Millimetres: fingertip contact width; palm width; side: length of the blade (the hand's edge); sprinkle:
	 * diameter of the spot the sand falls on.
	 */
	width: number;
	/** 0..1; a mouse reports 1. For a sprinkle it scales how fast sand falls. */
	pressure: number;
}

/** Plate size in millimetres (16:10). */
export const PLATE_W = 400;
export const PLATE_H = 250;

/** Width limits per gesture, millimetres. */
export const WIDTH_RANGE: Record<Gesture, [number, number]> = {
	fingertip: [3, 25],
	palm: [30, 130],
	side: [30, 130],
	sprinkle: [6, 40],
};
