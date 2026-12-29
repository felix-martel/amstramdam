from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import TYPE_CHECKING, Any, Literal, NewType, TypedDict

if TYPE_CHECKING:
    from amstramdam.game.geo import Point

Hint = tuple[str, str]
GameName = NewType("GameName", str)
Player = NewType("Player", str)
Pseudo = NewType("Pseudo", str)
CoordinatesTuple = tuple[float, float]
PlaceToGuess = tuple[Hint, "Point"]
Callback = Callable[..., Any]
MetricSummary = float | Literal["-"]


class Coordinates(TypedDict):
    lon: float
    lat: float


class Answer(Coordinates):
    name: str


class Record(TypedDict):
    dist: float
    delta: float
    score: int
    msg: str
    guess: Coordinates
    answer: Answer
    player: Player
    st: float
    sd: float


class PlaceDict(Coordinates):
    location: str
    hint: str


class RunResults(TypedDict):
    scores: Mapping[Player, float]
    messages: Mapping[Player, str]
    distances: Mapping[Player, float]
    durations: Mapping[Player, float]


class PlayerFinalResult(TypedDict):
    player: Player
    dist: MetricSummary
    delta: MetricSummary
    score: float


class GameFinalResults(TypedDict):
    records: list[list[dict[str, Any]]]
    places: list[PlaceDict]


class AvailableGame(TypedDict):
    name: GameName
    map: str
    players: int
    difficulty: int


Leaderboard = list[PlayerFinalResult]
