"""Production WSGI entrypoint for Gunicorn with gevent-websocket."""

from __future__ import annotations

from gevent import monkey

monkey.patch_all()

from amstramdam import create_app  # noqa: E402

runtime = create_app()
app = runtime.app
socketio = runtime.socketio
