"""The script of the loop: which car is where on the street, second by second. Picture and sound both read it.

The street runs along z, outside the left wall. side = +1: the car drives away from the camera and its beam crosses
the far wall; side = -1: it comes toward the camera, so its beam shines through the glass at us.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from room.noise import smoothstep

FPS, SECONDS = 30, 30.0
FRAMES = int(FPS * SECONDS)
STREET_X = -5.2                 # metres; the lamps of an ordinary car are lower than the window sill
FAR = 32.0                      # beyond this no light of a car arrives


@dataclass(frozen=True)
class Seen:
    """One car at one moment. z is where its headlamps are."""
    z: float
    side: int = 1
    height: float = 0.80
    strength: float = 1.0
    raised: float = 0.0         # the shadow's arm, 0 hanging .. 1 up
    swing: float = 0.0          # the shadow's paw, -1 .. 1


class Car:
    def __init__(self, mark: float, z: float, side: int, speed: float, height: float = 0.80, slow: float | None = None,
                 slow_for: float = 1.2, wave: tuple[float, float] | None = None):
        """The headlamps are at z at second `mark`. A car with `slow` brakes to that speed around the mark."""
        self.side, self.height, self.wave = side, height, wave
        self.times = np.linspace(mark - 12, mark + 12, 2401)
        off = np.abs(self.times - mark)
        pace = np.full(len(off), speed) if slow is None else slow + (speed - slow) * smoothstep(slow_for / 2, slow_for / 2 + 2.2, off)
        way = np.concatenate([[0.0], np.cumsum((pace[1:] + pace[:-1]) / 2 * np.diff(self.times))])
        self.places = z + side * (way - np.interp(mark, self.times, way))
        self.paces = pace

    def place(self, second):
        return np.interp(second, self.times, self.places)

    def pace(self, second):
        return np.interp(second, self.times, self.paces)

    def seen(self, second: float) -> Seen | None:
        z = float(self.place(second))
        strength = float(smoothstep(FAR, FAR * 0.6, abs(z)))
        if strength <= 0:
            return None
        raised = swing = 0.0
        if self.wave:
            start, end = self.wave
            raised = float(smoothstep(start, start + 0.2, second) * smoothstep(end, end - 0.2, second))
            swing = float(np.sin(2 * np.pi * (second - start) / 0.42))
        return Seen(z, self.side, self.height, strength, raised, swing)


# Three cars, unevenly spaced. The third is a small van with higher lamps: an ordinary car's beam, rising from below
# the sill, passes over the rabbit's head.
CARS = [Car(5.2, -3.5, 1, 6.5),
        Car(12.4, 7.0, -1, 6.0),
        Car(23.0, -1.55, 1, 6.0, height=1.50, slow=0.70, slow_for=1.3, wave=(22.6, 23.5))]


def at(second: float) -> list[Seen]:
    """The cars at a second of the loop; one that is still leaving at the end goes on at the beginning."""
    return [s for s in (car.seen(second + lap) for car in CARS for lap in (-SECONDS, 0.0, SECONDS)) if s]
