"""Types shared by the core and the objects: Material, PointLight, State, Frame, SceneObject.

Shapes and Hit live in beach.shapes. Everything an object file needs can be imported from here
and from beach.shapes.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Protocol, Union

import numpy as np

Color = tuple[float, float, float]
# albedo(P, uv) -> (n, 3) linear RGB. P is (n, 3) world positions, uv is (n, 2) shape coordinates.
AlbedoFn = Callable[[np.ndarray, np.ndarray], np.ndarray]

KINDS = ("diffuse", "glass", "water", "emissive")
KIND_CODE = {k: i + 1 for i, k in enumerate(KINDS)}  # 0 = nothing hit (sky)


def rgb(value: Union[str, tuple]) -> Color:
    """sRGB as '#rrggbb' or 0..255 numbers -> linear RGB. Use it to take colours from the reference."""
    if isinstance(value, str):
        value = tuple(int(value.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
    c = np.asarray(value, dtype=float) / 255.0
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return tuple(float(x) for x in lin)


@dataclass(frozen=True)
class Material:
    """Material(albedo, kind="diffuse"). All colours are linear RGB.

    albedo        a colour, or a function albedo(P, uv) for grain, stripes and the like
    kind          "diffuse" | "glass" | "water" | "emissive"
    emission      emissive only: the pixel colour is albedo * emission, light does not change it
    alpha         glass only: opacity seen face-on (it rises toward 1 at grazing angles)
    translucency  diffuse only: share of the light arriving on the back of a thin surface that
                  comes through (leaves, thatch, sails); 0 = opaque
    casts_shadow  None = by kind: diffuse casts, the others do not
    shadowed      how much of a shadow cast by the sun or the moon shows on this surface: 1 = fully
                  dark (the default), 0 = none. Water shows little; so does anything hazy.
    lamplit       share of the point lights' light this surface takes (1 = all). In night.png the sand
                  just beyond the railing stays cold and dark beside the lantern-lit deck.
    """

    albedo: Union[Color, AlbedoFn]
    kind: str = "diffuse"
    emission: float = 1.0
    alpha: float = 0.25
    translucency: float = 0.0
    casts_shadow: Union[bool, None] = None
    shadowed: float = 1.0
    lamplit: float = 1.0

    def __post_init__(self):
        if self.kind not in KINDS:
            raise ValueError(f"unknown material kind {self.kind!r}")

    @property
    def shadows(self) -> bool:
        return self.kind == "diffuse" if self.casts_shadow is None else self.casts_shadow

    def color_at(self, P: np.ndarray, uv: np.ndarray) -> np.ndarray:
        if callable(self.albedo):
            return np.asarray(self.albedo(P, uv), dtype=float).reshape(len(P), 3)
        return np.broadcast_to(np.asarray(self.albedo, dtype=float), (len(P), 3))


@dataclass(frozen=True)
class PointLight:
    """Irradiance at distance d is color * max(N.L, 0) / (1 + (d / radius)^2)."""

    pos: tuple
    color: Color
    radius: float = 1.0
    shadows: bool = True


@dataclass
class State:
    """Everything that depends on the time, computed once per frame by beach.clock.state_at(t)."""

    t: float                 # position in the loop, 0..1
    hour: float              # scene clock, 0..24, e.g. 15.25 = 3:15 pm
    sun_dir: np.ndarray      # unit vector toward the sun
    sun_color: np.ndarray    # linear RGB, zero when the sun is down
    sun_elevation: float     # degrees
    moon_dir: np.ndarray
    moon_color: np.ndarray   # zero by day and when the moon is down
    moon_elevation: float    # degrees
    sky_zenith: np.ndarray
    sky_horizon: np.ndarray      # horizon colour on the sun's side
    sky_horizon_far: np.ndarray  # horizon colour opposite the sun
    ambient_sky: np.ndarray      # light from above on an upward-facing surface
    ambient_ground: np.ndarray   # sand-coloured bounce on a downward-facing surface
    stars: float                 # 0 by day .. 1 at night
    events: dict = field(default_factory=dict)
    _wind: Any = None

    def wind(self, x, y, z, t=None):
        """-> (strength, direction). strength: array like x, about 0.15..1.05 at y = 0; direction: unit (3,).

        One breeze for everything that moves. t defaults to this frame's loop position.
        """
        return self._wind(x, y, z, self.t if t is None else t)

    def phase(self, cycles: int, offset: float = 0.0) -> float:
        """Angle of a motion that repeats `cycles` whole times per loop (so the loop closes)."""
        return 2.0 * np.pi * (cycles * self.t + offset)


@dataclass
class Frame:
    """What paint() gets. All arrays are flat, row-major, length width * height.

    color is linear RGB and is what paint() changes, in place. The rest is read-only and describes
    the nearest opaque surface of each pixel this frame (moving shapes included).
    """

    width: int
    height: int
    color: np.ndarray     # (n, 3)
    sky: np.ndarray       # (n,) bool: no opaque surface
    depth: np.ndarray     # (n,) distance along the ray, inf for sky
    P: np.ndarray         # (n, 3) world position (meaningless where sky)
    N: np.ndarray         # (n, 3) normal, facing the camera
    uv: np.ndarray        # (n, 2) the shape's own coordinates
    dirs: np.ndarray      # (n, 3) unit ray direction of each pixel
    obj: np.ndarray       # (n,) index into names, -1 for sky
    shape: np.ndarray     # (n,) index in the renderer's list of all shapes this frame (core use), -1 for sky
    part: np.ndarray      # (n,) index of the shape within its own object: static_shapes() in order,
                          #      then moving_shapes() in order; -1 for sky. See mask(name, part).
    kind: np.ndarray      # (n,) KIND_CODE of the material, 0 for sky
    names: list
    camera: Any = None

    def mask(self, name: str, part: Union[int, None] = None) -> np.ndarray:
        """Pixels whose nearest opaque surface belongs to the object called `name`.

        With part = i: only the pixels of that object's i-th shape, counting static_shapes() first
        and then moving_shapes(), each in the order the object returned them.
        """
        if name not in self.names:
            return np.zeros(len(self.obj), bool)
        own = self.obj == self.names.index(name)
        return own if part is None else own & (self.part == part)


class SceneObject(Protocol):
    """The object contract. Implement only what is needed; BaseObject supplies the rest."""

    name: str

    def static_shapes(self) -> list: ...
    def moving_shapes(self, s: State) -> list: ...
    def lights(self, s: State) -> list: ...
    def paint(self, s: State, frame: Frame) -> None: ...


class BaseObject:
    """Subclass this and override what the object needs."""

    name = "object"

    def static_shapes(self) -> list:
        """Geometry that never moves. Ray-cast once at start-up into the G-buffer."""
        return []

    def moving_shapes(self, s: State) -> list:
        """Geometry that moves. Re-cast every frame, only inside its screen bounds."""
        return []

    def lights(self, s: State) -> list:
        """Light this object gives off."""
        return []

    def paint(self, s: State, frame: Frame) -> None:
        """Small animations that change the object's own pixels."""
