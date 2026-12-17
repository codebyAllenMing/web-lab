"""The cat: joints, the poses it goes through, and its day. Own frame of the cat: x forward, y up, z to its right
side when it looks to the right of the picture (toward us). Metres.

A pose is a vector of joints; in between two of them the cat is their blend, so it can be drawn at any moment.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass

import numpy as np

from room.noise import smoothstep
from room.shapes import Sdf, capsule, ellipsoid, union

NAMES = ("pelvis", "chest", "head", "look", "fore near", "fore far", "hind near", "hind far", "tail 0", "tail 1", "tail 2", "tail 3", "tail 4", "build")
AT = {name: i for i, name in enumerate(NAMES)}


def _pose(pelvis, chest, head, look, fore, hind, tail, build=1.0, fore_z=0.032, hind_z=0.040) -> np.ndarray:
    both = [(*fore, fore_z), (*fore, -fore_z), (*hind, hind_z), (*hind, -hind_z)]
    return np.array([(*pelvis, 0), (*chest, 0), head, look, *both, *tail, (build, 0, 0)], float)


_TAIL_UP = ((-0.185, 0.215, 0), (-0.235, 0.232, 0), (-0.275, 0.262, 0), (-0.297, 0.305, 0), (-0.300, 0.350, 0))
_TAIL_ROUND = ((-0.165, 0.035, 0.0), (-0.190, 0.022, 0.045), (-0.160, 0.020, 0.090), (-0.095, 0.020, 0.112), (-0.030, 0.020, 0.112))
_TAIL_LOW = ((-0.170, 0.110, 0), (-0.220, 0.085, 0), (-0.270, 0.075, 0), (-0.320, 0.085, 0), (-0.360, 0.110, 0))
POSES = {
    "lie": _pose((-0.090, 0.078), (0.065, 0.082), (0.150, 0.162, 0.040), (0.42, -0.04, 0.90), (0.200, 0.016), (-0.030, 0.016), _TAIL_ROUND, 1.0, 0.036, 0.070),
    "sleep": _pose((-0.090, 0.078), (0.065, 0.080), (0.176, 0.076, 0.050), (0.52, -0.16, 0.84), (0.200, 0.016), (-0.030, 0.016), _TAIL_ROUND, 1.0, 0.036, 0.070),
    "stand": _pose((-0.112, 0.208), (0.085, 0.202), (0.172, 0.282, 0.0), (0.98, -0.10, 0.14), (0.095, 0.014), (-0.128, 0.014), _TAIL_UP, 0.80),
    "stretch": _pose((-0.112, 0.212), (0.070, 0.108), (0.165, 0.135, 0.0), (0.95, 0.20, 0.25), (0.225, 0.014), (-0.135, 0.014), _TAIL_UP, 0.80),
    "crouch": _pose((-0.092, 0.112), (0.070, 0.128), (0.150, 0.215, 0.0), (0.90, 0.42, 0.05), (0.095, 0.014), (-0.050, 0.014), _TAIL_LOW, 0.88),
    "leap": _pose((-0.125, 0.130), (0.080, 0.205), (0.165, 0.275, 0.0), (0.97, 0.15, 0.0), (0.205, 0.165), (-0.275, 0.030), ((-0.19, 0.10, 0), (-0.24, 0.08, 0), (-0.29, 0.07, 0), (-0.34, 0.07, 0), (-0.39, 0.09, 0)), 0.80),
    "drop": _pose((-0.115, 0.215), (0.080, 0.145), (0.160, 0.205, 0.0), (0.92, -0.38, 0.0), (0.175, 0.020), (-0.140, 0.085), _TAIL_UP, 0.80),
    "sit": _pose((-0.060, 0.086), (0.038, 0.215), (0.078, 0.318, 0.0), (1.0, 0.02, 0.0), (0.088, 0.014), (0.010, 0.016), ((-0.140, 0.034, 0), (-0.198, 0.024, 0), (-0.232, -0.030, 0), (-0.236, -0.095, 0), (-0.215, -0.150, 0)), 1.12, 0.026, 0.062),
}


class Face:
    """Where the head is and where it looks."""

    def __init__(self, center, look):
        self.center, self.look = np.asarray(center, float), np.asarray(look, float) / np.linalg.norm(look)
        self.side = np.cross([0.0, 1.0, 0.0], self.look)
        self.side /= np.linalg.norm(self.side)
        self.top = np.cross(self.look, self.side)

    def at(self, forward=0.0, side=0.0, up=0.0) -> np.ndarray:
        return self.center + self.look * forward + self.side * side + self.top * up


@dataclass
class State:
    joints: np.ndarray
    place: np.ndarray           # where the cat's own origin is in the room (on the ground under it)
    heading: float              # degrees: 0 to the right along the window wall, 90 toward the window
    ear: float = 0.0            # 1: the near ear turned aside
    eyes: int = 0               # 0 open, 1 half, 2 shut
    size: float = 1.0

    @property
    def axes(self) -> np.ndarray:
        a = np.radians(self.heading)
        return np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [np.sin(a), 0, -np.cos(a)]])

    @property
    def box(self) -> tuple[np.ndarray, np.ndarray]:
        """Middle and half sizes in the cat's frame."""
        points = np.delete(self.joints, [AT["look"], AT["build"]], axis=0)
        lo, hi = points.min(axis=0) - 0.035, points.max(axis=0) + 0.035
        for name, r in (("pelvis", 0.10), ("chest", 0.085), ("head", 0.125)):
            lo, hi = np.minimum(lo, self.joints[AT[name]] - r), np.maximum(hi, self.joints[AT[name]] + r)
        return (lo + hi) / 2 * self.size, (hi - lo) / 2 * self.size

    @property
    def key(self) -> str:
        data = np.concatenate([np.round(self.joints, 3).ravel(), np.round(self.place, 3), [round(self.heading, 1), self.ear, self.eyes]]) + 0.0
        grown = f"{self.size:.2f}".encode() if self.size > 1 else b""
        return hashlib.sha1(data.tobytes() + grown).hexdigest()[:16]


