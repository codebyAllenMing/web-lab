# NOTES: 0004 four-seasons-tree

For whoever resumes this experiment. Written before any code: what was learned from the source, and the plan.

## Source studied

"Code Sakura" by Arpita Tech AI: one HTML file of about 275 lines with three.js 0.170, published as a PDF. A cherry tree
grows as a green skeleton, turns to wood, blossoms and sheds its petals, in 18 s.

The PDF states no licence; it asks people who make their own version to name the author. So: learn the method, copy no
code, credit it in the README when there is something to show. The PDF itself does not belong in this repository. It was
read, not run.

## The method, as read from the code

### No models, no images

Every shape is computed when the page loads:

| Seen | Is |
|---|---|
| green skeleton | line segments between the points of every branch |
| trunk and main limbs | tubes along those points, the radius shrinking toward the end |
| bark, blossom, petal | small pictures drawn on a canvas and used as textures |
| blossoms | point sprites: one point each, always facing the camera |
| falling petals | one small plane drawn 1,400 times (`InstancedMesh`) |
| rocks | dodecahedra, flattened and turned at random |

### A tree is a recursive function

`grow(position, direction, length, radius, depth, distance)` walks a few steps, bending a little at each, then calls
itself two or three times with a shorter length (about 0.7 to 0.8) and a thinner radius (about 0.6 to 0.7). It stops at a
maximum depth or a minimum radius. About 12,000 branches come out of some thirty lines.

The character of the tree sits in how the direction bends at each depth: the trunk twists, the limbs spread outward and
a little up, the twigs droop. The random numbers are seeded, so one seed is one tree.

### Growth is a reveal

This is the idea worth taking. Nothing grows: the finished tree is uploaded to the GPU once. Every point carries its
**distance from the root along the branches**, divided by the largest one, so 0 to 1. Each frame changes one uniform, the
front, and the fragment shader discards what lies beyond it.

- Distance along the path, not height: a drooping twig would otherwise appear before the limb that carries it.
- A narrow band behind the front is drawn brighter, which reads as a growing tip.
- Wood and blossoms use the same distance with fronts that start later. A blossom adds a random delay of its own, so
  they do not open in rings.

### Cost

- A vertex attribute says what is different about each thing (distance, random number, colour), a uniform says what
  time it is. The shader works out the rest, so 34,000 blossoms cost the CPU nothing per frame.
- The falling petals are the exception: the CPU builds 1,400 matrices and uploads them in every frame.
- Every limb is a mesh of its own, so a draw call of its own. Merging the tubes into one geometry avoids that.

### What can be done better

- Falling petals and petals on the ground are two separate sets; none of those that fall stays where it lands.
- The end of the loop jumps back to the beginning.
- All random numbers come from one stream, so a change to one part changes everything built after it. Give the tree,
  the leaves and the ground a seeded stream each.

## What is different here

A landscape with sky and ground instead of black, and a year instead of one spring. The tree grows once as an
opening; after that the year repeats.

| Season | Tree | Ground and air |
|---|---|---|
| Spring | pink blossoms, then petals fall | petals lie and fade; soft light |
| Summer | full of green leaves that move in the wind | the tree's shadow; fireflies at dusk |
| Autumn | yellow, orange, red, then leaves fall | leaves gather; low warm light |
| Winter | bare wood with snow on it | snowfall; the snow melts and buds come |

A cherry tree's leaves do turn red in autumn, so one tree can carry all four.

## Plan

### One clock

`year`, from 0 to 1, decides the state of everything: no state is kept from frame to frame. Then the time slider can go
to any moment, and a still can be made of any second. Late winter runs into early spring.

Experience from 0002 and 0003 that applies: wind and every other periodic motion make a whole number of cycles per
loop; a value that a season switches must be equal on both sides of the switch; compare the last frame with the first.

### One leaf, one timetable

Each leaf or petal gets its numbers once: where it hangs, when it opens, turns and lets go, how it drifts, where it
lands. The vertex shader works out its state from `year`:

1. before it opens: size zero;
2. on the twig: moves with the wind;
3. falling: position from the time since it let go, with a sideways swing that starts at zero;
4. on the ground: from the landing time on, the position at which the fall ended, lying flat;
5. gone: shrinks and fades before the next year needs it.

Landing time follows from the height and the speed, so the leaf on the ground is the one that fell.

### Snow from the direction of the surface

Snow lies where the surface faces up: mix the bark's colour toward white by `smoothstep` on the upward part of the
normal, times the amount of snow at that time of year. No extra geometry. Twigs drawn as lines have no normal and need
a rule of their own.

### Light and colour

- The sky, the sun's colour and height and the fog come from one table with a row per season, blended in between.
  Blend colours gamma-encoded (see `KNOWLEDGE.md`).
- **Summer is the hard part**: tens of thousands of leaves in one green become a flat blob. To try: normals that point
  outward from the crown instead of the leaf's own, darker toward the inside of the crown, light shining through at the
  rim, colour varying by cluster.
