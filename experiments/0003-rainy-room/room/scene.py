"""Everything in the room, as groups of shapes."""

from __future__ import annotations

from room.objects import bed, desk, floor, shell, shelf
from room.shapes import Scene


def build(rabbit: bool = True) -> Scene:
    groups = [*shell.groups(), *desk.groups(), *shelf.groups(), *bed.groups(), *floor.groups()]
    return Scene([g for g in groups if rabbit or g[0].material != "rabbit"])
