"""What everything looks like: colours, and the pictures painted flat on things. Linear RGB."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from room.noise import cell, smoothstep, value
from room.scene import BED_X, BED_Z, FRONT, MUG
from room.shapes import rgb

PRIVATE = Path(__file__).resolve().parent.parent / "private"   # optional pictures, git-ignored

COLORS = {
    "wall": "#c9a988", "ceiling": "#bd9f84", "trim": "#d8c2a6", "wood": "#b88d62", "curtain": "#b3a3a8", "sheet": "#d9c6b4",
    "throw": "#86688f", "pillow": "#d8c2b4", "pillow 2": "#a584a4", "sofa": "#8f7d72", "knit": "#ab947d", "chair": "#5d4168",
    "cardigan": "#94836f", "black": "#231e1d", "pot": "#d3c0aa", "pot 2": "#8d6a52", "leaf": "#4d6b36", "leaf 2": "#6b8544",
    "stem": "#55703c", "flower": "#c58fb0", "flower 2": "#dba3a8", "tulip": "#fff0dc", "globe": "#8a7c50", "glass": "#cfa877", "wax": "#f0d8b0",
    "mug": "#e4d5c2", "owl": "#7c5446", "beak": "#f0b35c", "ribbon": "#f096b0", "ribbon knot": "#c86486", "cocoa": "#7a4a2e", "marshmallow": "#f6e3cb", "pages": "#dcc7a4", "cover": "#3a2a22", "toy": "#cfa06c", "toy 2": "#e6d3bb", "tube": "#a8647a",
    "pen": "#1c1a1e", "cat": "#fbf5ee", "bulb": "#e8dcc4", "neon": "#e9d9d0", "lit shade": "#d8c4a0", "lit glass": "#bfa888", "lit wax": "#efe2c8", "frame": "#8b6444", "basket": "#9c7450", "shade": "#e0c9a4", "aluminium": "#d5d6da", "brass": "#a8844f",
    **{f"book {i}": c for i, c in enumerate(("#7d4a44", "#cdb898", "#4f5d66", "#a87870", "#6c6a52", "#3b3a48", "#b59c78", "#6a4a68"))},
}
GLOW = {"bulb": (2.6, 1.7, 0.85), "neon": (2.3, 1.25, 0.62), "lit shade": (1.15, 0.66, 0.30), "lit glass": (0.62, 0.30, 0.10), "lit wax": (1.0, 0.62, 0.27)}


# --- Pictures painted flat on things ----------------------------------------------------------------------------

def _pages() -> np.ndarray:
    """The open sketchbook: flowers and a cup on the left page, a half-finished cat at the window on the right."""
    im = Image.new("RGB", (880, 620), "#e2cda9")
    d = ImageDraw.Draw(im)
    ink, pale = "#80675a", "#b79d85"
    for x, y, r in ((130, 130, 34), (215, 200, 26), (95, 235, 24)):
        for k in range(5):
            a = k * 1.257
            d.ellipse((x + r * np.cos(a) - r * 0.6, y + r * np.sin(a) - r * 0.6, x + r * np.cos(a) + r * 0.6, y + r * np.sin(a) + r * 0.6), outline=ink, width=5)
        d.line((x, y + r * 1.6, 160, 360), fill=ink, width=5)
    d.ellipse((265, 400, 375, 436), outline=ink, width=5)
    d.arc((265, 370, 375, 540), 0, 180, fill=ink, width=5)
    def y(v):                                                 # the drawing keeps to the upper part of the page
        return 50 + (v - 70) * 0.84
    d.rectangle((500, y(70), 830, y(480)), outline=pale, width=5)
    d.line((665, y(70), 665, y(480)), fill=pale, width=5)
    d.line((480, y(490), 845, y(490)), fill=ink, width=6)
    d.arc((560, y(260), 760, y(600)), 165, 375, fill=ink, width=6)
    d.ellipse((600, y(180), 720, y(285)), outline=ink, width=6)
    d.line((605, y(215), 600, y(150), 645, y(185)), fill=ink, width=6)
    d.line((675, y(185), 720, y(150), 715, y(215)), fill=ink, width=6)
    d.arc((730, y(380), 830, y(560)), 200, 10, fill=ink, width=6)
    soft = "#957a69"                                          # small studies below: a cat asleep, wool, paws, a fish, a twig
    d.ellipse((492, 446, 606, 530), outline=soft, width=5)
    d.arc((508, 462, 590, 530), 20, 200, fill=soft, width=5)
    d.ellipse((498, 452, 544, 492), outline=soft, width=5)
    d.line((502, 460, 500, 438, 516, 452), fill=soft, width=5)
    d.line((526, 452, 540, 438, 542, 462), fill=soft, width=5)
    d.ellipse((640, 452, 698, 506), outline=soft, width=5)
    d.arc((630, 440, 690, 512), 300, 70, fill=soft, width=4)
    d.arc((650, 458, 720, 530), 170, 290, fill=soft, width=4)
    d.line([(690, 500), (712, 516), (700, 534), (676, 538), (660, 552), (690, 566)], fill=soft, width=4, joint="curve")
    for px, py in ((512, 572), (566, 586), (618, 560)):
        d.ellipse((px - 9, py - 6, px + 9, py + 9), fill=soft)
        for k in (-1, 0, 1):
            d.ellipse((px + k * 11 - 4, py - 19 + 4 * abs(k), px + k * 11 + 4, py - 11 + 4 * abs(k)), fill=soft)
    d.ellipse((742, 440, 792, 466), outline=soft, width=5)
    d.line((742, 453, 722, 441, 722, 466, 742, 453), fill=soft, width=5)
    d.line([(812, 484), (826, 462), (846, 440)], fill=soft, width=5)
    for px, py in ((812, 462), (836, 470), (826, 444), (852, 452)):
        d.ellipse((px - 9, py - 6, px + 9, py + 6), outline=soft, width=4)
    return np.asarray(im, float) / 255


BED_SCALE = 400                                              # pixels of the printed cloth to a metre


def _bunny(d, x, y, r, tall=1.0) -> None:
    """A round pink rabbit; tall stretches it along the cloth, for places seen at a flat angle."""
    line, pink, w = "#7a4436", "#f48fab", max(3, int(r * 0.13))
    def oval(cx, cy, a, b, fill, edge=None):
        d.ellipse((x + cx * r - a * r, y + (cy * r - b * r) * tall, x + cx * r + a * r, y + (cy * r + b * r) * tall), fill=fill, outline=edge, width=w if edge else 0)
    for k in (-1, 1):
        oval(0.34 * k, -1.18, 0.20, 0.52, pink, line)
        oval(0.50 * k, 0.95, 0.24, 0.24, pink, line)
        oval(1.02 * k, 0.20, 0.26, 0.18, pink, line)
    oval(0, 0, 1.0, 0.95, pink, line)
    oval(0, -0.10, 0.30, 0.20, "#fff6f2")
    oval(0, 0.56, 0.30, 0.20, "#fff6f2")
    for k in (-1, 1):
        oval(0.26 * k, -0.32, 0.09, 0.09, line)
        oval(0.66 * k, -0.08, 0.18, 0.14, "#e4567f")


def _bird(d, x, y, r, tall=1.0) -> None:
    line, w = "#7a4436", max(3, int(r * 0.13))
    def oval(cx, cy, a, b, fill, edge=None):
        d.ellipse((x + cx * r - a * r, y + (cy * r - b * r) * tall, x + cx * r + a * r, y + (cy * r + b * r) * tall), fill=fill, outline=edge, width=w if edge else 0)
    for k in (-1, 1):
        oval(0.95 * k, 0.25, 0.28, 0.18, "#fffaf2", line)
    oval(0, 0, 1.0, 0.92, "#fffaf2", line)
    oval(0, -0.12, 0.20, 0.13, "#f0b53a", line)
    for k in (-1, 1):
        oval(0.36 * k, -0.28, 0.09, 0.09, line)
        oval(0.62 * k, -0.02, 0.18, 0.14, "#f59cb4")


def _cloth(width, height, seed, count, size) -> tuple:
    rng = np.random.default_rng(seed)
    im = Image.new("RGB", (int(width * BED_SCALE), int(height * BED_SCALE)), "#f6bccf")
    d = ImageDraw.Draw(im)
    for i in range(count):
        x, y, r = rng.uniform(0, im.width), rng.uniform(0, im.height), size * rng.uniform(0.7, 1.1)
        color = ("#f4d94e", "#6fcbd8", "#ea86a6", "#fff4ee")[i % 4]
        if i % 3 == 0:
            d.polygon((x, y - r, x - r, y + r * 0.7, x + r, y + r * 0.7), fill=color)
        elif i % 3 == 1:
            d.ellipse((x - r, y - r, x + r, y + r), fill=color)
            d.ellipse((x - r * 0.35, y - r * 0.35, x + r * 0.35, y + r * 0.35), fill="#fff4ee")
        else:
            d.polygon((x - r, y - r * 0.7, x - r, y + r * 0.7, x + r, y - r * 0.7, x + r, y + r * 0.7), fill=color)
    return im, d


def _bedding() -> np.ndarray:
    """The quilt cover laid flat: the far end of the bed at the top, the edge at 0.9 m, then the part hanging down."""
    im, d = _cloth(2.2, 1.32, 3, 92, 13)
    m = BED_SCALE
    for x, kind in ((0.20, _bunny), (0.56, _bird), (0.92, _bunny), (1.30, _bird), (1.70, _bunny)):
        kind(d, x * m, 1.105 * m, 0.098 * m)
    for x, y, kind in ((0.36, 0.60, _bird), (0.78, 0.52, _bunny), (1.16, 0.62, _bird), (1.55, 0.50, _bunny)):
        kind(d, x * m, y * m, 0.092 * m, 2.6)                 # drawn long: from the camera the top is seen at 14 degrees
    return np.asarray(im, float) / 255


def _pillowcase(seed: int) -> np.ndarray:
    im, d = _cloth(0.54, 0.42, seed, 15, 13)
    (_bunny if seed % 2 else _bird)(d, 0.27 * BED_SCALE, 0.22 * BED_SCALE, 0.100 * BED_SCALE)
    return np.asarray(im, float) / 255


def pressed() -> np.ndarray | None:
    """Optional: marks pressed into the sketchbook, as a mask over both its pages (0..1)."""
    file = PRIVATE / "sketch.png"
    if not file.exists():
        return None
    mask, out = Image.open(file).convert("L"), Image.new("L", (880, 620))
    mask = mask.resize((round(112 * mask.width / mask.height), 112), Image.LANCZOS)
    out.paste(mask, (862 - mask.width, 492))
    return np.asarray(out, float) / 255


def _book() -> np.ndarray:
    """The cover of the book in front, our own design: the title, a sun going down into the sea, the original title."""
    im = Image.new("RGB", (600, 784), "#1b2b4b")
    d = ImageDraw.Draw(im)
    gold = "#f2c877"
    d.rectangle((18, 18, 581, 765), outline="#b98f4c", width=8)
    fonts = Path("/System/Library/Fonts")                     # macOS; elsewhere the cover stays without words
    chinese, latin = fonts / "STHeiti Medium.ttc", fonts / "Supplemental" / "Georgia Bold.ttf"
    if chinese.exists() and latin.exists():
        big = ImageFont.truetype(str(chinese), 182)
        for i, ch in enumerate("臣服實驗"):
            d.text((205 + 190 * (i % 2), 138 + 186 * (i // 2)), ch, font=big, fill=gold, anchor="mm", stroke_width=2, stroke_fill=gold)
        for i, (word, size) in enumerate((("THE", 50), ("SURRENDER", 72), ("EXPERIMENT", 69))):
            d.text((300, 575 + i * 66), word, font=ImageFont.truetype(str(latin), size), fill="#f6e6c6", anchor="mm")
    d.pieslice((225, 432, 375, 582), 180, 360, fill="#ef8f5a")
    for i, half in enumerate((215, 150)):
        d.line((300 - half, 512 + i * 16, 300 + half, 512 + i * 16), fill="#7fa0c4", width=7)
    return np.asarray(im, float) / 255


def _print(seed: int) -> np.ndarray:
    """An instant photo of nobody: a couple of dark figures before something bright, or an evening sky."""
    rng = np.random.default_rng(seed)
    im = Image.new("RGB", (60, 72), "#e2d2bb")
    d = ImageDraw.Draw(im)
    back = [tuple(int(c) for c in np.array(b) * rng.uniform(0.7, 1.1)) for b in ((150, 120, 100), (110, 100, 110), (190, 130, 90), (90, 85, 80))][rng.integers(4)]
    d.rectangle((6, 6, 53, 54), fill=back)
    for _ in range(rng.integers(1, 4)):
        x, r = rng.integers(14, 46), rng.integers(5, 9)
        d.ellipse((x - r, 24 - r, x + r, 24 + r), fill=(60, 42, 36))
        d.rectangle((x - r - 2, 28 + r // 2, x + r + 2, 54), fill=tuple(int(c) for c in rng.integers(40, 150, 3)))
    return np.asarray(im, float) / 255


def _letter() -> np.ndarray:
    """A letter by hand: lines that look like writing and say nothing, folded twice."""
    rng = np.random.default_rng(12)
    im = Image.new("RGB", (440, 600), "#f7ecd9")
    d = ImageDraw.Draw(im)
    for y in (200, 400):
        d.line((0, y, 440, y), fill="#d8c6ab", width=6)
    rows = [(40, 52, 190)] + [(40, 112 + i * 44, 400 - (150 if i in (4, 8) else rng.integers(0, 40))) for i in range(9)] + [(250, 540, 390)]
    for x, y, end in rows:
        while x < end:
            word = rng.integers(26, 70)
            steps = np.arange(0, word, 7)
            d.line([(x + a, y + (-1) ** k * rng.uniform(4, 13)) for k, a in enumerate(steps)], fill="#4a4f78", width=5, joint="curve")
            x += word + 16
    return np.asarray(im, float) / 255


def _envelope() -> np.ndarray:
    im = Image.new("RGB", (440, 300), "#ead3bd")
    d = ImageDraw.Draw(im)
    d.line((0, 0, 220, 170, 440, 0), fill="#b8977c", width=7)
    d.line((0, 300, 165, 130), fill="#d2b79d", width=5)
    d.line((440, 300, 275, 130), fill="#d2b79d", width=5)
    d.ellipse((184, 132, 256, 204), fill="#a03a4c")
    d.ellipse((200, 148, 240, 188), outline="#7c2838", width=6)
    return np.asarray(im, float) / 255


def _own_print() -> np.ndarray:
    """One print on the wall may be a picture of one's own."""
    file = PRIVATE / "print.png"
    return np.asarray(Image.open(file).convert("RGB"), float) / 255 if file.exists() else _print(3)


