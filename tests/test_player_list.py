from __future__ import annotations

import pytest

from amstramdam.game import players as pl
from amstramdam.game.types import Player, Pseudo


def test_player_list() -> None:
    players = pl.PlayerList("test")
    p1, n1 = players.add_player()
    player_id = Player("foo")
    nickname = Pseudo("foobar")
    p2, n2 = players.add_player(player=player_id)
    p3, n3 = players.add_player(nickname=nickname)

    assert player_id in players
    assert players.get_nickname(p2) == n2

    with pytest.raises(ValueError):
        # Adding an existing player in the same game is forbidden.
        players.add_player(player=player_id)

    # Separate games have independent player registries (no global leak).
    alt_players = pl.PlayerList("alt")
    alt_p1, _ = alt_players.add_player(player=p1)
    assert alt_p1 in alt_players

    assert n2 not in players._available_names
    players.remove_player(p2)
    assert n2 in players._available_names
    players.remove_player(p3)
    assert n3 not in players._available_names

    new_n1 = players.request_nickname(p1)
    assert new_n1 != n1
    assert players.get_nickname(p1) == new_n1

    assert not pl.PlayerList("test", nicknames={p1: n1}).nicknames
    assert p1 in pl.PlayerList("foo", players={p1, p2})
    assert p3 not in pl.PlayerList("foo", players={p1, p2})
    assert n2 == pl.PlayerList("foo", players={p1}, nicknames={p1: n2}).get_nickname(p1)
