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

## Open questions

- How many leaves are needed for a full crown, and what that costs on an M2: measure, not assumed.
- Whether blossoms and leaves share one set of instances or are two.
- How twigs carry snow.
