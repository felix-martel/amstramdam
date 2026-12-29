from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.game.game import Game
from amstramdam.game.game_run import GameRun
from amstramdam.game.geo import Point, normalize_coordinates
from amstramdam.game.manager import GameManager
from amstramdam.game.params import GameMetadata, GameParams, parse_game_params
from amstramdam.game.types import GameName, Player, Pseudo


def test_normalize_coordinates_wraps_lon_and_validates_bounds() -> None:
    lon, lat = normalize_coordinates(190.0, 48.85)
    assert lon == pytest.approx(-170.0)
    assert lat == pytest.approx(48.85)

    lon2, _ = normalize_coordinates(-185.0, 0.0)
    assert lon2 == pytest.approx(175.0)

    with pytest.raises(ValueError):
        normalize_coordinates(0.0, 91.0)
    with pytest.raises(ValueError):
        normalize_coordinates(float("nan"), 10.0)
    with pytest.raises(ValueError):
        normalize_coordinates(10.0, float("inf"))


def test_parse_game_params_handles_booleans_and_clamps_ranges() -> None:
    params = parse_game_params(
        {
            "map": "france",
            "difficulty": "1",
            "public": "false",
            "precision_mode": "on",
            "runs": "999",
            "duration": "1",
            "wait_time": "100",
        }
    )
    assert params.dataset_name == "france"
    assert params.level == 1
    assert params.is_public is False
    assert params.precision_mode is True
    assert params.n_runs == 50
    assert params.run_duration == 2
    assert params.wait_duration == 30


def test_game_run_scoring_and_duplicate_guard() -> None:
    p1 = Player("p1")
    paris = Point(2.3522, 48.8566)
    run = GameRun(
        players={p1},
        place=(("Paris", "France"), paris),
        dist_param=500.0,
        time_param=5.0,
        precision_mode=False,
        non_linear=True,
    )

    with pytest.raises(ValueError, match="before run starts"):
        run.process_answer((2.3522, 48.8566), p1)

    assert run.launch() == "Paris (France)"
    record, done = run.process_answer((2.3522, 48.8566), p1)
    assert done is True
    assert record["dist"] == pytest.approx(0.0, abs=1e-6)
    assert record["sd"] == pytest.approx(1200.0, abs=1e-3)
    assert record["st"] > 0
    assert record["score"] > 1200

    with pytest.raises(ValueError, match="already answered"):
        run.process_answer((2.3522, 48.8566), p1)


def test_game_run_precision_mode_disables_time_bonus() -> None:
    p1 = Player("p1")
    paris = Point(2.3522, 48.8566)
    run = GameRun(
        players={p1},
        place=(("Paris", ""), paris),
        dist_param=500.0,
        precision_mode=True,
        non_linear=False,
    )
    run.launch()
    record, _ = run.process_answer((2.3522, 48.8566), p1)
    assert record["st"] == 0.0
    assert record["score"] == 1000


def test_game_uses_map_characteristic_distance_for_scoring(catalog: DatasetCatalog) -> None:
    world_map = catalog.load("world")
    paris_map = catalog.load("paris_subway")

    world_game = Game(
        GameParams(dataset_name="world", n_runs=3),
        GameMetadata(name=GameName("world_test")),
        world_map,
    )
    paris_game = Game(
        GameParams(dataset_name="paris_subway", n_runs=3),
        GameMetadata(name=GameName("paris_test")),
        paris_map,
    )
    assert paris_game.small_scale is True
    assert world_game.small_scale is False
    assert paris_game.dist_param < 20.0
    assert world_game.dist_param > 500.0


def test_game_clone_preserves_players_and_resets_state(catalog: DatasetCatalog) -> None:
    game_map = catalog.load("world_capitals")
    game = Game(
        GameParams(dataset_name="world_capitals", n_runs=2),
        GameMetadata(name=GameName("room1")),
        game_map,
    )
    p1, _ = game.add_player(nickname=Pseudo("Alice"))
    game.scores[p1] = 1500
    game.launch()

    cloned = game.clone()
    assert p1 in cloned.players
    assert cloned.players.get_nickname(p1) == Pseudo("Alice")
    assert cloned.scores[p1] == 0
    assert cloned.launched is False
    assert cloned.curr_run_id == 0
    # Mutating cloned players does not leak back into original game.
    cloned.remove_player(p1)
    assert p1 in game.players


def test_game_manager_expiration_and_visibility(catalog: DatasetCatalog) -> None:
    manager = GameManager(catalog)
    pub_name, pub_game = manager.create_game("world_capitals", is_public=True)
    priv_name, priv_game = manager.create_game("world_capitals", is_public=False)

    assert len(priv_name) == 12
    # Empty non-permanent public game is hidden from public list.
    assert manager.get_public_games() == []

    pub_game.add_player(nickname=Pseudo("Bob"))
    priv_game.add_player(nickname=Pseudo("Eve"))
    public = manager.get_public_games()
    assert [g["name"] for g in public] == [pub_name]

    # Mark private game empty and old -> purged on iteration.
    priv_game.remove_player(next(iter(priv_game.players)))
    priv_game.metadata.creation_date = datetime.now(UTC) - timedelta(hours=12)
    assert priv_name not in manager.get_all_games()
    assert manager.exists(priv_name) is False