def _sunset() -> np.ndarray:
    im = Image.new("RGB", (60, 72), "#e8dac4")
    d = ImageDraw.Draw(im)
    for y in range(6, 55):
        k = (y - 6) / 48
        d.line((6, y, 53, y), fill=(int(90 + 160 * k) if y < 34 else 90, int(60 + 90 * k) if y < 34 else 50, int(80 - 20 * k) if y < 34 else 50))
    d.ellipse((24, 24, 36, 36), fill=(255, 214, 130))
    d.line((10, 62, 40, 61), fill=(90, 70, 60), width=2)
    return np.asarray(im, float) / 255


PICTURES = {"own print": _own_print(), "case 1": _pillowcase(1), "case 2": _pillowcase(2), "pages": _pages(), "sunset": _sunset(), "letter": _letter(), "book cover": _book(), "envelope": _envelope(), **{f"print {i}": _print(i) for i in range(12)}}


def _heart(x, y) -> np.ndarray:
    """The outline of a heart about two units across, y up."""
    def inside(k):
        a, b = x / k, y / k
        return (a * a + b * b - 1) ** 3 - a * a * b ** 3 < 0
    return inside(1.0) & ~inside(0.66)


BEDDING = _bedding()


FOLDED = {"denim": "#5d7ea3", "sage": "#a3b48c", "cream": "#f3e6cc", "lilac": "#b7a2cf", "white": "#f7f2ea"}


