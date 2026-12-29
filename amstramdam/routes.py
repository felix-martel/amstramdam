from __future__ import annotations

import hmac
import logging
from typing import Any

from flask import (
    Blueprint,
    Response,
    abort,
    jsonify,
    redirect,
    render_template,
    request,
    send_file,
    session,
    url_for,
)

from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.game.manager import GameManager
from amstramdam.game.params import parse_game_params
from amstramdam.game.types import GameName
from amstramdam.settings import Settings

logger = logging.getLogger(__name__)


def _has_valid_key(provided: str | None, expected: str) -> bool:
    if not expected or not isinstance(provided, str) or not provided:
        return False
    return hmac.compare_digest(provided, expected)


def create_routes_blueprint(
    manager: GameManager,
    catalog: DatasetCatalog,
    settings: Settings,
) -> Blueprint:
    bp = Blueprint("main", __name__)

    @bp.get("/health")
    def healthcheck() -> Response:
        return jsonify({"status": "ok", "version": settings.app_version})

    @bp.get("/")
    def serve_main() -> str:
        return render_template(
            "lobby.html",
            datasets=catalog.get_datasets(full=False),
            games=manager.get_public_games(),
            config={
                "is_staging": settings.is_staging,
                "version": settings.app_version,
            },
        )

    @bp.get("/games")
    def get_public_games() -> Response:
        return jsonify(manager.get_public_games())

    @bp.get("/datasets")
    def get_all_datasets() -> Response:
        full = request.args.get("full") == "true"
        return jsonify(catalog.get_datasets(full=full))

    @bp.get("/editor")
    def serve_editor() -> str | Response:
        can_edit = settings.debug or _has_valid_key(
            request.args.get("auth"), settings.editor_access_key
        )
        if can_edit:
            return render_template("editor.html", datasets=catalog.datasets)
        return redirect(url_for("main.serve_main"))  # type: ignore[return-value]

    @bp.get("/points/<dataset>")
    def get_dataset_geometry(dataset: str) -> Response:
        try:
            data = catalog.load(dataset).get_geometry()
        except KeyError:
            abort(404, description=f"Unknown dataset: {dataset}")
        return jsonify(data)

    @bp.get("/dataset/<dataset>")
    def get_edit_information(dataset: str) -> Response:
        can_edit = settings.debug or _has_valid_key(
            request.args.get("auth"), settings.editor_access_key
        )
        if not can_edit:
            abort(403, description="Editor access denied")
        try:
            data = catalog.load(dataset).jsonify_dataset()
        except KeyError:
            abort(404, description=f"Unknown dataset: {dataset}")
        return jsonify(data)

    @bp.post("/commit/<dataset>")
    def commit_dataset_change(dataset: str) -> Response:
        changes: Any = request.get_json(silent=True)
        if not isinstance(changes, dict):
            return jsonify(message="Invalid JSON payload"), 400  # type: ignore[return-value]

        can_commit = settings.debug or _has_valid_key(
            changes.get("auth"), settings.editor_commit_key
        )
        if not can_commit:
            return jsonify(message="Invalid access key"), 403  # type: ignore[return-value]

        try:
            csv_buffer, filename = catalog.export_edited_csv(dataset, changes)  # type: ignore[arg-type]
        except KeyError:
            abort(404, description=f"Unknown dataset: {dataset}")

        if changes.get("output") == "download":
            return send_file(
                csv_buffer,
                mimetype="text/csv",
                as_attachment=True,
                download_name=filename,
            )
        return jsonify(message="Export ready")

    @bp.post("/new")
    def create_new_game() -> Response:
        params = parse_game_params(request.form, defaults=settings.game)
        try:
            name, _game = manager.create_game_from_params(params)
        except KeyError:
            logger.warning("Attempted to create game with unknown map %r", params.dataset_name)
            return redirect(url_for("main.serve_main"))  # type: ignore[return-value]
        logger.info("Created game %s (map=%s, level=%d)", name, params.dataset_name, params.level)
        return redirect(url_for("main.serve_game", name=name))  # type: ignore[return-value]

    @bp.get("/game/<name>")
    def serve_game(name: str) -> str | Response:
        game_name = GameName(name)
        game = manager.get_game(game_name)
        if game is None:
            session.pop("game", None)
            return redirect(url_for("main.serve_main"))  # type: ignore[return-value]

        session["game"] = game_name
        params = {
            "map": game.params.dataset_name,
            "wait_time": game.params.wait_duration,
            "bbox": game.bbox,
            "ssl_disabled": not settings.force_https,
            "difficulty": game.params.level,
            "tiles": game.tiles,
            "allow_zoom": settings.game.allow_zoom,
            "precision_mode": game.params.precision_mode,
            "duration": game.params.run_duration,
            "borders": game.borders,
        }
        return render_template(
            "main.html",
            game_name=game_name,
            params=params,
            debug=settings.debug,
        )

    return bp
