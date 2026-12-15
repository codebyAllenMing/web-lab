"""Constants shared by the whole renderer. Colours here are linear RGB (see beach.types.rgb)."""

from pathlib import Path

# --- Paths ---------------------------------------------------------------------------------------
ROOT = Path(__file__).resolve().parent.parent  # the experiment folder
REPO_ROOT = ROOT.parent.parent
OUT_DIR = ROOT / "out"
FRAMES_DIR = OUT_DIR / "frames"
SHOTS_DIR = OUT_DIR / "shots"
AUDIO_DIR = OUT_DIR / "audio"   # the synthesised ambience (tools/audio.py); generated, not committed
MUSIC_DIR = ROOT / "audio"      # music files the user puts there; the viewer plays them over the ambience
REFERENCE_DIR = ROOT / "reference"
VIEWER_DIR = ROOT / "viewer"
CERT_FILE = REPO_ROOT / "infra" / "certs" / "localhost.pem"
KEY_FILE = REPO_ROOT / "infra" / "certs" / "localhost-key.pem"
VIEWER_PORT = 30002

# --- Image and loop ------------------------------------------------------------------------------
WIDTH, HEIGHT = 320, 180
FPS = 30
LOOP_SECONDS = 60
LOOP_FRAMES = FPS * LOOP_SECONDS  # 1800 frames = one scene day

# --- World axes ----------------------------------------------------------------------------------
# +x = north = screen right, +y = up, +z = west = away from the camera, out to sea. Units: metres.
# (Left-handed: x right, y up, z forward.) The veranda floor is y = 0; the camera stands on x = z = 0.

# --- Camera calibration --------------------------------------------------------------------------
# Measured on reference/afternoon.png (1672x941) by `uv run python -m tools.calibrate`:
#   horizon          strongest vertical gradient over columns 25-40 %: 43.6 % from the top; the
#                    agreed target is 44 %, which is what the solver uses
#   left post        brown run on rows 30-60 %: x = 2.48 % .. 6.88 % of the width
#   right post       x = 93.15 % .. 97.50 %  (the two are symmetric about 50.0 %, so yaw = 0)
#   post bases       darkest row where post meets floor: 84.3 % (left), 84.9 % (right) -> 84.6 %
# Free choices (a single image cannot fix scale): horizontal field of view 60 degrees and a post
# 0.14 m square. The camera is level (pitch 0) and the horizon is put at 44 % by a lens shift, not
# by tilting: tilted 2.2 degrees down, a vertical post leans 4 pixels over the frame height, and in
# the reference the posts are parallel. The solver gives the post position (from its silhouette:
# outer front edge to inner back edge, since the inner side face shows) and the eye height (from the
# post base). A 0.14 m post gives a seated eye height of 1.10 m; a 0.20 m post would put the eye at
# 1.57 m, standing. Everything scales together, so the picture is the same.
HFOV_DEG = 60.0
CAM_YAW_DEG = 0.0        # positive turns the view to the right (north)
CAM_PITCH_DEG = 0.0      # level; negative would look down
HORIZON_FRAC = 0.44      # horizon row / image height, from the top
CAM_SHIFT_Y = 1.0 - 2.0 * HORIZON_FRAC  # lens shift: the view axis sits this many half-heights above centre
EYE_HEIGHT = 1.101

POST_WIDTH = 0.14
POST_X = 2.220           # centre of the right post; the left post is at -POST_X
POST_Z = 4.246           # centre of both posts

# --- Clock ---------------------------------------------------------------------------------------
# (loop position t, scene hour). Hours keep counting past 24 so the list is increasing; the last
# entry is the first plus 24 h. hour(t) is a periodic monotone cubic through these points.
HOUR_KEYS = [
    (0.000, 7.0),    # the loop starts on a calm morning
    (0.220, 10.5),
    (0.340, 12.5),
    (0.560, 16.5),   # afternoon
    (0.780, 18.6),   # the slowest stretch: golden hour and sunset
    (0.850, 19.6),   # dusk
    (0.930, 23.0),   # night with the moon
    (0.975, 30.0),   # the rest of the night, compressed: 23:00-06:00 in 2.7 s
    (1.000, 31.0),   # dawn, 06:00-07:00 in 1.5 s (0.7 s was a light switched on), back to the start
]