def display(q, t=0.0) -> np.ndarray:
    """What the lit screen shows (linear): thin black bezel, the notch, soft bands of dusk colours."""
    x, y = q[:, 0] / 0.157, q[:, 1] / 0.102
    k = y * 0.5 + 0.5 + 0.16 * np.sin(x * 2.6 + 0.6 + 0.9 * np.sin(2 * np.pi * t)) + 0.05 * np.sin(x * 5 - 2 * np.pi * 2 * t)
    c = np.stack([np.interp(k, (0.0, 0.35, 0.6, 1.0), [rgb(h)[i] for h in ("#3a2f6e", "#b0568f", "#f09a6c", "#8fb4dc")]) for i in range(3)], axis=1)
    c = c * (1 + 0.35 * smoothstep(0.03, 0.0, np.abs(k - 0.48)))[:, None]
    menu = y > 0.90
    c = np.where(menu[:, None], c * 0.75, c)
    dock = (np.abs(x) < 0.42) & (np.abs(y + 0.84) < 0.055)
    c = np.where(dock[:, None], 0.5 * c + 0.28, c)
    black = (np.abs(x) > 0.955) | (np.abs(y) > 0.945) | ((np.abs(x) < 0.10) & (y > 0.85))
    return np.where(black[:, None], 0.004, c * 1.05)


