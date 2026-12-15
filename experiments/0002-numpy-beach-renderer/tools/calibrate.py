"""Solve the camera calibration from measurements on reference/afternoon.png and print it.

    uv run python -m tools.calibrate

The measurements (fractions of the image) are below; how they were taken is in beach/config.py.
Free choices: the horizontal field of view and the size of a post. Solved: the lens shift, eye height, and
the right post's position. The result is pasted into beach/config.py by hand; this tool then checks
that the configured camera reproduces the measurements.
"""

from __future__ import annotations

import numpy as np

from beach import config
from beach.camera import Camera

HORIZON = config.HORIZON_FRAC          # from the top
POST_LEFT_EDGE, POST_RIGHT_EDGE = 0.9315, 0.9750   # the right post's silhouette, from the left
POST_BASE = 0.846                      # where the posts meet the floor, from the top


def solve(hfov_deg: float = config.HFOV_DEG, post_width: float = config.POST_WIDTH) -> dict:
    f = 1.0 / np.tan(np.radians(hfov_deg) / 2)   # focal length in half-widths
    aspect = config.WIDTH / config.HEIGHT
    shift = 1 - 2 * HORIZON                      # level camera: the horizon is the view axis
    left, right = 2 * POST_LEFT_EDGE - 1, 2 * POST_RIGHT_EDGE - 1
    w = post_width
    # Depth of the post's front face, zf, and its centre x. The silhouette runs from the inner back
    # edge (x - w/2 at depth zf + w) to the outer front edge (x + w/2 at depth zf):
    #   right * zf = f * (x + w/2)   and   left * (zf + w) = f * (x - w/2)
    zf = (f * w + left * w) / (right - left)
    x = right * zf / f - w / 2
    # The bottom edge of the front face is the base seen in the image; it is eye_height below the axis.
    h = -((1 - 2 * POST_BASE) - shift) / aspect * zf / f
    return dict(shift_y=shift, eye_height=h, post_x=x, post_z=zf + w / 2)


def main() -> None:
    solved = solve()
    print("solved   ", {k: round(float(v), 3) for k, v in solved.items()})
    print("config   ", dict(shift_y=config.CAM_SHIFT_Y, eye_height=config.EYE_HEIGHT,
                            post_x=config.POST_X, post_z=config.POST_Z))
    cam = Camera()
    w = config.POST_WIDTH / 2
    px, py, _ = cam.project([
        (config.POST_X - w, 0, config.POST_Z + w), (config.POST_X + w, 0, config.POST_Z - w),
        (config.POST_X, 0, config.POST_Z - w), (0, config.EYE_HEIGHT, 1e6),
    ])
    print(f"check     post silhouette {px[0] / cam.width:.4f} .. {px[1] / cam.width:.4f}"
          f"  (measured {POST_LEFT_EDGE} .. {POST_RIGHT_EDGE})")
    print(f"          post base {py[2] / cam.height:.4f}  (measured {POST_BASE})")
    print(f"          horizon   {py[3] / cam.height:.4f}  (target {HORIZON})")


if __name__ == "__main__":
    main()
