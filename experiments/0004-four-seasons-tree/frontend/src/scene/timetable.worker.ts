// Builds the timetables of a tree off the main thread: about 1.8 s of placing and light grids that would otherwise
// freeze the opening growth. The tree is grown again here from the seed; the same seed gives the same tree.

import { blossomPlacement, leafPlacement, placeFoliage } from "@/scene/foliage";
import { seasons } from "@/scene/seasons";
import { blockingArea, PETALS } from "@/scene/sizes";
import { blossomTimetable, leafTimetable, petalTimetable, type TimedSet } from "@/scene/timetable";
import { growTree } from "@/scene/tree";

export type TimetableRequest = { id: number; seed: number };
export type TimetableResult = { id: number; leaves: TimedSet; blossoms: TimedSet; petals: TimedSet; ms: number };

function buffers(set: TimedSet): ArrayBuffer[] {
	return [set.matrices, set.crown, set.tintA, set.tintB, set.times, set.fall, set.light, set.lightGround].map(
		(a) => a.buffer as ArrayBuffer,
	);
}

self.onmessage = (event: MessageEvent<TimetableRequest>) => {
	const { id, seed } = event.data;
	const start = performance.now();
	const suns = {
		spring: seasons.spring.sunDirection,
		summer: seasons.summer.sunDirection,
		autumn: seasons.autumn.sunDirection,
	};
	const tree = growTree(seed);
	const leafSet = placeFoliage(tree, seed, "leaves", leafPlacement);
	const blossomSet = placeFoliage(tree, seed, "blossoms", blossomPlacement);
	const leaves = leafTimetable(leafSet, seed, blockingArea.leaf, suns);
	const bunches = blossomTimetable(blossomSet, seed, blockingArea.blossom, suns);
	const petals = petalTimetable(blossomSet, bunches, seed, PETALS, blockingArea.blossom, suns);
	const result: TimetableResult = { id, leaves, blossoms: bunches.set, petals, ms: performance.now() - start };
	self.postMessage(result, { transfer: [...buffers(leaves), ...buffers(bunches.set), ...buffers(petals)] });
};
