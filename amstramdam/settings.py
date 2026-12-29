from __future__ import annotations

import os
import secrets
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def _default_secret_key() -> str:
    # Support legacy SECURE_KEY env var (comma-separated) alongside SECRET_KEY.
    legacy = os.environ.get("SECURE_KEY", "")
    if legacy:
        return legacy.split(",")[0]
    return secrets.token_hex(32)


def _default_app_version() -> str:
    version = os.environ.get("APP_VERSION", "dev")
    commit_sha = os.environ.get("APP_COMMIT_SHA") or os.environ.get("GIT_COMMIT", "")
    if commit_sha:
        return f"{version} ({commit_sha[:7]})"
    return version


class GameSettings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="GAME__", extra="ignore")

    score_multiplier: int = 1_000
    n_runs: int = 10
    run_duration: int = 10
    wait_duration: int = 5
    max_duration_for_time_bonus: int = 5
    max_distance_for_scoring: int = 500
    add_non_linear_bonus: bool = True
    max_distance_for_non_linear_bonus: int = 200
    allow_zoom: bool = False
    game_expiration_hours: int = 6


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_nested_delimiter="__", extra="ignore")

    secret_key: str = Field(default_factory=_default_secret_key)
    host: str = "0.0.0.0"
    port: int = 8000
    debug: bool = False
    is_staging: bool = False
    app_version: str = Field(default_factory=_default_app_version)
    force_https: bool = False
    trust_proxy: bool = True
    allowed_origins: str = ""
    async_mode: Literal["gevent", "threading"] = "gevent"
    datasets_path: Path = Path("datasets.json")
    data_dir: Path = Path("data")
    editor_access_key: str = ""
    editor_commit_key: str = ""
    vite_dev_server_url: str = ""
    log_level: str = "INFO"
    socketio_logger: bool = False
    game: GameSettings = Field(default_factory=GameSettings)

    @property
    def cors_allowed_origins(self) -> list[str] | str | None:
        raw = self.allowed_origins.strip()
        if not raw:
            # None instructs python-socketio to enforce same-origin requests.
            return None
        if raw == "*":
            return "*"
        return [origin.strip() for origin in raw.split(",") if origin.strip()]

    @property
    def has_explicit_secret_key(self) -> bool:
        return bool(os.environ.get("SECRET_KEY") or os.environ.get("SECURE_KEY"))
