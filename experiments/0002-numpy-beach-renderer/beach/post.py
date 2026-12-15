"""After the light: tone map to 8-bit sRGB, then (phase 6) the dot-matrix look."""

from __future__ import annotations

import numpy as np

from beach import config

KNEE = 0.6  # linear values below this pass unchanged; above, they roll off toward 1


def tone_map(linear: np.ndarray, exposure: float = config.EXPOSURE) -> np.ndarray:
    """Linear RGB (any shape, last axis 3) -> uint8 sRGB.

    Identity up to KNEE, so a colour taken from the reference with beach.types.rgb() comes out as
    it went in when the light on it is 1; brighter values compress instead of clipping, per channel,
    so a very bright orange drifts toward yellow-white like an overexposed sun.
    """
    x = np.maximum(linear * exposure, 0.0)
    over = np.maximum(x - KNEE, 0.0) / (1.0 - KNEE)
    x = np.where(x > KNEE, KNEE + (1.0 - KNEE) * np.tanh(over), x)
    srgb = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - 0.055)
    return (np.clip(srgb, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)


def enlarge(image: np.ndarray, scale: int) -> np.ndarray:
    """Plain nearest-neighbour enlargement: (h, w, 3) uint8 -> (h * scale, w * scale, 3) uint8."""
    return np.repeat(np.repeat(image, scale, axis=0), scale, axis=1)


# --- The dot matrix (phase 6) ---------------------------------------------------------------------
# Every internal pixel is shown as one round dot in a scale x scale cell on a dark ground, as in the
# piece this experiment studies. The numbers were chosen by looking at 1920x1080 (NOTES, phase 6).
DOT_RADIUS = 0.45                 # of the cell: 2.7 output pixels at 6x, so dots almost touch
DOT_EDGE = 0.9                    # output pixels over which a dot's edge fades (anti-aliasing)
DOT_GROUND = (9, 10, 13)          # sRGB: the panel between the dots, not quite black
DOT_KNEE = 0.75                   # linear: a brightened dot is exact up to here, then rolls off toward white
DOT_MIN_SCALE = 3                 # below this a cell has no room for a dot: plain enlargement

_TO_LINEAR = np.where(np.arange(256) <= 10, np.arange(256) / 255.0 / 12.92,
                      ((np.arange(256) / 255.0 + 0.055) / 1.055) ** 2.4).astype(np.float32)
_STEPS = 4095                     # linear light is put back into sRGB through a table this fine
_x = np.arange(_STEPS + 1) / _STEPS
_TO_SRGB = (np.clip(np.where(_x <= 0.0031308, _x * 12.92, 1.055 * _x ** (1 / 2.4) - 0.055), 0.0, 1.0)
            * 255.0 + 0.5).astype(np.uint8)
del _x


def dot_mask(scale: int) -> np.ndarray:
    """(scale, scale) coverage of one dot, 0..1: a disc of DOT_RADIUS with a linear edge DOT_EDGE wide."""
    c = np.arange(scale) + 0.5 - scale / 2.0
    d = np.hypot(c[:, None], c[None, :])
    return np.clip((DOT_RADIUS * scale + DOT_EDGE / 2.0 - d) / DOT_EDGE, 0.0, 1.0)


def dot_gain(scale: int) -> float:
    """What a dot's light is multiplied by to make up for the dark gaps: 1 / the mask's mean."""
    return float(1.0 / dot_mask(scale).mean())


def dot_matrix(image: np.ndarray, scale: int = 6) -> np.ndarray:
    """Show each pixel as a round dot in a scale x scale cell: (h, w, 3) uint8 -> (h * scale, w * scale, 3) uint8.

    Done in linear light, where the eye averages dots and gaps. The gaps take away 1 - mean(mask) of
    the light, so each dot is brightened by g = dot_gain(scale), 1.54 at 6x. A dot cannot be brighter
    than white, so above DOT_KNEE the gain rolls off (tanh, like the tone map), on the pixel's largest
    channel and for all three channels alike, which keeps hue and saturation. Up to a linear value of
    DOT_KNEE / g (0.49, sRGB 184) a pixel keeps its average brightness exactly; brighter ones lose up
    to 1 - 1 / g of it.

    The mask has few distinct values (4 at 6x), so the colours are worked out per value at the small
    size and written into the large image row by row of the cell.
    """
    if scale < DOT_MIN_SCALE:
        return enlarge(image, scale)
    h, w, _ = image.shape
    mask = dot_mask(scale)
    g = 1.0 / mask.mean()
    linear = _TO_LINEAR[image]
    top = np.maximum(linear.max(axis=2, keepdims=True), 1e-6)
    lifted = top * g
    over = np.maximum(lifted - DOT_KNEE, 0.0) / (1.0 - DOT_KNEE)
    lifted = np.where(lifted > DOT_KNEE, DOT_KNEE + (1.0 - DOT_KNEE) * np.tanh(over), lifted)
    ground = _TO_LINEAR[np.array(DOT_GROUND)]
    lift = linear * (lifted / top) - ground
    values = np.unique(mask)
    shades = {v: (np.broadcast_to(np.array(DOT_GROUND, np.uint8), image.shape) if v <= 0.0 else
                  _TO_SRGB[((ground + v * lift) * _STEPS + 0.5).astype(np.uint16)]) for v in values}
    out = np.empty((h, scale, w, scale, 3), np.uint8)
    for dy in range(scale):
        for dx in range(scale):
            out[:, dy, :, dx] = shades[mask[dy, dx]]
    return out.reshape(h * scale, w * scale, 3)


def finish(linear: np.ndarray, width: int, height: int) -> np.ndarray:
    """Flat linear colours (n, 3) -> (height, width, 3) uint8 at the internal resolution."""
    return tone_map(linear).reshape(height, width, 3)
