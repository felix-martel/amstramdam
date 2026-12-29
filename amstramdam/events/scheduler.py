from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from typing import Any

from flask_socketio import SocketIO

from amstramdam.game.types import GameName

logger = logging.getLogger(__name__)


class GameScheduler:
    """Cancellable per-game background timer built on SocketIO background tasks."""

    def __init__(self, socketio: SocketIO) -> None:
        self._socketio = socketio
        self._generation: dict[GameName, int] = {}
        self._events: dict[GameName, threading.Event] = {}

    def schedule(
        self,
        game_name: GameName,
        delay_seconds: float,
        func: Callable[..., Any],
        *args: Any,
        **kwargs: Any,
    ) -> None:
        """Cancel any pending timer for `game_name` and schedule `func` after `delay_seconds`."""
        self.cancel(game_name)
        token = self._generation.get(game_name, 0) + 1
        self._generation[game_name] = token
        cancel_event = threading.Event()
        self._events[game_name] = cancel_event

        def _runner() -> None:
            interrupted = cancel_event.wait(timeout=max(0.0, delay_seconds))
            if interrupted or self._generation.get(game_name) != token:
                return
            try:
                func(*args, **kwargs)
            except Exception:
                logger.exception("Scheduled callback failed for game %s", game_name)

        self._socketio.start_background_task(_runner)

    def cancel(self, game_name: GameName) -> None:
        """Cancel any pending timer for `game_name`."""
        self._generation[game_name] = self._generation.get(game_name, 0) + 1
        event = self._events.pop(game_name, None)
        if event is not None:
            event.set()

    def clear(self, game_name: GameName) -> None:
        """Cancel any pending timer and release tracking state for a removed game."""
        self.cancel(game_name)
        self._generation.pop(game_name, None)
