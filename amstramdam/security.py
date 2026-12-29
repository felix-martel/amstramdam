from __future__ import annotations

import secrets
from typing import TYPE_CHECKING

from flask import Flask, Response, g, redirect, request

if TYPE_CHECKING:
    from amstramdam.settings import Settings


def get_csp_nonce() -> str:
    nonce = getattr(g, "csp_nonce", None)
    if not isinstance(nonce, str):
        nonce = secrets.token_urlsafe(16)
        g.csp_nonce = nonce
    return nonce


def build_csp_header(nonce: str, vite_dev_origin: str = "") -> str:
    script_src = [
        "'self'",
        f"'nonce-{nonce}'",
        "https://kit.fontawesome.com",
        "https://ka-f.fontawesome.com",
    ]
    style_src = [
        "'self'",
        "'unsafe-inline'",
        "https://fonts.googleapis.com",
        "https://ka-f.fontawesome.com",
    ]
    font_src = [
        "'self'",
        "data:",
        "https://fonts.gstatic.com",
        "https://ka-f.fontawesome.com",
    ]
    img_src = [
        "'self'",
        "data:",
        "https://server.arcgisonline.com",
        "https://tiles.stadiamaps.com",
        "https://stamen-tiles.a.ssl.fastly.net",
        "https://tile.stamen.com",
    ]
    connect_src = [
        "'self'",
        "ws:",
        "wss:",
        "https://ka-f.fontawesome.com",
    ]

    if vite_dev_origin:
        script_src.append(vite_dev_origin)
        style_src.append(vite_dev_origin)
        connect_src.append(vite_dev_origin)

    directives = {
        "default-src": ["'self'"],
        "script-src": script_src,
        "style-src": style_src,
        "font-src": font_src,
        "img-src": img_src,
        "connect-src": connect_src,
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
        "frame-ancestors": ["'none'"],
    }
    return "; ".join(f"{name} {' '.join(values)}" for name, values in directives.items())


def configure_security(app: Flask, settings: Settings) -> None:
    app.config["SESSION_COOKIE_HTTPONLY"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
    app.config["SESSION_COOKIE_SECURE"] = settings.force_https

    app.jinja_env.globals["csp_nonce"] = get_csp_nonce

    @app.before_request
    def _security_before_request() -> Response | None:
        g.csp_nonce = secrets.token_urlsafe(16)
        if (
            settings.force_https
            and not app.testing
            and not request.is_secure
            and request.path != "/health"
        ):
            secure_url = request.url.replace("http://", "https://", 1)
            return redirect(secure_url, code=301)  # type: ignore[return-value]
        return None

    @app.after_request
    def _security_after_request(response: Response) -> Response:
        nonce = get_csp_nonce()
        response.headers.setdefault(
            "Content-Security-Policy",
            build_csp_header(nonce, vite_dev_origin=settings.vite_dev_server_url),
        )
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "geolocation=(), microphone=(), camera=()"
        )
        if settings.force_https:
            response.headers.setdefault(
                "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
            )
        return response
