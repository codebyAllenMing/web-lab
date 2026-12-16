"""What everything looks like: one function per material, from place to colour (linear RGB).

Changing this file does not need the light traced again. q = the shape's own coordinates, P = the room's.
"""

from __future__ import annotations

import numpy as np

from room import extras
from room.noise import cell, smoothstep, value
from room.objects import bed, desk
from room.shapes import rgb


def _mix(a, b, w) -> np.ndarray:
    return a + (b - a) * np.asarray(w)[:, None]


def _wood(dark, light, along, across, scale=1.0):
    """Long soft grain: `along` the fibres, `across` them, in metres."""
    g = 0.6 * value(along * 3 * scale + 7, across * 60 * scale) + 0.4 * value(along * 9 * scale, across * 170 * scale)
    return _mix(rgb(dark), rgb(light), g)


def _floor(q, P, shape):
    row = np.floor(P[:, 2] / 0.115)
    x = P[:, 0] + 0.83 * cell(row, row * 0 + 5) * 1.6
    plank = np.floor(x / 1.25)
    c = _wood("#8f6849", "#bb9069", x + plank * 3.1, P[:, 2] + row * 1.7)
    c = c * (0.80 + 0.36 * cell(plank + 40, row + 9))[:, None]
    gap = np.minimum(np.abs(P[:, 2] / 0.115 - np.round(P[:, 2] / 0.115)) * 0.115,
                     np.abs(x / 1.25 - np.round(x / 1.25)) * 1.25)
    return c * (0.62 + 0.38 * smoothstep(0.001, 0.005, gap))[:, None]


def _plain(color, rough=0.0, size=0.01):
    def f(q, P, shape):
        c = np.broadcast_to(rgb(color), P.shape)
        if rough:
            n = value((P[:, 0] + 0.7 * P[:, 1]) / size, (P[:, 2] - 0.6 * P[:, 1]) / size)
            c = c * (1 - rough + 2 * rough * n)[:, None]
        return c
    return f


def _rug(q, P, shape):
    n = 0.6 * value(P[:, 0] / 0.012, P[:, 2] / 0.012) + 0.4 * value(P[:, 0] / 0.05 + 9, P[:, 2] / 0.05)
    edge = smoothstep(0.60, 0.65, np.hypot(q[:, 0], q[:, 2]))
    return _mix(rgb("#646f5b"), rgb("#8f9680"), n) * (1 - 0.22 * edge)[:, None]


def _quilt(q, P, shape):
    g = bed.quilt_grid(P[:, 0], bed.along(P))
    n = value(P[:, 0] / 0.02, (P[:, 2] + P[:, 1]) / 0.02)
    return _mix(rgb("#b87878"), rgb("#e6aaa4"), np.clip(0.15 + 0.65 * g + 0.25 * n, 0, 1))


def _gingham(q, P, shape):
    a, b = (np.floor(q[:, 0] / 0.027) % 2), (np.floor(q[:, 1] / 0.027) % 2)
    return _mix(rgb("#f4ecd6"), rgb("#98a784"), 0.5 * (a + b))


def _cardigan(q, P, shape):
    strand = value(q[:, 2] / 0.007, q[:, 1] / 0.010)
    cable = np.abs(np.sin(q[:, 2] * 62 + 0.35 * np.sin(q[:, 1] * 120)))
    c = _mix(rgb("#d8b184"), rgb("#fbe3bd"), np.clip(0.2 + 0.40 * cable + 0.40 * strand, 0, 1))
    for y in (0.02, -0.12, -0.25):                          # buttons along the near edge
        dot = np.hypot(q[:, 1] - y, q[:, 2] + 0.165 + 0.035 * (0.31 - y) / 0.6) < 0.013
        c = np.where((dot & (q[:, 0] > 0.02))[:, None], rgb("#6b4128"), c)
    return c


