from __future__ import annotations

import logging
from pathlib import Path

logger = logging.getLogger(__name__)


def read_codes(
    filename: str | Path,
    sep: str = "\t",
    comment: str = "#",
    strict: bool = False,
) -> dict[str, str]:
    """Load a code -> display name mapping from a delimited text file."""
    codes: dict[str, str] = {}
    with Path(filename).open("r", encoding="utf-8") as fh:
        for line_no, line in enumerate(fh, start=1):
            stripped = line.rstrip("\r\n")
            if not stripped or stripped.startswith(comment):
                continue
            parts = stripped.split(sep)
            if len(parts) != 2:
                logger.warning("Skipping malformed code entry at %s:%d", filename, line_no)
                if strict:
                    raise ValueError(f"Malformed line {line_no} in {filename}: {stripped!r}")
                continue
            name, code = parts
            codes[code] = name
    return codes
