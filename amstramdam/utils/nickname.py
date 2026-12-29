from __future__ import annotations

from typing import TypeGuard

from amstramdam.game.types import Pseudo

MAX_LEN = 20


def is_valid(name: object) -> TypeGuard[str]:
    """Return True if the candidate nickname is a non-empty string after stripping."""
    return isinstance(name, str) and len(name.strip()) > 0


def clean(name: str) -> Pseudo:
    """Normalize a candidate nickname so it meets length and whitespace constraints."""
    cleaned = " ".join(name.strip().split())
    if len(cleaned) > MAX_LEN + 3:
        cleaned = cleaned[:MAX_LEN] + "..."
    return Pseudo(cleaned)
