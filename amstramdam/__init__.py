from __future__ import annotations

import logging
from dataclasses import dataclass

from flask import Flask
from flask_socketio import SocketIO
from werkzeug.middleware.proxy_fix import ProxyFix

from amstramdam.assets import configure_assets
from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.events import register_events
from amstramdam.events.scheduler import GameScheduler
from amstramdam.game.manager import GameManager
from amstramdam.routes import create_routes_blueprint
from amstramdam.security import configure_security
from amstramdam.settings import Settings

logger = logging.getLogger(__name__)


class CustomFlask(Flask):
    """Flask subclass using [[ ... ]] Jinja delimiters to avoid clashing with Vue {{ ... }}."""

    jinja_options = {
        **Flask.jinja_options,
        "variable_start_string": "[[",
        "variable_end_string": "]]",
    }


@dataclass
class AppRuntime:
    app: Flask
    socketio: SocketIO
    manager: GameManager
    catalog: DatasetCatalog
    scheduler: GameScheduler
    settings: Settings


def create_app(
    settings: Settings | None = None,
    *,
    catalog: DatasetCatalog | None = None,
) -> AppRuntime:
    cfg = settings or Settings()
    logging.basicConfig(
        level=getattr(logging, cfg.log_level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )

    if not cfg.debug and not cfg.has_explicit_secret_key:
        logger.warning(
            "SECRET_KEY environment variable is not set; using an ephemeral random key. "
            "Set SECRET_KEY in production so sessions survive restarts."
        )

    app = CustomFlask(__name__)
    app.config["SECRET_KEY"] = cfg.secret_key
    app.config["DEBUG"] = cfg.debug

    if cfg.trust_proxy:
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1, x_prefix=1)  # type: ignore[method-assign]

    configure_security(app, cfg)
    configure_assets(app, cfg)

    dataset_catalog = catalog or DatasetCatalog(
        datasets_path=cfg.datasets_path,
        codes_path=cfg.data_dir / "codes.txt",
    )
    game_manager = GameManager(
        catalog=dataset_catalog,
        game_settings=cfg.game,
        game_names_path=cfg.data_dir / "game_names.txt",
    )

    socketio = SocketIO(
        app,
        async_mode=cfg.async_mode,
        cors_allowed_origins=cfg.cors_allowed_origins,
        engineio_logger=cfg.socketio_logger,
        logger=cfg.socketio_logger,
    )
    scheduler = GameScheduler(socketio)

    app.register_blueprint(create_routes_blueprint(game_manager, dataset_catalog, cfg))
    register_events(socketio, app, game_manager, scheduler, cfg)

    app.extensions["amstramdam_runtime"] = AppRuntime(
        app=app,
        socketio=socketio,
        manager=game_manager,
        catalog=dataset_catalog,
        scheduler=scheduler,
        settings=cfg,
    )
    logger.info(
        "Initialized amstramdam (%d datasets, async_mode=%s, force_https=%s)",
        len(dataset_catalog),
        cfg.async_mode,
        cfg.force_https,
    )
    return app.extensions["amstramdam_runtime"]  # type: ignore[no-any-return]
