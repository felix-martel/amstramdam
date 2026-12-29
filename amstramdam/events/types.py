from __future__ import annotations

from typing import TypedDict

from amstramdam.game.types import GameFinalResults, Leaderboard, PlayerFinalResult


class ChatMessage(TypedDict):
    author: str
    message: str


class NameChangePayload(TypedDict):
    name: str


class ConnectionPayload(TypedDict, total=False):
    pseudo: str


class NewNameNotification(TypedDict):
    player: str
    pseudo: str


class GameChangeNotification(TypedDict):
    name: str
    url: str
    map_name: str
    player: str


class GameEndPayload(TypedDict):
    leaderboard: Leaderboard
    full: GameFinalResults


class GameEndNotification(TypedDict):
    status: str
    payload: GameEndPayload


class PlayerLeftNotification(TypedDict):
    player: str


class NewPlayerNotification(TypedDict):
    player: str
    pseudo: str | None
    score: PlayerFinalResult


class InitNotification(TypedDict):
    player: str
    launched: bool
    pseudo: str | None
    game: str
    current: int
    runs: int
    diff: int
    game_name: str
    leaderboard: Leaderboard
    pseudos: dict[str, str]


class RedirectNotification(TypedDict):
    url: str
