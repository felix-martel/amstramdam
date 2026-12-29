from __future__ import annotations

import pytest
from flask import request

from amstramdam import AppRuntime, create_app
from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.game.types import GameName
from amstramdam.settings import Settings
from tests.server_utils import connect_socketio, extract_title, parse_events

TEST_GAME = "_test_game_"


@pytest.fixture(scope="session")
def catalog() -> DatasetCatalog:
    return DatasetCatalog("datasets.json", "data/codes.txt")


@pytest.fixture
def runtime(catalog: DatasetCatalog) -> AppRuntime:
    settings = Settings(async_mode="threading", force_https=False)
    rt = create_app(settings, catalog=catalog)
    rt.app.config["TESTING"] = True
    return rt


@pytest.fixture
def game(runtime: AppRuntime):
    name, created = runtime.manager.create_game(
        dataset_name="world_capitals", force_name=TEST_GAME, is_permanent=True
    )
    yield created
    runtime.manager.remove_game(name)


@pytest.fixture
def client(runtime: AppRuntime):
    return runtime.app.test_client()


def test_homepage(client):
    r = client.get("/", follow_redirects=True)
    assert r.status_code == 200
    assert r.mimetype == "text/html"
    assert extract_title(r.data) == "am·stram·dam"


def test_join_game(runtime: AppRuntime, game, client):
    with client:
        r = client.get(f"/game/{game.name}", follow_redirects=True)
        assert r.status_code == 200

    player1 = connect_socketio(runtime.socketio, runtime.app, client)
    assert player1.is_connected()

    player1.emit("connection", {"pseudo": "gorgz"})
    events = parse_events(player1.get_received())

    assert "init" in events
    assert "new-player" in events

    id1 = events["init"]["player"]
    assert events["new-player"]["player"] == id1
    assert events["new-player"]["pseudo"] == "gorgz"
    player1.disconnect()


def test_create_game(runtime: AppRuntime, client):
    with client:
        response = client.post(
            "/new",
            data={
                "map": "world_capitals",
                "difficulty": "2",
                "public": "true",
                "runs": "10",
                "duration": "10",
                "wait_time": "7",
            },
            follow_redirects=True,
        )
        assert response.status_code == 200
        assert request.path.startswith("/game/")
        game_name = GameName(request.path.split("/")[-1])
        assert runtime.manager.get_game(game_name) is not None
