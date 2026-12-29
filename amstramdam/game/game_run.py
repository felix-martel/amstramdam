from __future__ import annotations

import logging
import time
from collections import defaultdict

from amstramdam.game.geo import Point, distance, normalize_coordinates
from amstramdam.game.types import (
    Answer,
    Coordinates,
    CoordinatesTuple,
    PlaceToGuess,
    Player,
    Record,
    RunResults,
)

logger = logging.getLogger(__name__)

MSG_TEMPLATE = """Distance: {dist:.1f}km (+{sd:.0f} pts)
Time: {delta:.2f}s (+{st:.0f} pts)

Score: +{score} pts
"""


class GameRun:
    """State and scoring logic for a single round of a game."""

    def __init__(
        self,
        players: set[Player],
        place: PlaceToGuess,
        *,
        score_multiplier: int = 1_000,
        dist_param: float = 500.0,
        time_param: float = 5.0,
        duration: int = 10,
        precision_mode: bool = False,
        non_linear: bool = True,
    ) -> None:
        self.players: set[Player] = players
        self.place: PlaceToGuess = place
        self.score_multiplier = score_multiplier
        self.dist_param = max(float(dist_param), 1e-6)
        self.time_param = max(float(time_param), 1e-6)
        self.duration = duration
        self.precision_mode = precision_mode
        self.non_linear = non_linear

        self.scores: defaultdict[Player, float] = defaultdict(float)
        self.messages: defaultdict[Player, str] = defaultdict(str)
        self.distances: defaultdict[Player, float] = defaultdict(float)
        self.durations: defaultdict[Player, float] = defaultdict(float)
        self.records: list[Record] = []
        self.answered: set[Player] = set()
        self.start: float | None = None

    def display(self) -> str:
        (city, hint), _ = self.place
        if hint:
            return f"{city} ({hint})"
        return city

    def launch(self) -> str:
        self.start = time.monotonic()
        logger.debug("Run started for %s", self.display())
        return self.display()

    def time_score(self, delta: float) -> float:
        if self.precision_mode:
            return 0.0
        return max(0.0, 1.0 - (delta / self.time_param))

    def non_linear_bonus(self, dist: float) -> float:
        max_bonus = 0.2 * self.score_multiplier
        bonus_radius = 0.2 * self.dist_param
        return (max_bonus / bonus_radius**2) * max(0.0, bonus_radius - dist) ** 2

    def dist_score(self, dist: float, *, non_linear: bool | None = None) -> float:
        base = self.score_multiplier * max(0.0, 1.0 - (dist / self.dist_param))
        use_non_linear = self.non_linear if non_linear is None else non_linear
        if use_non_linear:
            return base + self.non_linear_bonus(dist)
        return base

    @property
    def results(self) -> RunResults:
        return {
            "scores": self.scores,
            "messages": self.messages,
            "distances": self.distances,
            "durations": self.durations,
        }

    def has_answered(self, player: Player) -> bool:
        return player in self.answered

    def all_answered(self) -> bool:
        return bool(self.players) and all(p in self.answered for p in self.players)

    def process_answer(self, guess: CoordinatesTuple, player: Player) -> tuple[Record, bool]:
        if player not in self.players:
            raise KeyError(f"Unknown player: {player!r}")
        if self.start is None:
            raise ValueError(f"Cannot process answer for {player!r} before run starts")
        if player in self.answered:
            raise ValueError(f"Player {player!r} already answered this run")

        normalized_guess = normalize_coordinates(guess[0], guess[1])
        (main_name, _hint), ref = self.place
        delta = max(0.0, time.monotonic() - self.start)
        dist = distance(ref, normalized_guess)

        sd = self.dist_score(dist)
        st = sd * self.time_score(delta)
        score = round(st + sd)
        msg = MSG_TEMPLATE.format(dist=dist, delta=delta, st=st, sd=sd, score=score)

        self.distances[player] = dist
        self.durations[player] = delta
        self.scores[player] = score
        self.messages[player] = msg

        record = Record(
            dist=dist,
            delta=delta,
            score=score,
            msg=msg,
            guess=Coordinates(lon=normalized_guess[0], lat=normalized_guess[1]),
            answer=Answer(lon=ref.lon, lat=ref.lat, name=main_name),
            player=player,
            st=st,
            sd=sd,
        )
        self.records.append(record)
        self.answered.add(player)

        run_done = self.all_answered()
        if run_done:
            logger.debug("Run finished; right answer was %s", Point(ref.lon, ref.lat))
        return record, run_done
