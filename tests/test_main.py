from __future__ import annotations

import threading
import time

import pytest
from flask import request

from amstramdam import AppRuntime
from amstramdam.game.status import GameStatus
from amstramdam.game.types import GameName
from tests.server_utils import connect_socketio, extract_title, parse_events

TEST_GAME = "_test_game_"


@pytest.fixture
def game(runtime: AppRuntime):
    name, created = runtime.manager.create_game(
        dataset_name="world_capitals",
        force_name=TEST_GAME,
        is_permanent=True,
        n_runs=2,
        run_duration=10,
        wait_duration=1,
    )
    yield created
    runtime.scheduler.clear(name)
    runtime.manager.remove_game(name)


def test_healthcheck(client) -> None:
    r = client.get("/health")
    assert r.status_code == 200
    assert r.get_json()["status"] == "ok"


def test_homepage_and_security_headers(client) -> None:
    r1 = client.get("/")
    r2 = client.get("/")
    assert r1.status_code == 200
    assert r1.mimetype == "text/html"
    assert extract_title(r1.data) == "am·stram·dam"

    assert r1.headers["X-Content-Type-Options"] == "nosniff"
    assert r1.headers["X-Frame-Options"] == "DENY"
    assert "default-src 'self'" in r1.headers["Content-Security-Policy"]
    assert "worker-src 'self' blob:" in r1.headers["Content-Security-Policy"]
    assert "https://tiles.openfreemap.org" in r1.headers["Content-Security-Policy"]
    # Per-request CSP nonce must rotate.
    assert r1.headers["Content-Security-Policy"] != r2.headers["Content-Security-Policy"]


def test_points_endpoint_and_404(client) -> None:
    ok = client.get("/points/world_capitals")
    assert ok.status_code == 200
    payload = ok.get_json()
    assert payload["dataset"] == "Capitales du monde"
    assert len(payload["points"]) > 0

    missing = client.get("/points/does_not_exist")
    assert missing.status_code == 404


def test_editor_requires_valid_key(client) -> None:
    assert client.get("/editor").status_code == 302
    assert client.get("/editor?auth=wrong").status_code == 302
    assert client.get("/editor?auth=secret-read").status_code == 200

    assert client.get("/dataset/world_capitals").status_code == 403
    assert client.get("/dataset/world_capitals?auth=secret-read").status_code == 200

    # Null/missing auth must never bypass commit check.
    assert client.post("/commit/world_capitals", json={"auth": None}).status_code == 403
    assert client.post("/commit/world_capitals", json={}).status_code == 403

    dl = client.post(
        "/commit/world_capitals",
        json={"auth": "secret-write", "output": "download", "update": {}, "create": []},
    )
    assert dl.status_code == 200
    assert dl.mimetype == "text/csv"


def test_create_game_and_unknown_game_redirect(runtime: AppRuntime, client) -> None:
    assert client.get("/game/nonexistent").status_code == 302

    with client:
        response = client.post(
            "/new",
            data={
                "map": "world_capitals",
                "difficulty": "2",
                "public": "on",
                "runs": "5",
                "duration": "12",
                "wait_time": "7",
            },
            follow_redirects=True,
        )
        assert response.status_code == 200
        assert request.path.startswith("/game/")
        game_name = GameName(request.path.split("/")[-1])
        created = runtime.manager.get_game(game_name)
        assert created is not None
        assert created.params.is_public is True
        assert created.params.n_runs == 5
        assert created.params.run_duration == 12
        assert created.params.wait_duration == 7


def test_socketio_unknown_game_redirects(runtime: AppRuntime, client) -> None:
    sio = connect_socketio(runtime.socketio, runtime.app, client)
    sio.emit("connection", {"pseudo": "alice"})
    events = parse_events(sio.get_received())
    assert events["redirect"]["url"] == "/"
    assert "init" not in events
    sio.disconnect()


def test_socketio_join_chat_rename_and_play_round(runtime: AppRuntime, game, client) -> None:
    with client:
        r = client.get(f"/game/{game.name}")
        assert r.status_code == 200

    p1 = connect_socketio(runtime.socketio, runtime.app, client)
    assert p1.is_connected()

    p1.emit("connection", {"pseudo": "gorgz"})
    events = parse_events(p1.get_received())
    assert "init" in events
    assert "new-player" in events
    id1 = events["init"]["player"]
    assert events["new-player"]["player"] == id1
    assert events["new-player"]["pseudo"] == "gorgz"

    # Chat ignores blank messages and trims valid messages.
    p1.emit("chat:send", "   ")
    assert p1.get_received() == []
    p1.emit("chat:send", "  hello world  ")
    chat_events = parse_events(p1.get_received())
    assert chat_events["chat:new"] == {"author": id1, "message": "hello world"}

    # Rename updates nickname.
    p1.emit("name-change", {"name": "Alice"})
    rename_events = parse_events(p1.get_received())
    assert rename_events["new-name"] == {"player": id1, "pseudo": "Alice"}

    # Launch game; second launch is ignored.
    p1.emit("launch")
    launch_events = parse_events(p1.get_received())
    assert launch_events["status-update"]["status"] == str(GameStatus.LAUNCHING)
    p1.emit("launch")
    assert p1.get_received() == []

    # Cancel countdown and jump directly to running state for fast deterministic test.
    runtime.scheduler.cancel(GameName(game.name))
    game.launch_run()

    # Submit a valid guess; single player completes the run immediately -> correction state.
    _, answer_point = game.current.place
    p1.emit("guess", {"lon": answer_point.lon + 360.0, "lat": answer_point.lat})
    received = p1.get_received()
    event_names = [e["name"] for e in received]
    assert "new-guess" in event_names
    assert "score" in event_names
    assert "status-update" in event_names

    status_ev = next(e for e in received if e["name"] == "status-update")
    assert status_ev["args"][0]["status"] == str(GameStatus.CORRECTION)
    assert game.scores[id1] > 1000

    # Clean up scheduled timer before disconnect.
    runtime.scheduler.clear(GameName(game.name))
    p1.disconnect()


def test_scheduler_cancel_prevents_callback(runtime: AppRuntime) -> None:
    fired = threading.Event()
    name = GameName("sched_test")
    runtime.scheduler.schedule(name, 0.15, fired.set)
    runtime.scheduler.cancel(name)
    time.sleep(0.25)
    assert not fired.is_set()
