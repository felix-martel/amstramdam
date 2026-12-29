from __future__ import annotations

from html.parser import HTMLParser
from typing import Any

from flask import Flask
from flask.testing import FlaskClient
from flask_socketio import SocketIO, SocketIOTestClient


class _TitleParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._in_title = False
        self.title: str = ""

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "title":
            self._in_title = True

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data


def extract_title(data: bytes) -> str:
    parser = _TitleParser()
    parser.feed(data.decode("utf-8"))
    return parser.title.strip()


def connect_socketio(socketio: SocketIO, app: Flask, client: FlaskClient) -> SocketIOTestClient:
    return socketio.test_client(app, flask_test_client=client)


def parse_events(received_events: list[dict[str, Any]]) -> dict[str, Any]:
    parsed: dict[str, Any] = {}
    for event in received_events:
        name = event["name"]
        args = event.get("args", [])
        parsed[name] = args[0] if args else {}
    return parsed
