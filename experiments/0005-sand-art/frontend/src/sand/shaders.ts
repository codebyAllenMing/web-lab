// GLSL for the sand simulation and the lightbox. All programs are GLSL ES 3.00 (RawShaderMaterial + GLSL3).
// Heights are sand thickness in millimetres, stored in an R32F texture, one texel per grid cell.

const header = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/**
 * Fixed-point heights: every height and every amount of sand moved is a whole multiple of 2^-15 mm. Below 512 mm such
 * numbers add and subtract exactly in float32, so moving sand neither creates nor destroys any, whatever the rounding
 * or the order of operations (blending order, compiler reassociation). Rounding the flux of a pair from |d| keeps it
 * exactly antisymmetric. Without this, slumping gained mass steadily: a flux below half an ulp of the higher cell
 * vanished from it but arrived in the lower one, whose ulp is finer.
 */
const fixed = /* glsl */ `
const float Q = 32768.0;
float qz(float x) {
	return floor(x * Q + 0.5) / Q;
}
float qfloor(float x) {
	return floor(x * Q) / Q;
}
`;

/** Integer hashing: deterministic on every GPU that does 32-bit integer maths. */
const hash = /* glsl */ `
uint pcg(uint v) {
	uint state = v * 747796405u + 2891336453u;
	uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
	return (word >> 22u) ^ word;
}
float hash3(ivec2 c, uint s) {
	return float(pcg(uint(c.x) + pcg(uint(c.y) + pcg(s)))) * (1.0 / 4294967296.0);
}
`;

/** Full-screen quad (PlaneGeometry 2x2). */
export const quadVertex = /* glsl */ `${header}
in vec3 position;
void main() {
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Starting layer: an even thickness with slight low-frequency unevenness (value-noise fbm, about 60 mm across). */
export const initFragment = /* glsl */ `${header}
${fixed}
${hash}
uniform float uBase;
uniform float uAmp;
uniform float uFine;
uniform float uDx;
uniform uint uSeed;
out vec4 outColor;
float vnoise(vec2 p, uint s) {
	vec2 i = floor(p);
	vec2 f = p - i;
	vec2 u = f * f * (3.0 - 2.0 * f);
	ivec2 c = ivec2(i) + 4096;
	float a = hash3(c, s);
	float b = hash3(c + ivec2(1, 0), s);
	float d = hash3(c + ivec2(0, 1), s);
	float e = hash3(c + ivec2(1, 1), s);
	return mix(mix(a, b, u.x), mix(d, e, u.x), u.y) * 2.0 - 1.0;
}
void main() {
	vec2 mm = gl_FragCoord.xy * uDx;
	float n = 0.55 * vnoise(mm / 70.0, uSeed) + 0.3 * vnoise(mm / 31.0, uSeed + 1u)
		+ 0.15 * vnoise(mm / 13.0, uSeed + 2u);
	// Millimetre-scale mottling of a hand-spread layer: far below the angle of repose, so it never slumps.
	float fine = 0.4 * vnoise(mm / 5.0, uSeed + 3u) + 0.35 * vnoise(mm / 2.2, uSeed + 4u)
		+ 0.25 * vnoise(mm / 1.0, uSeed + 5u);
	outColor = vec4(qz(uBase * (1.0 + uAmp * n + uFine * fine)), 0.0, 0.0, 1.0);
}
`;

/**
 * One cutting stamp: fingertip, palm or the side of the hand (uMode 0, 1, 2).
 * - fingertip: a capsule from uP0 to uP1; sand goes outward, perpendicular to the path and radial at the caps, a
 *   ridge just beyond the edge.
 * - palm: a disc of radius uR at uP1 that pushes what is under it forward (uDir), bent outward toward its sides, to
 *   just beyond its front edge: a bow wave that rides along and spills round the sides as soft mounds.
 * - side: a blade uHalf long on each side of the path, swept from uP0 to uP1 along uDir: what its face sweeps goes
 *   into an even band ahead of it (a wall that rides along), sand at its ends goes round them; nothing behind it moves.
 * The amount pass writes what each cell gives up; the removal subtracts it (blended in place) and the deposit (a
 * scatter of points) adds it where it lands. Stamps work in a window of the grid: local texel = global cell -
 * uOrigin; uOut is the size of the target texture.
 */
const stamp = /* glsl */ `
uniform vec2 uP0;
uniform vec2 uP1;
uniform float uR;
uniform int uMode;       // 0 fingertip, 1 palm, 2 side of the hand
uniform float uHalf;     // side: half the blade's length across the path
uniform vec2 uDir;       // palm, side: smoothed direction of motion (unit)
uniform float uRemove;
uniform float uSpread;
uniform float uJitter;
uniform float uFling;
uniform float uKeep;
uniform float uRim;      // the soft rim starts at uRim x uR
uniform float uRagged;   // rim raggedness, share of uR
uniform float uStreak;   // palm: streaks along the path, 0..1
uniform float uProfile;  // where removed sand lands: 0 a ridge (centre sand furthest), 1 an even band (a wall)
uniform uint uStroke;
uniform uint uSeed;
uniform float uDx;
uniform ivec2 uGrid;
uniform ivec2 uOrigin;
uniform ivec2 uOut;

