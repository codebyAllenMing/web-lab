"""Tone map and enlargement. Trimmed copy of experiment 0002's post.py."""

from __future__ import annotations

import numpy as np

KNEE = 0.6  # linear values below this pass unchanged; above, they roll off toward 1


def tone_map(linear: np.ndarray, exposure: float = 1.0) -> np.ndarray:
    """Linear RGB -> uint8 sRGB."""
    x = np.maximum(linear * exposure, 0.0)
    x = np.where(x > KNEE, KNEE + (1.0 - KNEE) * np.tanh(np.maximum(x - KNEE, 0.0) / (1.0 - KNEE)), x)
    srgb = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - 0.055)
    return (np.clip(srgb, 0.0, 1.0) * 255.0 + 0.5).astype(np.uint8)


def shrink(linear: np.ndarray, width: int, height: int, samples: int) -> np.ndarray:
    """Average samples x samples rays into each pixel: flat (n, 3) -> (height, width, 3), still linear.

    Values are cut at 1 first, or one very bright sample would decide the whole pixel.
    """
    return np.minimum(linear, 1.0).reshape(height, samples, width, samples, 3).mean(axis=(1, 3))


def enlarge(image: np.ndarray, scale: int) -> np.ndarray:
    """Nearest-neighbour enlargement: every pixel becomes a scale x scale square."""
    return np.repeat(np.repeat(image, scale, axis=0), scale, axis=1)