def _rabbit(q, P, shape):
    p = q / bed.RABBIT_SCALE + np.array([0, 0.19, 0])
    side = np.abs(p[:, 0])
    c = np.broadcast_to(rgb("#efe0c8"), P.shape) * (0.92 + 0.12 * value(p[:, 0] / 0.008, p[:, 1] / 0.008))[:, None]
    front = p[:, 2] > 0.03
    cheek = np.hypot(side - 0.046, p[:, 1] - 0.188)
    c = _mix(c, rgb("#e8a79a"), 0.6 * (cheek < 0.013) * front)
    c = np.where(((np.hypot(side - 0.027, p[:, 1] - 0.206) < 0.0085) & front)[:, None], rgb("#2b211d"), c)
    c = np.where(((np.hypot(side * 0.8, p[:, 1] - 0.190) < 0.006) & front)[:, None], rgb("#8d5a50"), c)
    hat = (p[:, 1] > 0.256) & (side < 0.046)
    u, v = p[:, 0] * 60 + np.floor(p[:, 1] * 50) * 0.5, p[:, 1] * 50
    dots = np.hypot(u - np.round(u), v - np.floor(v) - 0.5) < 0.24
    c = np.where(hat[:, None], np.where(dots[:, None], rgb("#f6e3dc"), rgb("#cf6f74")), c)
    return np.where((p[:, 1] > 0.346)[:, None], rgb("#f4e6d6"), c)


def _cake(q, P, shape):
    h = (q[:, 1] + shape.half[1]) / (2 * shape.half[1])
    layer = (h < 0.16) | ((h > 0.30) & (h < 0.50)) | ((h > 0.62) & (h < 0.80))
    return np.where(layer[:, None], rgb("#6d3a26"), rgb("#f6e7d3"))