def paint(material: str, q: np.ndarray, P: np.ndarray, shape) -> np.ndarray:
    """Linear colour of a surface, from its own coordinates q and the room's P."""
    if material in PICTURES:                                  # own x to the right, own y (or z, lying flat) up
        im = PICTURES[material]
        flat = shape.half[1] < shape.half[2]
        a, b = q[:, 0] / shape.half[0], (q[:, 2] / shape.half[2] if flat else q[:, 1] / shape.half[1])
        if not flat:
            a = -a
        h, w = im.shape[:2]
        shine = 0.72 if material == "book cover" else 1.0        # or it would be the first thing one sees
        return shine * im[np.clip((1 - b) / 2 * h, 0, h - 1).astype(int), np.clip((a + 1) / 2 * w, 0, w - 1).astype(int)] ** 2.2
    if material.startswith("folded"):                         # a soft crease on the folded edge; the cream one is knitted
        c = np.broadcast_to(rgb(FOLDED[material[7:]]), P.shape)
        h = q[:, 1] / shape.half[1]
        c = c * (1.45 - 0.35 * smoothstep(0.16, 0.0, np.abs(h + 0.25 - 0.15 * np.sin(q[:, 0] * 14))) * (np.abs(q[:, 2]) > shape.half[2] * 0.75))[:, None]
        if material.endswith("cream"):
            c = c * (0.80 + 0.25 * np.abs(np.sin(q[:, 0] * 190)))[:, None]
        return c
    if material == "bedding":
        along = np.where(P[:, 2] > BED_Z + 0.03, 0.9 - (P[:, 2] - BED_Z), 0.9 + (0.49 - P[:, 1]))
        h, w = BEDDING.shape[:2]
        c = BEDDING[np.clip(along * BED_SCALE, 0, h - 1).astype(int), np.clip((P[:, 0] - BED_X) * BED_SCALE, 0, w - 1).astype(int)] ** 2.2
        return c * (0.80 + 0.35 * value(P[:, 0] * 8 + P[:, 1] * 6, P[:, 2] * 6 - P[:, 1] * 3))[:, None]
    if material == "floor":
        row = np.floor(P[:, 0] / 0.13)
        along = P[:, 2] + 2.1 * cell(row, row * 0 + 5)
        c = rgb("#6b4a33") * (0.62 + 0.55 * cell(np.floor(along / 1.3) + 40, row + 9) + 0.35 * value(P[:, 0] * 60, along * 4))[:, None]
        gap = np.abs(P[:, 0] / 0.13 - np.round(P[:, 0] / 0.13)) * 0.13
        return c * (0.55 + 0.45 * smoothstep(0.001, 0.006, gap))[:, None]
    if material == "cocoa":                                   # milk foam spreads round the marshmallows and clings to the rim
        x, z = P[:, 0] - MUG[0], P[:, 2] - MUG[2]
        blot = np.hypot(x + 0.008, z - 0.009) + 0.012 * value(x * 110 + 5, z * 110) + 0.006 * value(x * 260, z * 260)
        foam = 0.75 * smoothstep(0.041, 0.024, blot) + 0.55 * smoothstep(0.050, 0.057, np.hypot(x, z) + 0.005 * value(x * 180, z * 180 + 9))
        return rgb("#6e4029") + (rgb("#c79a72") - rgb("#6e4029")) * np.clip(foam, 0, 0.85)[:, None]
    if material == "dark wood":
        g = 0.6 * value(P[:, 0] * 4, P[:, 2] * 55) + 0.4 * value(P[:, 0] * 11 + 7, P[:, 2] * 150)
        # Where the mug stands: the few rays of the corner light cannot show so small a shadow.
        near = np.hypot(P[:, 0] - MUG[0] - 0.006, P[:, 2] - MUG[2] + 0.008) - 0.058
        touch = 1 - 0.80 * np.exp(-np.maximum(near, 0) / 0.016) * (P[:, 1] > FRONT - 0.005)
        return rgb("#5a3824") * ((0.45 + 1.1 * g) * touch)[:, None]
    c = np.broadcast_to(rgb(COLORS[material]), P.shape)
    if material == "owl":
        x, y, front = *(q[:, :2] * (0.051 / shape.half[0])).T, q[:, 2] * (0.051 / shape.half[0]) > 0.006
        side, row = np.abs(x), np.floor((y + 0.05) / 0.0105)
        c = c * (1.01 + 0.18 * value(x * 230, y * 230 + q[:, 2] * 82))[:, None]
        across = x / 0.0125 + 0.5 * (row % 2)
        speck = np.hypot((across - np.round(across)) * 0.0125, (y + 0.05) - (row + 0.5) * 0.0105) < 0.0024
        lid = (np.abs(np.hypot(side - 0.0145, y - 0.0165) - 0.0068) < 0.0022) & (y < 0.0155)                                 # asleep
        for where, color in ((np.hypot(x / 1.2, y + 0.026) < 0.0215, rgb("#e9cfae") * 1.5), (speck & (y < -0.012) & (side < 0.021), rgb("#5d3c32")),
                             (np.hypot(side - 0.0145, y - 0.0125) < 0.0158, rgb("#f3dfc2") * 1.35), (np.hypot(side - 0.0285, (y - 0.0005) * 1.25) < 0.0052, rgb("#f2a0a6") * 1.15),
                             (lid, rgb("#3a2622"))):
            c = np.where((where & front)[:, None], color, c)
        return c
    if material in ("wood", "frame"):
        return c * (0.70 + 0.5 * value(P[:, 0] * 14 + P[:, 2] * 4, P[:, 1] * 50 + P[:, 2] * 9))[:, None]
    if material in ("wall", "ceiling"):
        return c * (0.86 + 0.28 * value(P[:, 0] * 3 + P[:, 2] * 3, P[:, 1] * 3))[:, None]
    if material in ("knit", "cardigan"):
        return c * (0.62 + 0.6 * np.abs(np.sin(P[:, 2] * 95 + 2.2 * np.sin(P[:, 1] * 70))))[:, None]
    if material in ("sheet", "throw", "sofa", "pillow", "pillow 2"):
        fold = value(P[:, 0] * 9 + P[:, 1] * 5, P[:, 2] * 7 - P[:, 1] * 6)
        return c * (0.72 + 0.5 * fold + 0.12 * value(P[:, 0] * 90, P[:, 2] * 90 + P[:, 1] * 70))[:, None]
    if material == "curtain":
        return c * (0.65 + 0.5 * np.abs(np.sin(P[:, 0] * 48 + P[:, 1] * 2)))[:, None]
    if material == "globe":
        land = value(q[:, 0] * 22 + 3, q[:, 1] * 22) > 0.52
        return np.where(land[:, None], rgb("#a88a4a"), rgb("#3e5a62"))
    if material == "aluminium":                               # keys and trackpad on the half that lies flat
        flat = shape.half[1] < 0.02
        x, z = q[:, 0], q[:, 2]
        keys = flat & (np.abs(x) < 0.140) & (z > -0.092) & (z < 0.012) & (q[:, 1] > 0)
        gap = (np.abs(x / 0.020 - np.round(x / 0.020)) < 0.07) | (np.abs(z / 0.0175 - np.round(z / 0.0175)) < 0.08)
        c = np.where((keys & ~gap)[:, None], rgb("#1b1b1e"), np.where(keys[:, None], rgb("#55565a"), c))
        pad = flat & (np.abs(np.abs(x) - 0.052) < 0.0016) & (np.abs(z - 0.060) < 0.038)
        return np.where(pad[:, None], rgb("#8d8e93"), c)
    if material == "cat":
        p, face = (q + shape.middle) / shape.size, shape.face
        c = np.broadcast_to(rgb("#fff8f0"), P.shape) * (1.35 + 0.16 * value(p[:, 0] * 120 + p[:, 1] * 60, p[:, 1] * 160))[:, None]
        for k in (-1, 1):                                     # inside of the ears, then the eyes
            ear = np.linalg.norm(p - face.at(0.016, 0.042 * k, 0.058), axis=1) < 0.018
            c = np.where(ear[:, None], rgb("#e79b94"), c)
            eye = np.linalg.norm(p - face.at(0.052, 0.0245 * k, 0.005), axis=1)
            height = (p - face.at(0.052, 0.0245 * k, 0.005)) @ face.top
            if shape.eyes == 0:
                c = np.where((eye < 0.0115)[:, None], rgb("#1d1a18"), c)
                c = np.where((np.linalg.norm(p - face.at(0.057, 0.0245 * k - 0.003, 0.010), axis=1) < 0.0045)[:, None], rgb("#e9e2d2"), c)
            else:                                             # the lid comes down; shut, a thin line is left
                c = np.where(((eye < 0.0115) & (height < (-0.001 if shape.eyes == 1 else -0.0045)))[:, None], rgb("#3a302c"), c)
        return np.where((np.linalg.norm(p - face.at(0.067, 0, -0.012), axis=1) < 0.0085)[:, None], rgb("#dd7f80"), c)
    if material == "mug":
        heart = _heart((q[:, 0] + 0.008) / 0.026, (q[:, 1] - 0.004) / 0.026)
        return np.where((heart & (q[:, 2] > 0))[:, None], rgb("#b98a3c"), c)
    return c
