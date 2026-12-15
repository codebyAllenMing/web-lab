"""frame(t) -> image. Geometry once (the static G-buffer), light every frame.

Per frame: state from the clock -> copy the static G-buffer and cast the moving shapes into it ->
light the opaque layer -> every object's paint() -> glass on top -> tone map.
"""

from __future__ import annotations

import time
from typing import Optional

import numpy as np

from beach import clock, lighting, post
from beach.camera import Camera
from beach.gbuffer import GBuffer
from beach.types import Frame, State

DEBUG_MODES = ("material", "normal", "depth")
_KIND_COLORS = np.array([(40, 40, 60), (200, 170, 120), (150, 230, 255), (40, 110, 220), (255, 230, 80)], np.uint8)


class Renderer:
    """Holds the camera, the objects and the static G-buffer. Reusable for any number of frames."""

    def __init__(self, objects: Optional[list] = None, camera: Optional[Camera] = None):
        if objects is None:
            from beach.scene import OBJECTS
            objects = OBJECTS
        self.objects = list(objects)
        self.names = [o.name for o in self.objects]
        self.camera = camera or Camera()
        self.timings: dict[str, float] = {}

        start = time.perf_counter()
        self.static = GBuffer(self.camera)
        self.static_shapes: list = []
        self.static_counts: list[int] = []  # static shapes per object: where its moving parts start
        for obj_id, obj in enumerate(self.objects):
            shapes = _call(obj, "static_shapes")
            for part, shape in enumerate(shapes):
                self.static.cast(shape, obj_id, len(self.static_shapes), part)
                self.static_shapes.append(shape)
            self.static_counts.append(len(shapes))
        self.timings["static_gbuffer"] = time.perf_counter() - start

    def linear(self, t: float, state: Optional[State] = None) -> tuple[np.ndarray, GBuffer, State]:
        """Flat linear colours (n, 3) before tone mapping, with the frame's G-buffer and state."""
        clk = time.perf_counter()
        s = state or clock.state_at(t)
        gb = self.static.copy()
        shapes = list(self.static_shapes)
        lights = []
        for obj_id, obj in enumerate(self.objects):
            for part, shape in enumerate(_call(obj, "moving_shapes", s), self.static_counts[obj_id]):
                gb.cast(shape, obj_id, len(shapes), part)
                shapes.append(shape)
            lights.extend(_call(obj, "lights", s))
        clk = self._lap("gbuffer", clk)

        casters = [sh for sh in shapes if sh.material.shadows]
        color = lighting.shade(gb, s, casters, lights)
        clk = self._lap("light", clk)

        layer = gb.opaque
        frame = Frame(
            width=self.camera.width, height=self.camera.height, color=color,
            sky=~np.isfinite(layer.depth), depth=layer.depth,
            P=self.camera.eye + self.camera.dirs * np.where(np.isfinite(layer.depth), layer.depth, 0.0)[:, None],
            N=layer.normal, uv=layer.uv, dirs=self.camera.dirs, obj=layer.obj, shape=layer.shape,
            part=layer.part,
            kind=layer.kind, names=self.names, camera=self.camera,
        )
        for obj in self.objects:
            _call(obj, "paint", s, frame)
        clk = self._lap("paint", clk)

        lighting.composite_glass(color, gb, s, lights)
        self._lap("glass", clk)
        return color, gb, s

    def frame(self, t: float) -> np.ndarray:
        """(height, width, 3) uint8 sRGB at loop position t."""
        color, _, _ = self.linear(t)
        clk = time.perf_counter()
        image = post.finish(color, self.camera.width, self.camera.height)
        self._lap("post", clk)
        return image

    def debug(self, t: float, mode: str) -> np.ndarray:
        """material: one colour per material kind, shaded by object; normal; depth (near = bright)."""
        _, gb, _ = self.linear(t)
        cam = self.camera
        glass = gb.glass.depth < gb.opaque.depth
        pick = lambda name: np.where(glass.reshape(-1, *[1] * (getattr(gb.opaque, name).ndim - 1)),
                                     getattr(gb.glass, name), getattr(gb.opaque, name))
        if mode == "material":
            image = _KIND_COLORS[pick("kind")].astype(float)
            image *= (0.7 + 0.3 * ((pick("obj") * 37 % 5) / 4.0))[:, None]  # tell objects apart
        elif mode == "normal":
            image = (pick("normal") * 0.5 + 0.5) * 255.0
            image[pick("kind") == 0] = 0.0
        elif mode == "depth":
            depth = pick("depth")
            near = 1.0 / (1.0 + depth / 4.0)  # 1 at the eye, 0.5 at 4 m, 0 at infinity
            image = np.repeat((np.where(np.isfinite(depth), near, 0.0) * 255.0)[:, None], 3, axis=1)
        else:
            raise ValueError(f"unknown debug mode {mode!r}; choose from {DEBUG_MODES}")
        return image.astype(np.uint8).reshape(cam.height, cam.width, 3)

    def _lap(self, name: str, since: float) -> float:
        now = time.perf_counter()
        self.timings[name] = now - since
        return now


def _call(obj, method: str, *args) -> list:
    fn = getattr(obj, method, None)
    return (fn(*args) or []) if fn else []


_default: Optional[Renderer] = None


def frame(t: float) -> np.ndarray:
    """The whole scene (beach.scene.OBJECTS) at loop position t, as (180, 320, 3) uint8."""
    global _default
    if _default is None:
        _default = Renderer()
    return _default.frame(t)
