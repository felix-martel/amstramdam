from __future__ import annotations

import logging
import statistics
from collections import defaultdict
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

from amstramdam.datasets.types import BoundingBoxArray

if TYPE_CHECKING:
    from amstramdam.datasets.game_map import GameMap
from amstramdam.game.game_run import GameRun
from amstramdam.game.params import GameMetadata, GameParams
from amstramdam.game.players import PlayerList
from amstramdam.game.status import GameStatus
from amstramdam.game.types import (
    GameFinalResults,
    Leaderboard,
    MetricSummary,
    PlaceDict,
    PlaceToGuess,
    Player,
    PlayerFinalResult,
    Pseudo,
    Record,
)
from amstramdam.settings import GameSettings

logger = logging.getLogger(__name__)


def _create_game_runs(
    places: list[PlaceToGuess],
    players: set[Player],
    game_params: GameParams,
    game_settings: GameSettings,
    dist_param: float,
) -> list[GameRun]:
    return [
        GameRun(
            place=place,
            players=players,
            score_multiplier=game_settings.score_multiplier,
            dist_param=dist_param,
            time_param=game_settings.max_duration_for_time_bonus,
            precision_mode=game_params.precision_mode,
            duration=game_params.run_duration,
            non_linear=game_settings.add_non_linear_bonus,
        )
        for place in places
    ]


class Game:
    """State machine and scoring aggregator for a multi-round game."""

    def __init__(
        self,
        params: GameParams,
        metadata: GameMetadata,
        game_map: GameMap,
        game_settings: GameSettings | None = None,
        *,
        players: PlayerList | None = None,
    ) -> None:
        self.params = params
        self.metadata = metadata
        self._game_map = game_map
        self._settings = game_settings or GameSettings()

        self.dist_param: float = max(game_map.distance, 1.0)
        self.small_scale: bool = game_map.char_dist < 15.0
        self.tiles: str = game_map.tiles
        self.players: PlayerList = (
            players if players is not None else PlayerList(game_name=self.metadata.name)
        )
        self.places: list[PlaceToGuess] = game_map.sample(self.params.n_runs)
        self.runs: list[GameRun] = _create_game_runs(
            places=self.places,
            players=self.players.ids,
            game_params=self.params,
            game_settings=self._settings,
            dist_param=self.dist_param,
        )

        self._curr_run_id: int = 0
        self.records: list[list[Record]] = []
        self.scores: defaultdict[Player, float] = defaultdict(float)
        self._distances: defaultdict[Player, list[float]] = defaultdict(list)
        self._delays: defaultdict[Player, list[float]] = defaultdict(list)
        self.done: bool = False
        self.launched: bool = False
        self.status: GameStatus = GameStatus.NOT_LAUNCHED

    @property
    def curr_run_id(self) -> int:
        return self._curr_run_id

    @curr_run_id.setter
    def curr_run_id(self, value: int) -> None:
        if value >= len(self.runs):
            value = len(self.runs) - 1
            self.done = True
        self._curr_run_id = value

    @property
    def name(self) -> str:
        return self.metadata.name

    @property
    def map_display_name(self) -> str:
        return self._game_map.name

    @property
    def bbox(self) -> BoundingBoxArray:
        return self._game_map.bbox

    @property
    def borders(self) -> dict[str, Any] | None:
        return self._game_map.borders

    @property
    def n_runs(self) -> int:
        return len(self.runs)

    @property
    def n_players(self) -> int:
        return len(self.players)

    @property
    def current(self) -> GameRun:
        return self.runs[self._curr_run_id]

    def clone(self, game_map: GameMap | None = None) -> Game:
        """Create a fresh game instance keeping the same room, settings, and players."""
        preserved_players = PlayerList(
            game_name=self.metadata.name,
            players=set(self.players.ids),
            nicknames=dict(self.players.nicknames),
        )
        return Game(
            params=self.params,
            metadata=self.metadata,
            game_map=game_map or self._game_map,
            game_settings=self._settings,
            players=preserved_players,
        )

    def __str__(self) -> str:
        visibility = "Public" if self.params.is_public else "Private"
        places_str = ", ".join(p[0][0] for p in self.places)
        return (
            f"---\n"
            f"Amstramdam {visibility} Game\n"
            f"Map: {self.map_display_name}, level {self.params.level}\n"
            f"Players: {self.players.format()}\n"
            f"Places: {places_str}\n"
            f"Run: {self.curr_run_id + 1}/{self.n_runs}\n"
            f"---"
        )

    def add_player(
        self, player: Player | None = None, nickname: Pseudo | None = None
    ) -> tuple[Player, Pseudo]:
        return self.players.add_player(player, nickname)

    def remove_player(self, player: Player) -> None:
        self.players.remove_player(player)
        self.scores.pop(player, None)

    def launch(self) -> GameRun:
        if self.launched:
            raise RuntimeError(f"Game {self.name!r} is already launched")
        self.launched = True
        self.status = GameStatus.LAUNCHING
        return self.current

    def launch_run(self) -> str:
        self.status = GameStatus.RUNNING
        return self.current.launch()

    def is_expired(self, hours: int | None = None) -> bool:
        if self.params.is_permanent or self.players:
            return False
        ttl_hours = hours if hours is not None else self._settings.game_expiration_hours
        expiration = self.metadata.creation_date + timedelta(hours=ttl_hours)
        return expiration < datetime.now(UTC)

    def places_as_json(self) -> list[PlaceDict]:
        return [
            PlaceDict(location=place[0], hint=place[1], lon=point.lon, lat=point.lat)
            for place, point in self.places
        ]

    def get_filtered_records(
        self, keys: Sequence[str] = ("guess", "player")
    ) -> list[list[dict[str, Any]]]:
        return [[{k: rec[k] for k in keys} for rec in recs] for recs in self.records]  # type: ignore[literal-required]

    def get_final_results(self) -> GameFinalResults:
        return GameFinalResults(
            records=self.get_filtered_records(),
            places=self.places_as_json(),
        )

    def _add_run_records(self, recs: list[Record]) -> None:
        self.records.append(recs)
        for rec in recs:
            player = rec["player"]
            self._distances[player].append(rec["dist"])
            self._delays[player].append(rec["delta"])

    def end(self) -> tuple[GameRun | GameFinalResults, bool]:
        self.status = GameStatus.CORRECTION
        recs = self.current.records
        self._add_run_records(recs)

        for player in self.players:
            self.scores[player] += self.current.scores[player]

        self.curr_run_id += 1
        if self.done:
            logger.info("Game %s completed all %d runs", self.name, self.n_runs)
            return self.get_final_results(), True
        return self.current, False

    def terminate(self) -> None:
        self.status = GameStatus.FINISHED

    @staticmethod
    def safe_median(values: Sequence[float]) -> MetricSummary:
        if not values:
            return "-"
        return float(statistics.median(values))

    def avg_distance(self, player: Player) -> MetricSummary:
        return self.safe_median(self._distances.get(player, []))

    def avg_delta(self, player: Player) -> MetricSummary:
        return self.safe_median(self._delays.get(player, []))

    def get_player_score(self, player: Player) -> PlayerFinalResult:
        return PlayerFinalResult(
            player=player,
            score=self.scores[player],
            dist=self.avg_distance(player),
            delta=self.avg_delta(player),
        )

    def get_current_leaderboard(self) -> Leaderboard:
        return sorted(
            (self.get_player_score(player) for player in self.players),
            key=lambda item: -item["score"],
        )
