from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from flask import Flask
from markupsafe import Markup

from amstramdam.settings import Settings

logger = logging.getLogger(__name__)


class ViteAssetResolver:
    """Resolves Vite manifest entries into HTML script/stylesheet tags."""

    def __init__(
        self, static_folder: Path, *, dev_server_url: str = "", debug: bool = False
    ) -> None:
        self._manifest_path = static_folder / "dist" / ".vite" / "manifest.json"
        self._dev_server_url = dev_server_url.rstrip("/")
        self._debug = debug
        self._cached_manifest: dict[str, Any] | None = None

    def _load_manifest(self) -> dict[str, Any]:
        if self._cached_manifest is not None and not self._debug:
            return self._cached_manifest
        if not self._manifest_path.exists():
            logger.warning(
                "Vite manifest not found at %s; run 'npm run build' to generate frontend assets",
                self._manifest_path,
            )
            return {}
        data: dict[str, Any] = json.loads(self._manifest_path.read_text(encoding="utf-8"))
        if not self._debug:
            self._cached_manifest = data
        return data

    def _collect_css(self, manifest: dict[str, Any], key: str, visited: set[str]) -> list[str]:
        if key in visited or key not in manifest:
            return []
        visited.add(key)
        entry = manifest[key]
        css_files: list[str] = list(entry.get("css", []))
        for imported in entry.get("imports", []):
            css_files.extend(self._collect_css(manifest, imported, visited))
        return css_files

    def render_tags(self, entry: str) -> Markup:
        if self._dev_server_url:
            return Markup(
                f'<script type="module" src="{self._dev_server_url}/@vite/client"></script>\n'
                f'<script type="module" src="{self._dev_server_url}/{entry}"></script>'
            )

        manifest = self._load_manifest()
        chunk = manifest.get(entry)
        if not chunk:
            return Markup(f"<!-- Missing Vite entry: {entry} -->")

        tags: list[str] = []
        seen_css: set[str] = set()
        for css_file in self._collect_css(manifest, entry, set()):
            if css_file not in seen_css:
                seen_css.add(css_file)
                tags.append(f'<link rel="stylesheet" href="/static/dist/{css_file}">')
        tags.append(f'<script type="module" src="/static/dist/{chunk["file"]}"></script>')
        return Markup("\n    ".join(tags))


def configure_assets(app: Flask, settings: Settings) -> None:
    static_folder = Path(app.static_folder or "amstramdam/static")
    resolver = ViteAssetResolver(
        static_folder,
        dev_server_url=settings.vite_dev_server_url,
        debug=settings.debug,
    )
    app.jinja_env.globals["vite_tags"] = resolver.render_tags