def shape(state: State) -> Sdf:
    j = {name: state.joints[i] for name, i in AT.items()}
    face, b = Face(j["head"], j["look"]), j["build"][0]
    pelvis, chest = j["pelvis"], j["chest"]
    middle, half = state.box
    ear, size = state.ear, np.float32(state.size)

    def leg(p, root, paw, back, r0, r1):
        """Two bones; the joint between them gives way backward (fore legs) or forward (hind legs)."""
        mid, along = (root + paw) / 2, paw - root
        far = np.linalg.norm(along)
        give = min(np.sqrt(max(0.105 ** 2 - (far / 2) ** 2, 0.0)), 0.035)
        out = np.cross(along / far, [0.0, 0.0, 1.0]) * (1 if back else -1)
        knee = mid + out * give
        return union(capsule(p, root, knee, r0, (r0 + r1) / 2), capsule(p, knee, paw + [0, 0.006, 0], (r0 + r1) / 2, r1), k=0.008)

    def f(q):
        p = (q + middle.astype(np.float32)) / size
        body = union(ellipsoid(p, pelvis + [-0.004, 0, 0], np.array([0.092, 0.080, 0.080]) * b), capsule(p, pelvis, chest, 0.076 * b, 0.061 * b),
                     ellipsoid(p, chest + [0.018, 0.002, 0.004], np.array([0.050, 0.066, 0.055]) * b), k=0.04)
        parts = []
        for side, name in ((1, "near"), (-1, "far")):
            fore, hind = j[f"fore {name}"], j[f"hind {name}"]
            parts += [leg(p, chest + [0.012, -0.022, 0.032 * side * b], fore, True, 0.028, 0.018), ellipsoid(p, fore + [0.012, 0.001, 0], (0.026, 0.015, 0.019)),
                      leg(p, pelvis + [0.0, -0.020, 0.042 * side * b], hind, False, 0.034, 0.017), ellipsoid(p, hind + [0.012, 0.001, 0], (0.028, 0.015, 0.019)),
                      ellipsoid(p, pelvis + [0.008, -0.020, 0.048 * side * b], np.array([0.066, 0.056, 0.036]) * b)]
        neck = capsule(p, chest + [0.018, 0.018, 0.004], face.center - face.look * 0.012 - [0.006, 0.012, 0], 0.054 * b, 0.045)
        head = union(ellipsoid(p, face.center, (0.058, 0.053, 0.058)), ellipsoid(p, face.at(0.042, 0, -0.020), (0.024, 0.018, 0.024)), k=0.018)
        ears = [capsule(p, face.at(-0.004, 0.035 * k, 0.036), face.at(-0.004 - 0.020 * ear * (k < 0), (0.050 + 0.026 * ear * (k < 0)) * k, 0.086 - 0.022 * ear * (k < 0)), 0.023, 0.003) for k in (-1, 1)]
        out = union(body, *parts, k=0.014)
        out = union(out, neck, head, k=0.022)
        out = union(out, *ears, k=0.006)
        bones = [pelvis + [-0.055 * b, 0.0, 0], *(j[f"tail {i}"] for i in range(5))]
        tail = union(*[capsule(p, i, k, 0.0215, 0.0205) for i, k in zip(bones, bones[1:])], k=0.004)
        fur = 0.0011 * np.sin(p[:, 0] * 210 + 40 * p[:, 1]) * np.sin(p[:, 1] * 190 + 30 * p[:, 2])
        return (union(out, tail, k=0.008) - fur) * size

    out = Sdf("cat", f, state.place + middle @ state.axes, half + 0.002, state.axes, slow=0.75)
    out.face, out.eyes, out.middle, out.size = face, state.eyes, middle, state.size
    return out