// For a cell at p: the point c its sand leaves from, the outward direction n, the distance from the contact's core
// (for the rim), the direction along the edge, the lateral position across the path, and whether the contact
// touches it at all. For the palm, c is where the push leaves the disc and dist the distance from its centre.
bool contact(vec2 p, float h1, out vec2 c, out vec2 n, out float dist, out vec2 along, out float lateral) {
	if (uMode == 0) {
		vec2 d = uP1 - uP0;
		float len2 = dot(d, d);
		float s = len2 > 1e-8 ? clamp(dot(p - uP0, d) / len2, 0.0, 1.0) : 0.0;
		c = uP0 + d * s;
		vec2 v = p - c;
		dist = length(v);
		along = len2 > 1e-8 ? d * inversesqrt(len2) : vec2(1.0, 0.0);
		n = dist > 1e-4 ? v / dist : vec2(-along.y, along.x) * (h1 < 0.5 ? -1.0 : 1.0);
		lateral = dot(v, vec2(-along.y, along.x));
		return true;
	}
	vec2 t = uDir;
	vec2 side = vec2(-t.y, t.x);
	if (uMode == 1) {
		vec2 q = p - uP1;
		dist = length(q);
		lateral = dot(q, side);
		// Pushed forward, bent outward toward the sides; leaves the disc where that ray crosses its edge.
		n = normalize(t + side * (1.3 * lateral / uR));
		float b = dot(q, n);
		float s = -b + sqrt(max(b * b - dot(q, q) + uR * uR, 0.0));
		c = p + n * (s - uR);
		along = vec2(-n.y, n.x);
		return true;
	}
	vec2 mid = 0.5 * (uP0 + uP1);
	float hl = 0.5 * abs(dot(uP1 - uP0, t));
	vec2 lp = vec2(dot(p - mid, t), dot(p - mid, side));
	vec2 cl = clamp(lp, -vec2(hl, uHalf), vec2(hl, uHalf));
	vec2 v = lp - cl;
	dist = length(v);
	lateral = lp.y;
	if (dist > 1e-4) {
		c = mid + t * cl.x + side * cl.y;
		n = (t * v.x + side * v.y) / dist;
	} else {
		// Swept by the face: pushed ahead of it.
		c = mid + t * hl + side * lp.y;
		n = t;
	}
	along = vec2(-n.y, n.x);
	// The back of the hand does not drag sand backward.
	return lp.x >= -hl;
}

// Sand this cell gives up (fixed point).
float stampAmount(ivec2 cell, float h) {
	vec2 p = (vec2(cell) + 0.5) * uDx;
	uint seed = uSeed * 8u;
	float h1 = hash3(cell, seed);
	vec2 c;
	vec2 n;
	float dist;
	vec2 along;
	float lateral;
	bool touched = contact(p, h1, c, n, dist, along, lateral);
	if (!touched || dist >= uR || h <= 0.0) return 0.0;
	// Soft rim, ragged at the grain scale (a fixed offset per spot, so the raggedness stays put).
	ivec2 spot = ivec2(floor(p / 0.35)) + 65536;
	float ragged = (hash3(spot, 978u) - 0.5) * uRagged * uR;
	float edge = 1.0 - smoothstep(uRim * uR, uR, dist + ragged);
	// A share of grain-sized spots (fixed on the plate, more for fast strokes) slips under the finger: grains left
	// in the cut. Spots are 0.35 mm whatever the grid, so they look alike at every resolution.
	float keep = hash3(spot, 977u) < uKeep ? 0.12 : 1.0;
	// The skin of a palm leaves faint streaks along the path (bands across it, fixed for the stroke).
	float band = hash3(ivec2(int(floor(lateral / 0.9)) + 65536, 0), uStroke);
	float streak = 1.0 - uStreak * band;
	float frac = clamp(uRemove * edge * keep * streak * (0.7 + 0.6 * h1), 0.0, 1.0);
	return qz(h * frac);
}

