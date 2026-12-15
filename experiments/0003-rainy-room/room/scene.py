"""The blockout: the room and its large furniture as plain boxes. No detail on purpose."""

from __future__ import annotations

from room.shapes import Box, Disc

W, H, D = 3.2, 2.5, 3.8            # the room inside: x 0..W, y 0..H, z 0..D
T = 0.16                           # wall thickness
WIN_Z, WIN_Y = (1.90, 3.10), (0.98, 2.12)   # the window opening in the left wall, over the desk

RIGHT = (0.883, 0.469)              # (x, z) along the open sketchbook, turned 28 degrees

WALL, WOOD, FRAME = "#ece0cb", "#c9a67c", "#f1ebdf"


def window() -> list[Box]:
    """Two casements of three panes each, set back in the wall, with a casing and a sill on the room's side."""
    (z0, z1), (y0, y1) = WIN_Z, WIN_Y
    zm = (z0 + z1) / 2
    frame, bar, trim = 0.045, 0.022, 0.07     # widths: outer frame, glazing bar, casing
    x0, x1 = -0.11, -0.07                     # the frame sits inside the thickness of the wall
    parts = [
        ("near", (x0, y0, z0), (x1, y1, z0 + frame)),
        ("far", (x0, y0, z1 - frame), (x1, y1, z1)),
        ("bottom", (x0, y0, z0), (x1, y0 + frame, z1)),
        ("top", (x0, y1 - frame, z0), (x1, y1, z1)),
        ("middle", (x0, y0, zm - 0.035), (x1, y1, zm + 0.035)),
        ("casing near", (0, y0, z0 - trim), (0.02, y1 + trim, z0)),
        ("casing far", (0, y0, z1), (0.02, y1 + trim, z1 + trim)),
        ("casing top", (0, y1, z0), (0.02, y1 + trim, z1)),
        ("sill", (0, y0 - 0.035, z0 - trim - 0.03), (0.10, y0, z1 + trim + 0.03)),
    ]
    for i in (1, 2):
        y = y0 + frame + (y1 - y0 - 2 * frame) * i / 3
        parts.append((f"bar {i}", (x0 + 0.01, y - bar / 2, z0), (x1 - 0.01, y + bar / 2, z1)))
    return [Box(f"window, {name}", lo, hi, FRAME) for name, lo, hi in parts]


def build() -> list[Box]:
    (z0, z1), (y0, y1) = WIN_Z, WIN_Y
    return [
        Box("floor", (-T, -T, -T), (W + T, 0, D + T), "#b98f66"),
        Box("ceiling", (-T, H, -T), (W + T, H + T, D + T), WALL),
        Box("right wall", (W, 0, -T), (W + T, H, D + T), WALL),
        Box("near wall", (0, 0, -T), (W, H, 0), WALL),
        Box("far wall", (-T, 0, D), (W, H, D + T), WALL),
        Box("left wall, near", (-T, 0, -T), (0, H, z0), WALL),
        Box("left wall, far", (-T, 0, z1), (0, H, D), WALL),
        Box("left wall, below", (-T, 0, z0), (0, y0, z1), WALL),
        Box("left wall, above", (-T, y1, z0), (0, H, z1), WALL),
        *window(),
        # The desk stands under the window, the bed along the far wall with its head toward the corner.
        Box("desk, top", (0, 0.70, 1.55), (0.66, 0.74, 2.95), "#dec39d"),
        Box("desk, near side", (0.02, 0, 1.58), (0.62, 0.70, 1.62), WOOD),
        Box("desk, drawers", (0.02, 0.10, 2.52), (0.62, 0.70, 2.92), WOOD),
        Box("chair, seat", (0.62, 0.42, 1.86), (1.04, 0.46, 2.28), WOOD),
        Box("chair, back", (1.01, 0.46, 1.86), (1.04, 0.86, 2.28), WOOD),
        *[Box("chair, leg", (x, 0, z), (x + 0.04, 0.42, z + 0.04), WOOD)
          for x in (0.62, 1.00) for z in (1.86, 2.24)],
        # Stand-ins for the place and scale of small things: cake and hot chocolate on the desk ...
        Box("desk, cake", (0.34, 0.74, 1.96), (0.46, 0.80, 2.08), "#f0d9cf"),
        Box("desk, cup", (0.40, 0.74, 1.72), (0.48, 0.83, 1.80), "#a9b79c"),
        # ... and the open sketchbook with pencils on the rug, turned to face the camera so the drawing reads.
        Disc("rug", (1.02, 0, 1.22), (2.26, 0.006, 2.46), "#a9b79c"),
        Box("sketchbook, left page", (1.39, 0.006, 1.60), (1.65, 0.03, 1.96), "#f6f0e4", 28),
        Box("sketchbook, right page", (1.39 + 0.260 * RIGHT[0], 0.006, 1.60 + 0.260 * RIGHT[1]),
            (1.65 + 0.260 * RIGHT[0], 0.03, 1.96 + 0.260 * RIGHT[1]), "#efe8da", 28),
        *[Box("pencil", (x - 0.085, 0.006, z - 0.006), (x + 0.085, 0.018, z + 0.006), color, turn)
          for x, z, turn, color in ((2.00, 1.88, 75, "#c9756b"), (2.07, 1.97, 98, "#d9b45f"),
                                    (2.06, 2.10, 60, "#6f94ad"), (1.42, 2.13, 20, "#7d9a72"))],
        Box("low bookcase", (0, 0, D - 0.30), (1.02, 0.80, D), WOOD),
        Box("bed, headboard", (1.08, 0, 2.76), (1.14, 0.92, D - 0.01), WOOD),
        Box("bed, frame", (1.14, 0.08, 2.78), (W - 0.02, 0.32, D - 0.02), WOOD),
        Box("bed, mattress", (1.14, 0.32, 2.81), (W - 0.04, 0.52, D - 0.04), "#eee6d8"),
        Box("bed, quilt", (1.80, 0.50, 2.77), (W - 0.02, 0.58, D - 0.02), "#d3a39c"),
        Box("bed, pillow", (1.20, 0.52, 2.94), (1.60, 0.66, 3.64), "#f3ece0"),
    ]