# --- Its day ------------------------------------------------------------------------------------------------------
# Places in the room (x, y, z). The bed's top is at 0.49, the window sill at SILL.
SILL = 0.925
REST, BED, SEAT = (1.09, 0.0, 2.41), (1.62, 0.492, 3.93), (1.715, SILL, 4.585)
EDGE, FOOT = (1.60, 0.492, 3.80), (1.45, 0.0, 3.12)
# (second, pose, place, heading, how it gets there from the key before: "" eases, "walk" steps, a number is the height of a leap)
KEYS = [
    (0.0, "sit", SEAT, 90, ""), (10.0, "sit", SEAT, 90, ""), (10.5, "stand", SEAT, 60, ""), (11.2, "stand", SEAT, -70, ""), (11.6, "crouch", SEAT, -95, ""),
    (11.75, "drop", (1.70, SILL + 0.02, 4.45), -96, ""), (12.1, "drop", (1.62, 0.492, 3.98), -98, 0.07), (12.3, "crouch", BED, -100, ""), (12.7, "stand", EDGE, -104, ""),
    (13.0, "crouch", EDGE, -106, ""), (13.15, "drop", (1.57, 0.50, 3.66), -107, ""), (13.5, "drop", (1.46, 0.0, 3.16), -110, 0.08), (13.7, "crouch", FOOT, -112, ""),
    (14.0, "stand", FOOT, -114, ""), (15.8, "stand", (1.12, 0.0, 2.45), -112, "walk"), (16.7, "stand", REST, 6, ""), (17.5, "lie", REST, 6, ""), (18.4, "lie", REST, 6, ""),
    (19.8, "sleep", REST, 6, ""), (43.0, "sleep", REST, 6, ""), (43.9, "lie", REST, 6, ""), (44.5, "lie", REST, 6, ""), (45.1, "stand", REST, 6, ""), (45.6, "stretch", REST, 6, ""),
    (46.2, "stretch", REST, 6, ""), (46.6, "stand", REST, 12, ""), (48.5, "stand", FOOT, 68, "walk"), (48.8, "crouch", FOOT, 74, ""), (49.0, "crouch", FOOT, 75, ""),
    (49.1, "leap", (1.47, 0.08, 3.22), 75, ""), (49.5, "leap", (1.59, 0.50, 3.80), 77, 0.16), (49.65, "crouch", BED, 78, ""), (50.2, "crouch", (1.65, 0.492, 4.08), 80, ""),
    (50.3, "leap", (1.66, 0.57, 4.15), 82, ""), (50.62, "leap", (1.70, SILL, 4.50), 86, 0.10), (50.8, "crouch", SEAT, 88, ""), (51.6, "sit", SEAT, 90, ""), (60.0, "sit", SEAT, 90, ""),
]
STRIDE = 0.23                   # metres for one round of the four legs
GAIT = {"hind near": 0.0, "fore near": 0.25, "hind far": 0.5, "fore far": 0.75}


def _step(phase: float) -> tuple[float, float]:
    """A paw over one round: (forward offset, height). On the ground for 64 % of it."""
    phase %= 1.0
    if phase < 0.64:
        return 0.5 - phase / 0.64, 0.0
    k = (phase - 0.64) / 0.36
    return -0.5 + float(smoothstep(0, 1, k)), float(np.sin(np.pi * k)) ** 1.0