// Where this cell's sand (m) lands, beyond the contact edge.
vec2 stampTarget(ivec2 cell, float m) {
	vec2 p = (vec2(cell) + 0.5) * uDx;
	uint seed = uSeed * 8u;
	float h1 = hash3(cell, seed);
	float h2 = hash3(cell, seed + 1u);
	float h3 = hash3(cell, seed + 2u);
	float h4 = hash3(cell, seed + 3u);
	float h5 = hash3(cell, seed + 4u);
	vec2 c;
	vec2 n;
	float dist;
	vec2 along;
	float lateral;
	contact(p, h1, c, n, dist, along, lateral);
	float o;
	if (uProfile < 0.5) {
		// A ridge: sand from near the centre goes furthest; the density of landing spots falls linearly from the
		// edge outward, so the ridge is highest at the cut.
		float u = 1.0 - dist / uR;
		o = uSpread * (1.0 - sqrt(max(1.0 - u, 0.0)));
		o += uSpread * uJitter * (h2 - 0.5);
	} else {
		// A wall: a band just ahead of the face, as wide as the sand carried is high (a 45-degree front, roughly);
		// slumping shapes it. A fixed narrow band stacked a whole wall into it at every stamp, 40 mm high before
		// slumping could spread it.
		// A palm's bow wave: soft-edged (triangular) bands, so successive stamps leave no arcs.
		o = uMode == 1 ? uSpread * (h2 + h4) : (uSpread + m) * h2;
	}
	if (h3 < uFling) o += uSpread * 2.5 * fract(h4 * 7.0);
	o = clamp(o, 0.0, 3.5 * uSpread);
	vec2 target = c + n * (uR + o) + along * (uSpread * uJitter * 0.5 * (h5 - 0.5));
	vec2 plate = vec2(uGrid) * uDx;
	if (uMode == 2 && (m > 25.0 || any(lessThan(target, vec2(0.0))) || any(greaterThan(target, plate)))) {
		// A wall pushed against the frame has nowhere to go, and a column higher than the hand does not stay in
		// front of it: both spill back over the hand. (Mirrored off the frame like other sand, a wall was squeezed
		// into the shrinking gap, over 100 mm high.)
		target = c - n * (uR + o);
	}
	return target;
}
`;

/**
 * How much each cell gives up (written once to a texture, so the removal and the deposit use the very same numbers:
 * computed twice, in a fragment and a vertex shader, they differed by one fixed-point step now and then).
 */
export const amountFragment = /* glsl */ `${header}
${fixed}
${hash}
${stamp}
uniform sampler2D uH;
out vec4 outColor;
void main() {
	ivec2 local = ivec2(gl_FragCoord.xy);
	outColor = vec4(stampAmount(local + uOrigin, texelFetch(uH, local, 0).r), 0.0, 0.0, 1.0);
}
`;

/** Minus the amounts, blended additively into the field in place (fixed point: exact). */
export const removeFragment = /* glsl */ `${header}
uniform sampler2D uM;
out vec4 outColor;
void main() {
	outColor = vec4(-texelFetch(uM, ivec2(gl_FragCoord.xy), 0).r, 0.0, 0.0, 0.0);
}
`;

/**
 * A 2 x 2 point centred on the corner shared by the four cells around a landing spot: the fragment shader splits the
 * mass bilinearly over them. Shared by the stamp deposit and the sprinkle.
 */
const splat = /* glsl */ `
flat out float vMass;
flat out vec2 vF;
flat out ivec2 vBase;
void splat(vec2 target, float m, ivec2 origin, ivec2 outSize, ivec2 grid, float dx) {
	// Sand sent past the plate's edge bounces off the frame: mirrored back onto the plate. Clamping it instead piled
	// all of it into the edge cells, beyond 32 mm in a corner, where fixed-point sums were no longer exact (the stray
	// steps of stage 1). Then keep all four cells on the grid: at exactly gridSize - 1 the upper neighbour would be
	// off it, and the fixed-point remainder that goes to that corner would be lost.
	vec2 hi = vec2(grid) - 1.001;
	vec2 tc = target / dx - 0.5;
	tc = mix(tc, -tc, vec2(lessThan(tc, vec2(0.0))));
	tc = mix(tc, 2.0 * hi - tc, vec2(greaterThan(tc, hi)));
	tc = clamp(tc, vec2(0.0), hi);
	vec2 b = floor(tc);
	vMass = m;
	vF = tc - b;
	vBase = ivec2(b) - origin;
	gl_Position = vec4((b - vec2(origin) + 1.0) / vec2(outSize) * 2.0 - 1.0, 0.0, 1.0);
	gl_PointSize = 2.0;
}
void skip() {
	vMass = 0.0;
	vF = vec2(0.0);
	vBase = ivec2(0);
	gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
	gl_PointSize = 1.0;
}
`;

/** One point per source cell of the stamp's box; cells that give up nothing are skipped before any hashing. */
export const depositVertex = /* glsl */ `${header}
${fixed}
${hash}
${stamp}
${splat}
uniform ivec2 uBoxMin;
uniform int uBoxW;
uniform sampler2D uM;
void main() {
	int ci = gl_VertexID;
	ivec2 cell = uBoxMin + ivec2(ci % uBoxW, ci / uBoxW);
	float m = texelFetch(uM, cell - uOrigin, 0).r;
	if (m <= 0.0) {
		skip();
		return;
	}
	splat(stampTarget(cell, m), m, uOrigin, uOut, uGrid, uDx);
}
`;

/**
 * Sprinkled sand: grains falling from a pinch, landing around a path segment (uP0 to uP1, spread evenly in time)
 * with a Gaussian spread of uSigma. Every grain carries the same fixed-point mass, so what is added is exactly
 * grains x uGrainMass, which the simulation counts on the CPU.
 */
export const sprinkleVertex = /* glsl */ `${header}
${hash}
${splat}
uniform vec2 uP0;
uniform vec2 uP1;
uniform float uSigma;
uniform float uGrainMass;
uniform uint uSeed;
uniform float uDx;
uniform ivec2 uGrid;
uniform ivec2 uOrigin;
uniform ivec2 uOut;
void main() {
	ivec2 key = ivec2(gl_VertexID, 911);
	uint seed = uSeed * 4u;
	float a = hash3(key, seed);
	float b = hash3(key, seed + 1u);
	float c = hash3(key, seed + 2u);
	float r = min(uSigma * sqrt(-2.0 * log(max(1.0 - b, 1e-7))), 3.0 * uSigma);
	float angle = 6.2831853 * c;
	splat(mix(uP0, uP1, a) + r * vec2(cos(angle), sin(angle)), uGrainMass, uOrigin, uOut, uGrid, uDx);
}
`;

/** The split: the four fixed-point parts add up to the mass exactly, none negative. */
export const depositFragment = /* glsl */ `${header}
${fixed}
flat in float vMass;
flat in vec2 vF;
flat in ivec2 vBase;
out vec4 outColor;
void main() {
	ivec2 off = ivec2(gl_FragCoord.xy) - vBase;
	float m = vMass;
	vec2 f = vF;
	float m00 = min(qfloor(m * (1.0 - f.x) * (1.0 - f.y)), m);
	float rest = m - m00;
	float m10 = min(qfloor(m * f.x * (1.0 - f.y)), rest);
	rest -= m10;
	float m01 = min(qfloor(m * (1.0 - f.x) * f.y), rest);
	float m11 = rest - m01;
	float part = off.y == 0 ? (off.x == 0 ? m00 : m10) : (off.x == 0 ? m01 : m11);
	outColor = vec4(part, 0.0, 0.0, 0.0);
}
`;

/** Load a window of the field into a work texture (outside the grid: no sand). */
export const loadFragment = /* glsl */ `${header}
uniform sampler2D uSrc;
uniform ivec2 uOrigin;
uniform ivec2 uGrid;
out vec4 outColor;
void main() {
	ivec2 g = ivec2(gl_FragCoord.xy) + uOrigin;
	bool inside = g.x >= 0 && g.y >= 0 && g.x < uGrid.x && g.y < uGrid.y;
	outColor = vec4(inside ? texelFetch(uSrc, g, 0).r : 0.0, 0.0, 0.0, 1.0);
}
`;

/** Store a work texture back into the field (drawn inside a scissor rectangle around the window). */
export const storeFragment = /* glsl */ `${header}
uniform sampler2D uSrc;
uniform ivec2 uOrigin;
out vec4 outColor;
void main() {
	outColor = vec4(texelFetch(uSrc, ivec2(gl_FragCoord.xy) - uOrigin, 0).r, 0.0, 0.0, 1.0);
}
`;

/** Copy one texture into another, texel for texel. */
export const copyFragment = /* glsl */ `${header}
uniform sampler2D uSrc;
out vec4 outColor;
void main() {
	outColor = vec4(texelFetch(uSrc, ivec2(gl_FragCoord.xy), 0).r, 0.0, 0.0, 1.0);
}
`;

/**
 * Slumping toward the angle of repose: between each cell and its 8 neighbours, sand flows from high to low by a
 * share of the height difference that exceeds tan(repose) x distance. The flux of a pair is computed the same way
 * from both sides and is exactly antisymmetric (a - b == -(b - a) in IEEE floats), so what one cell loses its
 * neighbour gains. Rates sum to 0.75 < 1, so no cell goes below zero. Outside the grid counts as level ground.
 * Rates are powers of two, so e x rate is an exact scaling (an attempt at the stray fixed-point steps at 2048, see
 * NOTES.md; it did not remove them, and it is harmless).
 */
export const slumpFragment = /* glsl */ `${header}
${fixed}
uniform sampler2D uH;
uniform ivec2 uGrid;
uniform float uT;
out vec4 outColor;
float flux(float a, float b, float thr, float rate) {
	float d = a - b;
	float e = abs(d) - thr;
	return e > 0.0 ? sign(d) * qz(e * rate) : 0.0;
}
float at(ivec2 q, float hc) {
	return (q.x < 0 || q.y < 0 || q.x >= uGrid.x || q.y >= uGrid.y) ? hc : texelFetch(uH, q, 0).r;
}
void main() {
	ivec2 c = ivec2(gl_FragCoord.xy);
	float h = texelFetch(uH, c, 0).r;
	float td = uT * 1.41421356;
	float out1 = flux(h, at(c + ivec2(1, 0), h), uT, 0.125)
		+ flux(h, at(c + ivec2(-1, 0), h), uT, 0.125)
		+ flux(h, at(c + ivec2(0, 1), h), uT, 0.125)
		+ flux(h, at(c + ivec2(0, -1), h), uT, 0.125);
	float out2 = flux(h, at(c + ivec2(1, 1), h), td, 0.0625)
		+ flux(h, at(c + ivec2(-1, 1), h), td, 0.0625)
		+ flux(h, at(c + ivec2(1, -1), h), td, 0.0625)
		+ flux(h, at(c + ivec2(-1, -1), h), td, 0.0625);
	outColor = vec4(h - out1 - out2, 0.0, 0.0, 1.0);
}
`;

/** Sum of 4x4 blocks (out-of-range texels count as 0): one level of the mass reduction. */
export const reduceFragment = /* glsl */ `${header}
uniform sampler2D uSrc;
uniform ivec2 uSrcSize;
out vec4 outColor;
void main() {
	ivec2 base = ivec2(gl_FragCoord.xy) * 4;
	float s = 0.0;
	for (int j = 0; j < 4; j++) {
		for (int i = 0; i < 4; i++) {
			ivec2 q = base + ivec2(i, j);
			if (q.x < uSrcSize.x && q.y < uSrcSize.y) s += texelFetch(uSrc, q, 0).r;
		}
	}
	outColor = vec4(s, 0.0, 0.0, 1.0);
}
`;

/**
 * The lightbox as seen from above: backlight x exp(-k x sigma_rgb x thickness), where thickness is the simulated
 * height broken up into grains (a fixed pattern on the plate, so it never swims), a little room light on the sand's
 * top, a dark surround with a bezel, a tone curve, sRGB and a static dither.
 */
export const lightboxFragment = /* glsl */ `${header}
${hash}
uniform sampler2D uH;
uniform ivec2 uGrid;
uniform float uDx;
uniform vec4 uPlate;      // plate rectangle in device pixels, origin bottom-left: x, y, w, h
uniform vec2 uPlateMm;    // plate size in millimetres
uniform float uK;         // absorption per millimetre of sand
uniform vec3 uSigma;      // relative absorption per channel (the sand's colour)
uniform float uGrain;     // 0..1 grain amount
uniform float uGrainMm;   // grain diameter, mm
uniform float uRoom;      // room light on top of the sand
uniform float uExposure;
// The hand over the plate: capsules (a.xy, b.xy) and radii in plate mm, a bounding box, an edge softness (mm).
uniform int uHandN;
uniform vec4 uCapAB[10];
uniform float uCapR[10];
uniform vec4 uHandBox;
uniform float uHandSoft;
out vec4 outColor;

