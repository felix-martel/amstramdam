from __future__ import annotations

import random
from collections import Counter
from collections.abc import Iterator
from pathlib import Path
from typing import TYPE_CHECKING, Any

from unidecode import unidecode

from amstramdam import utils
from amstramdam.game.game import Game

if TYPE_CHECKING:
    from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.game.params import GameMetadata, GameParams
from amstramdam.game.types import AvailableGame, GameName
from amstramdam.settings import GameSettings

DEFAULT_GAME_NAMES_PATH = Path("data/game_names.txt")


def _load_game_names(path: Path) -> set[GameName]:
    with path.open("r", encoding="utf-8", errors="ignore") as fh:
        return {GameName(unidecode(line.strip())) for line in fh if line.strip()}


class GameManager:
    """In-memory registry managing active game rooms and their lifecycle."""

    def __init__(
        self,
        catalog: DatasetCatalog,
        game_settings: GameSettings | None = None,
        game_names_path: Path = DEFAULT_GAME_NAMES_PATH,
    ) -> None:
        self._catalog = catalog
        self._settings = game_settings or GameSettings()
        self._valid_names: set[GameName] = _load_game_names(game_names_path)
        self._disambig: Counter[GameName] = Counter()
        self._games: dict[GameName, Game] = {}

    def create_game(
        self,
        dataset_name: str,
        level: int = 0,
        is_public: bool = True,
        precision_mode: bool = False,
        wait_duration: int | None = None,
        force_name: str | None = None,
        **kwargs: Any,
    ) -> tuple[GameName, Game]:
        game_map = self._catalog.load(dataset_name, level)
        params = GameParams(
            dataset_name=dataset_name,
            level=level,
            is_public=is_public,
            precision_mode=precision_mode,
            wait_duration=(
                wait_duration if wait_duration is not None else self._settings.wait_duration
            ),
            **kwargs,
        )
        name = self._assign_name(name=force_name, is_public=is_public)
        metadata = GameMetadata(name=name)
        game = Game(
            params=params,
            metadata=metadata,
            game_map=game_map,
            game_settings=self._settings,
        )
        self._games[name] = game
        return name, game

    def create_game_from_params(
        self, params: GameParams, *, force_name: str | None = None
    ) -> tuple[GameName, Game]:
        game_map = self._catalog.load(params.dataset_name, params.level)
        name = self._assign_name(name=force_name, is_public=params.is_public)
        metadata = GameMetadata(name=name)
        game = Game(
            params=params,
            metadata=metadata,
            game_map=game_map,
            game_settings=self._settings,
        )
        self._games[name] = game
        return name, game

    def _assign_name(self, name: str | None, *, is_public: bool = True) -> GameName:
        if name is not None:
            candidate = GameName(name)
            while candidate in self._games:
                self._disambig[GameName(name)] += 1
                candidate = GameName(f"{name}_{self._disambig[GameName(name)]}")
            return candidate
        if not is_public:
            while True:
                candidate = GameName(utils.random.generate_random_identifier(12))
                if candidate not in self._games:
                    return candidate
        available = self._valid_names - self._games.keys()
        if available:
            return random.choice(list(available))
        base = random.choice(list(self._valid_names))
        self._disambig[base] += 1
        return GameName(f"{base}_{self._disambig[base]}")

    def remove_game(self, name: GameName) -> None:
        self._games.pop(name, None)

    def get_game(self, name: GameName) -> Game | None:
        return self._games.get(name)

    def exists(self, name: GameName) -> bool:
        return name in self._games

    def iter_games(self, *, purge: bool = True) -> Iterator[tuple[GameName, Game]]:
        to_purge: list[GameName] = []
        for name, game in list(self._games.items()):
            if purge and game.is_expired():
                to_purge.append(name)
            else:
                yield name, game
        for name in to_purge:
            self.remove_game(name)

    def get_public_games(self) -> list[AvailableGame]:
        return [
            AvailableGame(
                name=name,
                map=game.map_display_name,
                players=len(game.players),
                difficulty=game.params.level,
            )
            for name, game in self.iter_games()
            if game.params.is_public and (len(game.players) > 0 or game.params.is_permanent)
        ]

    def relaunch_game(self, name: GameName) -> Game | None:
        old_game = self._games.get(name)
        if old_game is None:
            return None
        fresh_map = self._catalog.load(old_game.params.dataset_name, old_game.params.level)
        new_game = old_game.clone(game_map=fresh_map)
        self._games[name] = new_game
        return new_game

    def get_all_games(self, *, include_expired: bool = False) -> list[GameName]:
        return [name for name, _ in self.iter_games(purge=not include_expired)]

    def get_status(self) -> str:
        lines = [
            f"\nGame {idx}/{len(self._games)}: {name}\n{game}"
            for idx, (name, game) in enumerate(self._games.items(), start=1)
        ]
        return "".join(lines)
