from __future__ import annotations

import random
from collections.abc import Iterator
from functools import lru_cache
from pathlib import Path

from amstramdam import utils
from amstramdam.game.types import Player, Pseudo

DEFAULT_NICKNAME_FILE = Path("data/player_names.txt")


@lru_cache(maxsize=4)
def load_nicknames(path: Path = DEFAULT_NICKNAME_FILE) -> frozenset[Pseudo]:
    with path.open("r", encoding="utf-8", errors="ignore") as fh:
        names = {Pseudo(line.strip()) for line in fh if line.strip()}
    return frozenset(names)


class PlayerList:
    """Tracks players and their display nicknames within a single game."""

    def __init__(
        self,
        game_name: str,
        players: set[Player] | None = None,
        nicknames: dict[Player, Pseudo] | None = None,
        nickname_pool: frozenset[Pseudo] | None = None,
    ) -> None:
        self.game_name = game_name
        self._pool: frozenset[Pseudo] = (
            nickname_pool if nickname_pool is not None else load_nicknames()
        )
        self.ids: set[Player] = set(players) if players is not None else set()
        if nicknames is not None:
            self.nicknames: dict[Player, Pseudo] = {
                player: name for player, name in nicknames.items() if player in self.ids
            }
        else:
            self.nicknames = {}
        self._available_names: list[Pseudo] = list(self._pool - set(self.nicknames.values()))

    def __len__(self) -> int:
        return len(self.ids)

    def __contains__(self, item: Player) -> bool:
        return item in self.ids

    def __iter__(self) -> Iterator[Player]:
        yield from self.ids

    def generate_player_name(self) -> Player:
        while True:
            candidate = Player(f"{self.game_name}_{utils.random.generate_random_identifier(16)}")
            if candidate not in self.ids:
                return candidate

    def pick_nickname(self) -> Pseudo:
        if self._available_names:
            nickname = random.choice(self._available_names)
            self._available_names.remove(nickname)
            return nickname
        if self._pool:
            return random.choice(tuple(self._pool))
        return Pseudo(f"Joueur_{utils.random.generate_random_identifier(4)}")

    def format(self) -> str:
        formatted = []
        for player in sorted(self.ids):
            nickname = self.get_nickname(player)
            if nickname and str(nickname) != str(player):
                formatted.append(f"{player} ({nickname})")
            else:
                formatted.append(str(player))
        return ", ".join(formatted)

    def add_nickname(self, player: Player, nickname: Pseudo) -> None:
        if (
            player in self.nicknames
            and (old_nickname := self.nicknames[player]) in self._pool
            and nickname != old_nickname
            and old_nickname not in self._available_names
        ):
            self._available_names.append(old_nickname)
        if nickname in self._available_names:
            self._available_names.remove(nickname)
        self.nicknames[player] = nickname

    def request_nickname(self, player: Player) -> Pseudo:
        nickname = self.pick_nickname()
        self.add_nickname(player, nickname)
        return nickname

    def remove_nickname(self, player: Player) -> None:
        old_nickname = self.nicknames.pop(player, None)
        if (
            old_nickname is not None
            and old_nickname in self._pool
            and old_nickname not in self._available_names
        ):
            self._available_names.append(old_nickname)

    def get_nickname(self, player: Player) -> Pseudo:
        return self.nicknames.get(player, Pseudo(str(player)))

    def add_player(
        self, player: Player | None = None, nickname: Pseudo | None = None
    ) -> tuple[Player, Pseudo]:
        if player is not None:
            if player in self.ids:
                raise ValueError(f"Player {player!r} already exists in game {self.game_name!r}")
        else:
            player = self.generate_player_name()
        self.ids.add(player)
        assigned_nickname = nickname if nickname is not None else self.pick_nickname()
        self.add_nickname(player, assigned_nickname)
        return player, assigned_nickname

    def remove_player(self, player: Player) -> None:
        if player not in self.ids:
            return
        self.remove_nickname(player)
        self.ids.remove(player)