float sdCapsule(vec2 p, vec2 a, vec2 b, float r) {
	vec2 pa = p - a;
	vec2 ba = b - a;
	float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
	return length(pa - ba * t) - r;
}
// The hand's signed distance (mm, negative inside): capsules blended smoothly, so joints look like flesh.
float handSdf(vec2 p) {
	float d = 1e9;
	for (int i = 0; i < 10; i++) {
		if (i >= uHandN) break;
		float e = sdCapsule(p, uCapAB[i].xy, uCapAB[i].zw, uCapR[i]);
		float k = 6.0;
		float h = clamp(0.5 + 0.5 * (e - d) / k, 0.0, 1.0);
		d = mix(e, d, h) - k * h * (1.0 - h);
	}
	return d;
}

float H(ivec2 q) {
	return texelFetch(uH, clamp(q, ivec2(0), uGrid - 1), 0).r;
}
// Bilinear height at a plate position (cell centres at (i + 0.5) * dx).
float sampleH(vec2 mm) {
	vec2 tc = mm / uDx - 0.5;
	vec2 b = floor(tc);
	vec2 f = tc - b;
	ivec2 i = ivec2(b);
	return mix(mix(H(i), H(i + ivec2(1, 0)), f.x), mix(H(i + ivec2(0, 1)), H(i + ivec2(1, 1)), f.x), f.y);
}

