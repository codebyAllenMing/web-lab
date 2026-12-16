"""Everything in the room, as groups of shapes."""

from __future__ import annotations

from room.objects import bed, desk, floor, shell, shelf
from room.shapes import Scene


def build() -> Scene:
    return Scene([*shell.groups(), *desk.groups(), *shelf.groups(), *bed.groups(), *floor.groups()])
