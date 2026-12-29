from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from flask import Flask, session
from flask_socketio import SocketIO, emit

from amstramdam.events.scheduler import GameScheduler
from amstramdam.events.types import GameEndNotification, GameEndPayload
from amstramdam.game.manager import GameManager
from amstramdam.game.status import GameStatus
from amstramdam.game.types import GameName, Player

logger = logging.getLogger(__name__)

LAUNCH_COUNTDOWN_SECONDS = 3


def register_game_events(
    socketio: SocketIO,
    app: Flask,
    manager: GameManager,
    scheduler: GameScheduler,
) -> Callable[[GameName, int], None]:
    def terminate_game(game_name: GameName) -> None:
        game = manager.get_game(game_name)
        if game is None or not game.done:
            return
        game.terminate()
        payload = GameEndPayload(
            leaderboard=game.get_current_leaderboard(),
            full=game.get_final_results(),
        )
        with app.app_context():
            logger.info("Ending game %s", game_name)
            socketio.emit(
                "status-update",
                GameEndNotification(status=str(game.status), payload=payload),
                to=game_name,
            )
            manager.relaunch_game(game_name)

    def end_run(game_name: GameName, run_id: int) -> None:
        game = manager.get_game(game_name)
        if (
            game is None
            or game.curr_run_id != run_id
            or game.done
            or game.status != GameStatus.RUNNING
        ):
            return
        logger.debug("Ending run %d for game %s", game.curr_run_id + 1, game_name)
        with app.app_context():
            (city_name, _hint), (lon, lat) = game.current.place
            answer = {"name": city_name, "lon": lon, "lat": lat}
            records = game.current.records
            _results, done = game.end()
            payload = {
                "results": records,
                "answer": answer,
                "leaderboard": game.get_current_leaderboard(),
                "done": done,
            }
            socketio.emit(
                "status-update",
                {"status": str(game.status), "payload": payload},
                to=game_name,
            )

            if done:
                scheduler.schedule(game_name, game.params.wait_duration, terminate_game, game_name)
            else:
                scheduler.schedule(
                    game_name,
                    game.params.wait_duration,
                    launch_run,
                    game_name,
                    game.curr_run_id,
                )

    def launch_run(game_name: GameName, run_id: int) -> None:
        game = manager.get_game(game_name)
        if game is None or game.curr_run_id != run_id or game.done:
            return
        logger.debug("Launching run %d for game %s", game.curr_run_id + 1, game_name)
        with app.app_context():
            hint = game.launch_run()
            payload = {"hint": hint, "current": game.curr_run_id, "total": game.n_runs}
            socketio.emit(
                "status-update",
                {"status": str(game.status), "payload": payload},
                to=game_name,
            )
            scheduler.schedule(
                game_name, game.current.duration, end_run, game_name, game.curr_run_id
            )

    def handle_launch() -> None:
        game_name_raw = session.get("game")
        player_raw = session.get("player")
        if not isinstance(game_name_raw, str) or not isinstance(player_raw, str):
            return

        game_name = GameName(game_name_raw)
        game = manager.get_game(game_name)
        if game is None or game.launched:
            return

        game.launch()
        payload = {
            "game": game.params.dataset_name,
            "runs": game.n_runs,
            "diff": game.params.level,
            "by": player_raw,
            "small_scale": game.small_scale,
        }
        emit(
            "status-update",
            {"status": str(game.status), "payload": payload},
            to=game_name,
        )
        scheduler.schedule(
            game_name, LAUNCH_COUNTDOWN_SECONDS, launch_run, game_name, game.curr_run_id
        )

    def handle_guess(data: Any) -> None:
        if not isinstance(data, dict):
            return
        game_name_raw = session.get("game")
        player_raw = session.get("player")
        if not isinstance(game_name_raw, str) or not isinstance(player_raw, str):
            return

        game_name = GameName(game_name_raw)
        player = Player(player_raw)
        game = manager.get_game(game_name)
        if game is None or game.status != GameStatus.RUNNING:
            return
        if player not in game.players or game.current.has_answered(player):
            return

        try:
            lon = float(data["lon"])
            lat = float(data["lat"])
            record, run_done = game.current.process_answer((lon, lat), player)
        except (KeyError, TypeError, ValueError) as exc:
            logger.warning("Ignoring invalid guess from %s: %s", player, exc)
            return

        score_payload: dict[str, Any] = {
            **record,
            "total_score": game.scores[player] + record["score"],
        }
        emit(
            "new-guess",
            {
                "player": player,
                "dist": record["dist"],
                "delta": record["delta"],
                "score": record["score"],
            },
            to=game_name,
        )
        emit("score", score_payload)

        if run_done:
            scheduler.cancel(game_name)
            end_run(game_name, game.curr_run_id)

    socketio.on_event("launch", handle_launch)
    socketio.on_event("guess", handle_guess)
    return end_run