def state(second: float, blinks=(), ears=(), flicks=()) -> State:
    """The cat at a second of the loop; blinks, ears, flicks (second, height) are the small things of room/day.py."""
    second = second % 60.0
    n = max(i for i, key in enumerate(KEYS[:-1]) if key[0] <= second)
    (t0, name0, p0, h0, _), (t1, name1, p1, h1, way) = KEYS[n], KEYS[n + 1]
    k = (second - t0) / (t1 - t0)
    ease = float(smoothstep(0, 1, k))
    joints = POSES[name0] + (POSES[name1] - POSES[name0]) * ease
    p0, p1 = np.array(p0, float), np.array(p1, float)
    if way == "walk":
        ramp = 0.12                                              # gathers speed, slows down
        run = (k * k / (2 * ramp) if k < ramp else k - ramp / 2 if k < 1 - ramp else 1 - ramp - (1 - k) ** 2 / (2 * ramp)) / (1 - ramp)
        place, far = p0 + (p1 - p0) * run, np.linalg.norm(p1 - p0) * run
        rounds = np.linalg.norm(p1 - p0) / STRIDE
        rounds = max(round(rounds), 1) / rounds                  # whole rounds, so that it starts and ends on its feet
        phase, strength = far / STRIDE * rounds, min(1.0, k / 0.10, (1 - k) / 0.10)
        for leg, offset in GAIT.items():
            ahead, up = _step(phase + offset)
            joints[AT[leg]] += np.array([ahead * STRIDE / rounds * 0.64, 0.032 * up, 0]) * strength
        bob = np.sin(4 * np.pi * phase) * strength
        joints[AT["pelvis"]] += [0, 0.005 * bob, 0.006 * np.sin(2 * np.pi * phase) * strength]
        joints[AT["chest"]] += [0, -0.004 * bob, -0.004 * np.sin(2 * np.pi * phase) * strength]
        joints[AT["head"]] += [0.004 * bob, -0.003 * bob, 0]
        for i in range(5):
            joints[AT[f"tail {i}"]] += [0, 0, 0.011 * i * np.sin(2 * np.pi * (phase * 0.5 - 0.08 * i)) * strength]
        turn = min(k / 0.35, 1.0) if abs(h1 - h0) > 20 else k
        heading = h0 + (h1 - h0) * float(smoothstep(0, 1, turn))
    else:
        place = p0 + (p1 - p0) * (ease if way == "" else k)
        heading = h0 + (h1 - h0) * ease
        if way != "":
            place[1] = p0[1] + (p1[1] - p0[1]) * k + way * 4 * k * (1 - k)
        elif abs(h1 - h0) > 60:                                  # turning on the spot: small steps
            for leg, offset in GAIT.items():
                joints[AT[leg]] += [0, 0.022 * max(0.0, np.sin(2 * np.pi * (2 * k + offset))), 0]
    if name0 == name1 == "sit":                                  # watching: the tail sways, the head follows something now and then
        sway = round(np.sin(2 * np.pi * second / 4.0) * 6) / 6
        for i, wide in enumerate((0.0, 0.012, 0.030, 0.058, 0.085)):
            joints[AT[f"tail {i}"]] += [0, abs(sway) * wide * 0.15, wide * sway]
        gaze = sum(side * smoothstep(a, a + 0.7, second) * smoothstep(b + 0.7, b, second) for a, b, side in ((2.6, 4.8, 0.75), (6.6, 8.4, -0.6), (53.6, 56.0, -0.75), (57.2, 58.8, 0.5)))
        joints[AT["look"]] += [0, 0.04 * abs(gaze), round(float(gaze) * 8) / 8]
    if name0 == name1 == "lie":
        up = round(min(sum(high * np.exp(-((second - when) / 0.33) ** 2) for when, high in flicks), 1.0) * 10) / 10
        joints[AT["tail 3"]] += np.array([-0.006, 0.020, 0]) * up
        joints[AT["tail 4"]] += np.array([-0.028, 0.075, 0.012]) * up
    ear = round(min(sum(np.exp(-((second - when) / 0.085) ** 2) for when in ears), 1.0) * 3) / 3
    lid = max([1 - abs(second - when) / 0.16 for when in blinks] + [0.0])
    eyes = 2 if lid > 0.5 else 1 if lid > 0 else 0
    if 18.0 < second < 43.9:                                     # heavy lids, then sleep
        eyes = 1 if second < 19.4 or second > 43.3 else 2
    size = round(1 + 0.20 * float(smoothstep(0.50, SILL, place[1])), 2)      # it would be very small up there
    return State(joints, place, heading, ear, eyes, size)
