"""The G-buffer: what every pixel sees, kept as flat per-pixel arrays.

Two layers: `opaque` (the nearest diffuse / water / emissive surface) and `glass` (the nearest glass
surface, composited over the lit image afterwards, so what is behind glass stays visible).

Static shapes are cast once at start-up. Each frame copies that buffer and casts the moving shapes
into the copy, each only inside its screen rectangle.
"""

from __future__ import annotations

import numpy as np

from beach.camera import Camera
from beach.shapes import Shape
from beach.types import KIND_CODE


class Layer:
    FIELDS = ("depth", "normal", "uv", "albedo", "kind", "obj", "shape", "part", "emission", "alpha", "translucency",
              "shadowed", "lamplit")

    def __init__(self, n: int):
        self.depth = np.full(n, np.inf)
        self.normal = np.zeros((n, 3))
        self.uv = np.zeros((n, 2))
        self.albedo = np.zeros((n, 3))
        self.kind = np.zeros(n, dtype=np.int8)
        self.obj = np.full(n, -1, dtype=np.int16)
        self.shape = np.full(n, -1, dtype=np.int32)  # index in the frame's list of all shapes
        self.part = np.full(n, -1, dtype=np.int32)   # index among the shapes of its own object
        self.emission = np.zeros(n)
        self.alpha = np.zeros(n)
        self.translucency = np.zeros(n)
        self.shadowed = np.ones(n)
        self.lamplit = np.ones(n)

    def copy(self) -> "Layer":
        other = Layer.__new__(Layer)
        for name in self.FIELDS:
            setattr(other, name, getattr(self, name).copy())
        return other


class GBuffer:
    def __init__(self, camera: Camera):
        self.camera = camera
        self.opaque = Layer(camera.n)
        self.glass = Layer(camera.n)

    def copy(self) -> "GBuffer":
        other = GBuffer.__new__(GBuffer)
        other.camera = self.camera
        other.opaque, other.glass = self.opaque.copy(), self.glass.copy()
        return other

    def cast(self, shape: Shape, obj_id: int, shape_id: int, part: int) -> None:
        """Ray-cast one shape into the buffer, only over the pixels its bounding box can cover.

        part is the shape's index within its object: static_shapes() first, then moving_shapes().
        """
        cam = self.camera
        rect = cam.screen_rect(shape.bounds())
        if rect is None:
            return
        idx = cam.rect_pixels(rect)
        dirs = cam.dirs[idx]
        hit = shape.intersect(cam.eye, dirs)
        mat = shape.material
        layer = self.glass if mat.kind == "glass" else self.opaque
        closer = hit.t < layer.depth[idx]
        if not closer.any():
            return
        sel = idx[closer]
        t = hit.t[closer]
        layer.depth[sel] = t
        layer.normal[sel] = hit.normal[closer]
        layer.uv[sel] = hit.uv[closer]
        layer.albedo[sel] = mat.color_at(cam.eye + dirs[closer] * t[:, None], hit.uv[closer])
        layer.kind[sel] = KIND_CODE[mat.kind]
        layer.obj[sel] = obj_id
        layer.shape[sel] = shape_id
        layer.part[sel] = part
        layer.emission[sel] = mat.emission
        layer.alpha[sel] = mat.alpha
        layer.translucency[sel] = mat.translucency
        layer.shadowed[sel] = mat.shadowed
        layer.lamplit[sel] = mat.lamplit

    def positions(self, layer: Layer, idx: np.ndarray) -> np.ndarray:
        """World positions of the given pixels of a layer."""
        return self.camera.eye + self.camera.dirs[idx] * layer.depth[idx][:, None]
