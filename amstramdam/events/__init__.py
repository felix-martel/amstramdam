from __future__ import annotations

from flask import Flask
from flask_socketio import SocketIO

from amstramdam.events.connect import register_connect_events
from amstramdam.events.game import register_game_events
from amstramdam.events.scheduler import GameScheduler
from amstramdam.events.user import register_user_events
from amstramdam.game.manager import GameManager
from amstramdam.settings import Settings


def register_events(
    socketio: SocketIO,
    app: Flask,
    manager: GameManager,
    scheduler: GameScheduler,
    settings: Settings,
) -> None:
    end_run = register_game_events(socketio, app, manager, scheduler)
    register_connect_events(socketio, app, manager, scheduler, end_run)
    register_user_events(socketio, manager, settings)
