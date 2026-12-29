from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, Field

from amstramdam.game.types import GameName
from amstramdam.settings import GameSettings

MIN_RUNS = 1
MAX_RUNS = 50
MIN_DURATION = 2
MAX_DURATION = 60
MIN_WAIT_DURATION = 1
MAX_WAIT_DURATION = 30


class GameParams(BaseModel):
    """User-defined parameters for a game."""

    dataset_name: str
    level: int = Field(default=0, ge=0)
    is_public: bool = True
    is_permanent: bool = False
    precision_mode: bool = False
    wait_duration: int = Field(default=5, ge=MIN_WAIT_DURATION, le=MAX_WAIT_DURATION)
    n_runs: int = Field(default=10, ge=MIN_RUNS, le=MAX_RUNS)
    run_duration: int = Field(default=10, ge=MIN_DURATION, le=MAX_DURATION)


class GameMetadata(BaseModel):
    """Internal metadata about a game instance."""

    name: GameName
    creation_date: datetime = Field(default_factory=lambda: datetime.now(UTC))


def parse_bool(value: Any, *, default: bool = False) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() in {"1", "true", "on", "yes"}
    return default


def _parse_int(value: Any, default: int, *, minimum: int, maximum: int) -> int:
    if value is None or value == "":
        return default
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, parsed))


def parse_game_params(
    data: Mapping[str, Any],
    defaults: GameSettings | None = None,
) -> GameParams:
    """Build validated GameParams from an HTML form or Socket.IO payload."""
    cfg = defaults or GameSettings()
    dataset_name = str(data.get("map") or "world").strip()
    return GameParams(
        dataset_name=dataset_name,
        level=_parse_int(data.get("difficulty"), 0, minimum=0, maximum=10),
        is_public=parse_bool(data.get("public"), default=False),
        precision_mode=parse_bool(data.get("precision_mode"), default=False),
        n_runs=_parse_int(data.get("runs"), cfg.n_runs, minimum=MIN_RUNS, maximum=MAX_RUNS),
        run_duration=_parse_int(
            data.get("duration"),
            cfg.run_duration,
            minimum=MIN_DURATION,
            maximum=MAX_DURATION,
        ),
        wait_duration=_parse_int(
            data.get("wait_time"),
            cfg.wait_duration,
            minimum=MIN_WAIT_DURATION,
            maximum=MAX_WAIT_DURATION,
        ),
    )
