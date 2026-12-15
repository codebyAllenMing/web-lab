"""The list of objects in the scene, in paint order (the sky first).

Edited only by the coordinator, who registers an object once it is accepted.
objects/testbed.py (the phase 1 test scene) is no longer registered; it stays as a small example of
every part of the object contract.
"""

from beach.objects.boats import Boats
from beach.objects.lantern import Lantern
from beach.objects.palm import Palm
from beach.objects.shore import Shore
from beach.objects.shrubs import Shrubs
from beach.objects.sky import Sky
from beach.objects.table import Table
from beach.objects.veranda import Veranda

OBJECTS = [
    Sky(),
    Shore(),
    Boats(),
    Veranda(),
    Palm(),
    Shrubs(),
    Table(),
    Lantern(),
]
