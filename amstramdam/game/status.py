from __future__ import annotations

from enum import StrEnum


class GameStatus(StrEnum):
    NOT_LAUNCHED = "not-launched"
    LAUNCHING = "before-start"
    RUNNING = "running"
    CORRECTION = "correction"
    FINISHED = "finished"


NOT_LAUNCHED = GameStatus.NOT_LAUNCHED
LAUNCHING = GameStatus.LAUNCHING
RUNNING = GameStatus.RUNNING
CORRECTION = GameStatus.CORRECTION
FINISHED = GameStatus.FINISHED