LATITUDE_DEG = 12.0
SUN_DECLINATION_DEG = 5.0   # sun sets about 5 degrees right (north) of due west
SOLAR_NOON = 12.0 + 40 / 60  # sunrise about 06:36, sunset about 18:44
# The moon does not follow the real sky: at 15 degrees an hour it would cross the view in a second of
# the compressed night. It is placed by hand instead: (scene hour, azimuth, elevation) in degrees,
# azimuth 0 = straight ahead (west), positive to the right; linear in between, around the clock.
# It fades in near the top of the view at dusk, is where night.png has it at 22:00, sinks slowly all
# night and sets before dawn. By day it is not drawn, so its way back up is never seen.
MOON_KEYS = [
    (12.0, -8.0, 20.0),
    (18.0, -6.0, 16.0),
    (22.0, 2.8, 8.8),    # a little right of centre, as in night.png: its path on the sea clears the drink
    (29.5, 7.0, -1.5),   # 05:30, just set
    (31.0, 8.0, -3.0),   # 07:00
    (36.0, -8.0, 20.0),  # = the first entry, 24 h later
]

# One sea breeze: blows along the shore to the right and a little onshore (toward the camera).
WIND_DIR = (0.8, 0.0, -0.6)

# Event windows in scene hours: (start, end). Progress runs 0..1 inside the window.
SAILBOAT_HOURS = (12.5, 16.5)
FERRY_HOURS = (17.75, 33.5)  # in at dusk, at anchor all night, away by 09:30 (hours past 24 = next morning)
LANTERN_ON = (17.5, 18.3)    # ramps up over this window
LANTERN_OFF = (5.5, 6.3)     # ramps down over this window

# --- Light ---------------------------------------------------------------------------------------
SAND_COLOR = (0.74, 0.60, 0.40)  # linear; tints the bounce light from below
EXPOSURE = 1.0
# Night grade (lighting.shade): by starlight and moonlight a surface keeps (1 - NIGHT_SHARE) of its own
# colour; the rest is its brightness times NIGHT_TINT. The tint is the ratio of the palm leaves in
# night.png, (24, 33, 39) sRGB, scaled to keep brightness.
NIGHT_TINT = (0.55, 1.0, 1.5)
NIGHT_SHARE = 0.8
# Under a lamp at night: where the lamps' light reaches LAMP_ADAPT (luminance), LAMP_DROWNS of the
# sky's and the moon's light on that surface is taken away (lighting.shade).
LAMP_ADAPT = 0.12
LAMP_DROWNS = 0.85
# Sun and moon light on a surface goes as (N.L) ** GRAZING_POWER instead of N.L. At 1 a floor under
# a setting sun gets almost no direct light, so shadows on it vanish; below 1 the low light still
# reads, and the long shadows of sunset and moonlight show.
GRAZING_POWER = 0.6

# Dapple (lighting.dapple): the broken palm shade that afternoon.png shows all over the deck and the
# table. No palm in the scene can cast it, so sunlight and moonlight pass through a pattern on a
# virtual plane DAPPLE_HEIGHT above the deck before reaching anything near the veranda. The plane is
# low on purpose: the shade then creeps with the sun (about 0.6 m in a scene hour) instead of racing.
DAPPLE_HEIGHT = 0.9          # metres above the deck
DAPPLE_SIZE = 0.16           # metres: width of a gap between leaves
DAPPLE_SHADE = 0.80          # share of the plane that is leaf (88 % of afternoon.png's deck is in shade)
DAPPLE_DEPTH = 0.90          # share of the direct light a leaf takes away
DAPPLE_REACH = (4.3, 5.0)    # z: full strength up to the first, none beyond the second (the open sand)
DAPPLE_SUN = (14.0, 30.0)    # degrees: no dapple with the light below the first, full above the second