- Leaves as cut-outs (`alphaTest`) that write depth, not as blended sprites: blending is only right from back to front,
  and sorting them every frame is expensive.

### Order of work

1. Scaffold; the bare tree with sky and ground. **Stop here to judge the tree's shape.**
2. One still of summer. **Stop here to judge it**: if summer works, the rest is easier.
3. Stills of the other three seasons.
4. The year in motion: timetable of the leaves, wind, snow.
5. The opening growth, the time slider, turning the camera.
6. Check the seam of the loop; measure frame time and draw calls.

No sound for now.

## Step 1: the bare tree

Vite 8, React 19, three 0.187, all scene code outside React (`src/stage.ts`); React only holds the canvas and a small
panel with the seed and counts.

- `scene/tree.ts` holds the tree as data (points, radii, path distance per point); `scene/tree-geometry.ts` turns it
  into one merged tube mesh plus one `LineSegments` for every branch that starts thinner than 12 mm. The tree is two
  draw calls whatever its size.
- Shape: a trunk of about 1.9 m splits into 3 to 5 limbs over its top 30 %. Every later branch has one leader that
  carries on (turned 0.15 to 0.4 rad) and one or two side branches from its outer half. Limbs (depth 1 to 3) are pulled
  toward a direction pointing away from the trunk at about 30° up; from depth 4 on the twigs droop, more with depth.
- The first parameters gave only 470 branches and a sparse, acacia-like tree: the radius fell by 0.72 × 0.8 per level and
  reached the minimum radius after a few levels. Taper 0.84 and a leader radius of 0.86, a second side branch in 60 %
  of cases and a maximum depth of 9 give about 5,500 branches, 7 m high and 13 to 15 m wide.
- The first tubes were black: the triangles were wound inward, so the faces seen were the inside walls. With the ring
  going counter-clockwise seen from the tip, a quad is `a, a+1, c` and `a+1, c+1, c` (`c` = the next ring).
- Seen from Chrome: a browser driven through an extension may run on another machine where `localhost` is not this dev
  server. Headless Chrome on this machine (`--headless=new --use-angle=metal --screenshot`) renders the WebGL scene.
- Every point already carries `aPath` (0 to 1) for the growth reveal; nothing reads it yet.

## Step 2: one still of summer

- `scene/looks.ts`: one row per still (sky, ground, sun, sky light, fog). Step 4 blends rows on the year clock.
- `scene/leaves.ts`: every branch from depth 4 on carries leaves, about 44 per metre (half on depth 4), plus a cluster
  of 4 to 7 at the end of every branch nothing grows on from its end point. Each leaf hangs out to one side of its twig;
  its blade is turned toward the sky and out of the crown. About 53,000 leaves.
- `scene/leaf-material.ts`: one `InstancedMesh` of a quad with a canvas-drawn leaf (veins in RGB, outline in alpha);
  colour per leaf from its depth-4 branch (one mix of four greens, blended gamma-encoded) and ±10 % per leaf. Shadows
  through a `MeshDepthMaterial` with the same map and `alphaTest`, so the ground shadow has the leaves' shape.
- What keeps summer from becoming a flat blob, in order of effect:
  1. Light inside the crown, computed on the CPU: leaves counted into a 0.35 m grid; from every leaf, the optical depth
     toward the sun and toward 11 sky directions; transmission = `exp(-depth)`. Stored per leaf (`aLight`).
  2. Normals 65 % from an ellipsoid fitted to the crown, 35 % the leaf's own: the crown shades as one mass.
  3. Colour by cluster.
  Light through the leaf (sun behind it, seen from the camera) is in the shader but cannot be seen from the default
  view; not yet judged.
- The first light was far too dark: median sun share 0.06, sky share 0.16. Leaves sit in clusters, so a leaf's own
  cell is dense and shaded it. Fixed by marching from one cell out and a third of the extinction: median 0.55 and
  0.50; the shader also keeps a floor of 0.3 on the sky share for light bounced inside the crown.
- The hemisphere light first used the zenith colour: in linear RGB that saturated blue times the green ground is close
  to zero, so every shadow was black. The sky light needs its own paler colour (`skyLight`).
- Alpha to coverage (with the alpha sharpened by `fwidth`) drew a pale rim around every dark leaf in Chrome on ANGLE
  Metal. A hard `discard` below alpha 0.5 has no rim and a little aliasing at the edges; kept.
- The quad is 1.7 × a real leaf (0.065 × 0.12 m): with real sizes, 53,000 leaves left the crown full of holes.
- Cost: the light computation runs once per tree and sun direction. The panel shows its time; headless Chrome with
  `--virtual-time-budget` shows 0 ms, so read it in a real browser.

## Open questions

- How many leaves are needed for a full crown: about 53,000 quads at 1.7 × leaf size look full. Cost on an M2 not
  measured yet (step 6).
- The light inside the crown depends on the sun: when the sun moves over the year, recompute per frame, per season,
  or move it to the GPU?
- Whether blossoms and leaves share one set of instances or are two.
- How twigs carry snow.
