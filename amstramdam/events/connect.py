from __future__ import annotations

import logging
from typing import Any

from flask import Flask, session, url_for
from flask_socketio import SocketIO, close_room, emit, join_room, leave_room

from amstramdam import utils
from amstramdam.events.scheduler import GameScheduler
from amstramdam.events.types import (
    InitNotification,
    NewPlayerNotification,
    PlayerLeftNotification,
    RedirectNotification,
)
from amstramdam.game.manager import GameManager
from amstramdam.game.status import GameStatus
from amstramdam.game.types import GameName, Player, Pseudo

logger = logging.getLogger(__name__)


def register_connect_events(
    socketio: SocketIO,
    app: Flask,
    manager: GameManager,
    scheduler: GameScheduler,
    end_run_callback: Any,
) -> None:
    def handle_connection(data: Any = None) -> None:
        payload = data if isinstance(data, dict) else {}
        game_name_raw = session.get("game")
        if not isinstance(game_name_raw, str) or not manager.exists(GameName(game_name_raw)):
            logger.info("Rejecting connection to unknown game %r", game_name_raw)
            session.pop("game", None)
            emit("redirect", RedirectNotification(url=url_for("main.serve_main")))
            return

        game_name = GameName(game_name_raw)
        game = manager.get_game(game_name)
        if game is None:
            session.pop("game", None)
            emit("redirect", RedirectNotification(url=url_for("main.serve_main")))
            return

        join_room(game_name)

        raw_pseudo = payload.get("pseudo")
        pseudo: Pseudo | None = (
            utils.nickname.clean(raw_pseudo) if utils.nickname.is_valid(raw_pseudo) else None
        )

        existing_player = session.get("player")
        if isinstance(existing_player, str) and Player(existing_player) in game.players:
            player = Player(existing_player)
            if pseudo is not None:
                game.players.add_nickname(player, pseudo)
            else:
                pseudo = game.players.get_nickname(player)
        else:
            player, pseudo = game.add_player(nickname=pseudo)
            session["player"] = player

        logger.info("Player %s (%s) connected to game %s", player, pseudo, game_name)
        leaderboard = game.get_current_leaderboard()
        emit(
            "init",
            InitNotification(
                player=player,
                launched=game.launched,
                pseudo=pseudo,
                game=game.params.dataset_name,
                current=game.curr_run_id,
                runs=game.n_runs,
                diff=game.params.level,
                game_name=game.map_display_name,
                leaderboard=leaderboard,
                pseudos={str(k): str(v) for k, v in game.players.nicknames.items()},
            ),
        )
        emit(
            "new-player",
            NewPlayerNotification(
                player=player,
                pseudo=pseudo,
                score=game.get_player_score(player),
            ),
            to=game_name,
        )

    def handle_disconnect() -> None:
        player_raw = session.get("player")
        game_name_raw = session.get("game")
        if not isinstance(player_raw, str) or not isinstance(game_name_raw, str):
            return

        player = Player(player_raw)
        game_name = GameName(game_name_raw)
        game = manager.get_game(game_name)
        if game is None:
            return

        game.remove_player(player)
        leave_room(game_name)
        emit(
            "player-left",
            PlayerLeftNotification(player=player),
            to=game_name,
        )
        logger.info("Player %s disconnected from game %s", player, game_name)

        if not game.players and not game.params.is_permanent:
            manager.remove_game(game_name)
            close_room(game_name)
            scheduler.clear(game_name)
            logger.info("Removed empty game %s", game_name)
            return

        if game.status == GameStatus.RUNNING and game.current.all_answered():
            scheduler.cancel(game_name)
            end_run_callback(game_name, game.curr_run_id)

    socketio.on_event("connection", handle_connection)
    socketio.on_event("disconnect", handle_disconnect)
