from __future__ import annotations

import logging
from typing import Any

from flask import session, url_for
from flask_socketio import SocketIO, emit

from amstramdam import utils
from amstramdam.events.types import (
    ChatMessage,
    GameChangeNotification,
    NewNameNotification,
)
from amstramdam.game.manager import GameManager
from amstramdam.game.params import parse_game_params
from amstramdam.game.types import GameName, Player
from amstramdam.settings import Settings

logger = logging.getLogger(__name__)

MAX_CHAT_MESSAGE_LENGTH = 500


def register_user_events(
    socketio: SocketIO,
    manager: GameManager,
    settings: Settings,
) -> None:
    def handle_chat_message(message: Any) -> None:
        game_name_raw = session.get("game")
        author_raw = session.get("player")
        if (
            not isinstance(game_name_raw, str)
            or not isinstance(author_raw, str)
            or not isinstance(message, str)
        ):
            return
        cleaned = message.strip()
        if not cleaned:
            return
        cleaned = cleaned[:MAX_CHAT_MESSAGE_LENGTH]
        emit(
            "chat:new",
            ChatMessage(author=author_raw, message=cleaned),
            to=game_name_raw,
        )

    def handle_name_change(data: Any) -> None:
        if not isinstance(data, dict):
            return
        game_name_raw = session.get("game")
        player_raw = session.get("player")
        if not isinstance(game_name_raw, str) or not isinstance(player_raw, str):
            return

        game_name = GameName(game_name_raw)
        player = Player(player_raw)
        game = manager.get_game(game_name)
        if game is None or player not in game.players:
            return

        raw_name = data.get("name")
        if utils.nickname.is_valid(raw_name):
            nickname = utils.nickname.clean(raw_name)
            game.players.add_nickname(player, nickname)
        else:
            nickname = game.players.request_nickname(player)

        emit(
            "new-name",
            NewNameNotification(player=player, pseudo=nickname),
            to=game_name,
        )

    def handle_game_change(data: Any) -> None:
        if not isinstance(data, dict):
            return
        game_name_raw = session.get("game")
        player_raw = session.get("player")
        if not isinstance(game_name_raw, str) or not isinstance(player_raw, str):
            return

        params = parse_game_params(data, defaults=settings.game)
        try:
            new_game_name, _new_game = manager.create_game_from_params(params)
        except KeyError:
            logger.warning("Player %s requested unknown map %r", player_raw, params.dataset_name)
            return

        url = url_for("main.serve_game", name=new_game_name)
        logger.info("Player %s changed game to %s (%s)", player_raw, new_game_name, url)
        emit(
            "game-change",
            GameChangeNotification(
                name=new_game_name,
                url=url,
                map_name=params.dataset_name,
                player=player_raw,
            ),
            to=game_name_raw,
        )

    socketio.on_event("chat:send", handle_chat_message)
    socketio.on_event("name-change", handle_name_change)
    socketio.on_event("request-game-change", handle_game_change)
