// The wire of the light string. The bulbs themselves are emissive (particles/bulbs.ts) and the
// light they cast is the eight "bulbs" channels (lighting.ts); the path is in ../string.ts.

import type { V3 } from "@/renderer/math";
import type { PointBuilder } from "@/scene/builder";
import { MANTEL_SAMPLES, STRING_POLYLINE } from "@/scene/string";

export function buildLights(b: PointBuilder): void {
	b.object("lights", () => {
		const wire: V3 = [0.05, 0.09, 0.05];
		const towardsCamera: V3 = [0, 0.3, 0.95];
		// One small point every few path samples; a tube would be thinner than a pixel anyway.
		for (let i = MANTEL_SAMPLES; i < STRING_POLYLINE.length; i += 2) b.point(STRING_POLYLINE[i], towardsCamera, wire, 0.014);
	});
}