// Grains: a lattice of grain sites (rotated against the grid) with a random threshold each. With n = h / grain
// diameter layers of grains on average, a site holds floor(n + u) grains (randomised rounding, mean n): thin sand
// becomes scattered single grains on clear glass, thick sand evens out. Sites are blended smoothly into blobs.
float grainLayers(vec2 mm, float n, uint s) {
	const mat2 rot = mat2(0.8253, 0.5646, -0.5646, 0.8253);
	vec2 p = rot * mm / uGrainMm;
	vec2 i = floor(p);
	vec2 f = p - i;
	vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	ivec2 c = ivec2(i) + 65536;
	float a = floor(n + hash3(c, s));
	float b = floor(n + hash3(c + ivec2(1, 0), s));
	float d = floor(n + hash3(c + ivec2(0, 1), s));
	float e = floor(n + hash3(c + ivec2(1, 1), s));
	return mix(mix(a, b, u.x), mix(d, e, u.x), u.y);
}

vec3 toSrgb(vec3 c) {
	return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
	vec2 frag = gl_FragCoord.xy;
	vec2 q = (frag - uPlate.xy) / uPlate.zw;  // 0..1 on the plate
	vec3 col;
	if (q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) {
		// Surround: a dark table, the lightbox frame catching a little of its own light.
		vec2 pxOut = max(max(uPlate.xy - frag, frag - uPlate.xy - uPlate.zw), 0.0);
		float dOut = length(pxOut) / uPlate.w;
		float bezel = 1.0 - smoothstep(0.0, 0.018, dOut);
		float spill = exp(-dOut * 9.0);
		col = vec3(0.0003, 0.00025, 0.0002) + vec3(0.0015, 0.0012, 0.0009) * spill + vec3(0.0016, 0.0014, 0.0012) * bezel;
	} else {
		vec2 mm = q * uPlateMm;
		float h = max(sampleH(mm), 0.0);

		// Backlight: warm, brightest in the middle, soft falloff, a faint unevenness of the panel.
		vec2 cq = (q - 0.5) * vec2(1.0, uPlateMm.y / uPlateMm.x) * 2.0;
		float r2 = dot(cq, cq);
		float back = 1.0 - 0.32 * r2 - 0.05 * r2 * r2;
		vec2 eq = min(q, 1.0 - q) * uPlateMm;  // distance to the plate edge, mm
		back *= smoothstep(-6.0, 14.0, min(eq.x, eq.y)) * 0.25 + 0.75;
		vec3 light = vec3(1.0, 0.87, 0.62) * back;

		// Thickness as grains.
		float n = h / uGrainMm;
		float g1 = grainLayers(mm, n, 11u) * uGrainMm;
		float g2 = grainLayers(mm * 1.93 + 3.7, n, 23u) * uGrainMm;
		// Light diffuses through thick sand and evens out its grain; thin sand shows every grain.
		float depthSoften = clamp(1.6 / (n + 0.6), 0.0, 1.0);
		float hg = max(h + uGrain * depthSoften * (0.6 * g1 + 0.4 * g2 - h), 0.0);
		// Grains are not all alike: some darker, some paler.
		float tone = 1.0 + uGrain * 0.35 * (hash3(ivec2(floor(mm / uGrainMm * 1.3)) + 65536, 7u) - 0.5);

		// Sand absorbs blue most: thin sand glows amber, thick goes brown to black.
		vec3 trans = exp(-uK * uSigma * hg * tone);
		col = light * trans;

		// Room light on the top of the sand, so thick ridges are not flat black.
		float e = uDx;
		float hx = sampleH(mm + vec2(e, 0.0)) - sampleH(mm - vec2(e, 0.0));
		float hy = sampleH(mm + vec2(0.0, e)) - sampleH(mm - vec2(0.0, e));
		vec3 nrm = normalize(vec3(-hx / (2.0 * e), -hy / (2.0 * e), 1.0));
		float lam = max(dot(nrm, normalize(vec3(-0.4, 0.55, 0.75))), 0.0);
		float cover = 1.0 - exp(-hg * 2.5);
		col += uRoom * vec3(0.55, 0.40, 0.26) * cover * (0.35 + 0.9 * lam) * tone;
	}
	// The hand: seen from above it is a silhouette against the light. Its back gets only the room light; where it is
	// thin (the edges of the fingers) light from below scatters through the flesh, a warm red rim.
	vec2 hm = q * uPlateMm;
	if (uHandN > 0 && hm.x > uHandBox.x && hm.y > uHandBox.y && hm.x < uHandBox.z && hm.y < uHandBox.w) {
		float d = handSdf(hm);
		float cov = 1.0 - smoothstep(-uHandSoft, uHandSoft, d);
		if (cov > 0.0) {
			float depth = max(-d, 0.0);
			bool onPlate = q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0;
			vec2 cq = (q - 0.5) * vec2(1.0, uPlateMm.y / uPlateMm.x) * 2.0;
			float under = onPlate ? 1.0 - 0.32 * dot(cq, cq) : 0.0;
			vec3 skin = vec3(0.011, 0.0068, 0.0046) * (0.45 + 0.55 * smoothstep(0.0, 16.0, depth));
			vec3 rim = vec3(1.0, 0.24, 0.06) * 0.3 * exp(-depth / 1.2) * under;
			col = mix(col, skin + rim, cov);
		}
	}
	// Tone curve: soft shoulder, then sRGB and a static triangular dither of one 8-bit step.
	vec3 mapped = 1.0 - exp(-col * uExposure);
	vec3 srgb = toSrgb(clamp(mapped, 0.0, 1.0));
	ivec2 pix = ivec2(frag);
	float dither = (hash3(pix, 101u) + hash3(pix, 202u) - 1.0) / 255.0;
	outColor = vec4(srgb + dither, 1.0);
}
`;
