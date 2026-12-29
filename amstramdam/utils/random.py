from __future__ import annotations

import secrets
import string

CHARS = string.digits + string.ascii_lowercase + string.ascii_uppercase


def generate_random_identifier(length: int) -> str:
    """Generate a cryptographically random alphanumeric identifier."""
    return "".join(secrets.choice(CHARS) for _ in range(length))