def _page(q, P, shape):
    """The open sketchbook with the unfinished drawing: the toy rabbit, as pencil outlines."""
    c = np.broadcast_to(rgb("#f1e7d6"), P.shape).copy()
    x, y = (q[:, 0] + 0.055) / 0.155, q[:, 2] / 0.155       # the drawing's own units, y up the page

    def outline(cx, cy, rx, ry, lean=0.0, width=0.030):
        u, v = x - cx, y - cy
        u, v = u * np.cos(lean) + v * np.sin(lean), -u * np.sin(lean) + v * np.cos(lean)
        d = np.abs(np.hypot(u / rx, v / ry) - 1) * min(rx, ry)
        return smoothstep(width, width * 0.35, d)

    def line(x0, y0, x1, y1, width=0.030):
        h = np.clip(((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)
        return smoothstep(width, width * 0.35, np.hypot(x - x0 - h * (x1 - x0), y - y0 - h * (y1 - y0)))

    head = np.hypot(x / 0.40, (y - 0.08) / 0.33) < 1
    ink = np.maximum.reduce([
        outline(0, 0.08, 0.40, 0.33), np.where(head, 0, outline(0, -0.55, 0.32, 0.36)),
        np.where(head, 0, outline(-0.50, 0.02, 0.13, 0.36, -0.35)), np.where(head, 0, outline(0.50, 0.02, 0.13, 0.36, 0.35)),
        line(-0.22, 0.36, 0.02, 0.92), line(0.24, 0.36, 0.02, 0.92), outline(0.02, 0.97, 0.07, 0.07),
        outline(-0.24, -0.82, 0.15, 0.11), outline(0.24, -0.82, 0.15, 0.11),
        smoothstep(0.065, 0.035, np.hypot(np.abs(x) - 0.16, y - 0.10)), smoothstep(0.045, 0.02, np.hypot(x, y - 0.0)),
    ])
    rough = 0.35 * line(0.95, -0.8, 1.55, 0.1, 0.02) + 0.3 * line(0.9, -0.2, 1.4, 0.75, 0.02) + 0.3 * line(1.0, -0.9, 1.6, -0.4, 0.02)
    crease = 0.25 * smoothstep(0.004, 0.001, np.abs(q[:, 0] - 0.115))
    return _mix(c, rgb("#574c48"), np.clip(0.60 * ink + rough + crease, 0, 0.8))


def _picture(q, P, shape):
    """The frame on the desk: wood, and inside it the optional picture, or else a plain evening sky."""
    x, y = -q[:, 0] / (desk.FRAME[0] - 0.013), q[:, 1] / (desk.FRAME[1] - 0.013)
    inside = (np.abs(x) < 1) & (np.abs(y) < 1) & (q[:, 2] > desk.FRAME[2] - 0.003)
    shown = extras.picture("frame", x, y)
    if shown is None:
        shown = _mix(rgb("#c99a92"), rgb("#5d7391"), np.clip(0.5 + 0.5 * y, 0, 1))
    return np.where(inside[:, None], shown, rgb("#d9b98c"))


def _card(q, P, shape):
    """Cream paper with the optional picture, or else blank."""
    shown = extras.picture("card", -q[:, 0] / desk.CARD[0], q[:, 1] / desk.CARD[1])
    paper = np.broadcast_to(rgb("#f6ead6"), P.shape)
    return paper if shown is None else np.where((q[:, 2] > 0)[:, None], shown, paper)


def _pencil(color):
    def f(q, P, shape):
        c = np.where((q[:, 0] < -0.066)[:, None], rgb("#e0bd8c"), rgb(color))
        return np.where((q[:, 0] < -0.079)[:, None], rgb(color) * 0.6, c)
    return f


def _basket(q, P, shape):
    n = np.abs(np.sin(P[:, 0] * 210 + np.floor(P[:, 1] / 0.014) * np.pi / 2))
    return _mix(rgb("#7d5535"), rgb("#c69a66"), n)


def _wall(q, P, shape):
    n = 0.5 * value(P[:, 0] * 2 + P[:, 2] * 2, P[:, 1] * 2) + 0.5 * value(P[:, 0] * 9 + P[:, 2] * 9, P[:, 1] * 9)
    return rgb("#d6c6ba") * (0.95 + 0.1 * n)[:, None]


MATERIALS = {
    "floor": _floor, "wall": _wall, "ceiling": _plain("#d6c8bb"), "trim": _plain("#dccdbb"), "rod": _plain("#7a6048"),
    "desktop": lambda q, P, s: _wood("#c28c62", "#dfac7e", P[:, 2], P[:, 0]),
    "desk side": lambda q, P, s: _wood("#8f7158", "#b8977a", P[:, 1], P[:, 2] + P[:, 0]),
    "chair": lambda q, P, s: _wood("#9c6c43", "#c79362", P[:, 1] + P[:, 0], P[:, 2] + P[:, 0] * 0.3),
    "shelf": lambda q, P, s: _wood("#93704f", "#bd9874", P[:, 0], P[:, 1] + P[:, 2]),
    "bed wood": lambda q, P, s: _wood("#8a705a", "#a98d73", P[:, 0] + P[:, 2], P[:, 1]),
    "cardigan": _cardigan, "lamp metal": _plain("#b7a28c"), "lampshade": _plain("#b9a692"),
    "mug": _plain("#7ba393"), "chocolate": _plain("#6b3e28"), "marshmallow": _plain("#fff3e4"),
    "plate": _plain("#efe3d3"), "cake": _cake, "strawberry": _plain("#c23a2c"), "candle": _plain("#f6ead2"),
    "basket": _basket, "basket rim": _plain("#a87c4e"), "pot": _plain("#e3d5c3"),
    "leaf 0": _plain("#5d8548"), "leaf 1": _plain("#7da35a"), "leaf 2": _plain("#4a7040"),
    "sheet": _plain("#ecdfd2"), "sheet fold": _plain("#ecd9cf"), "quilt": _quilt,
    "pillow": _plain("#fff0da"), "gingham": _gingham, "pink pillow": _plain("#c98585", 0.06), "rabbit": _rabbit,
    "rug": _rug, "cover": _plain("#a98a66"), "page": _page, "picture": _picture, "card": _card, "spiral": _plain("#4a4340"),
    "slipper": _plain("#f7e3c6", 0.14, 0.008),
    "pencil red": _pencil("#c8413c"), "pencil yellow": _pencil("#e0b021"), "pencil blue": _pencil("#2b69b5"),
    "pencil green": _pencil("#2f7a5c"),
    **{f"book {i}": _plain(c) for i, c in enumerate(
        ("#8f4b50", "#d8c8ac", "#57707a", "#c98f86", "#7d8f78", "#3f4f63", "#b9a184", "#a8605c"))},
}
# Surfaces that shine by themselves: linear colour, light does not change them.
GLOWING = {"bulb": np.array([2.2, 1.25, 0.50]), "flame": np.array([1.9, 1.0, 0.30])}
# Share of mirrored light on polished wood.
GLOSS = {"floor": 1.0, "desktop": 0.7}


def albedo(shape, P: np.ndarray) -> np.ndarray:
    return MATERIALS[shape.material](shape.local(P).astype(float), P, shape)
