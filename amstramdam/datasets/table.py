from __future__ import annotations

import csv
import io
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from amstramdam.datasets.types import FilterSpec


@dataclass(frozen=True)
class CsvTable:
    """Lightweight in-memory representation of a CSV dataset."""

    columns: tuple[str, ...]
    rows: tuple[dict[str, Any], ...]

    def __len__(self) -> int:
        return len(self.rows)

    def unique_values(self, column: str) -> list[str]:
        seen: dict[str, None] = {}
        for row in self.rows:
            val = row.get(column, "")
            if val != "":
                seen[str(val)] = None
        return list(seen.keys())


def apply_filters(
    rows: Iterable[dict[str, Any]],
    columns: tuple[str, ...],
    filters: Iterable[FilterSpec],
) -> list[dict[str, Any]]:
    filter_list = list(filters)
    if not filter_list:
        return list(rows)

    col_set = set(columns)
    compiled: list[tuple[str, str, Any]] = []
    for flt in filter_list:
        col = flt["column"]
        if col not in col_set:
            raise ValueError(f"Unknown filter column {col!r}; valid columns: {columns}")
        values = flt.get("values")
        method = flt.get("method")
        if method is None:
            method = "isin" if isinstance(values, (list, tuple, set)) else "eq"
        if method == "isin":
            if not isinstance(values, (list, tuple, set)):
                raise ValueError(
                    f"'isin' filter requires a collection, got {type(values).__name__}"
                )
            compiled.append((col, "isin", {str(v) for v in values}))
        elif method == "eq":
            compiled.append((col, "eq", str(values)))
        else:
            raise ValueError(f"Unsupported filter method: {method!r}")

    matched: list[dict[str, Any]] = []
    for row in rows:
        keep = True
        for col, method, target in compiled:
            cell = str(row.get(col, ""))
            if method == "isin":
                if cell not in target:
                    keep = False
                    break
            elif cell != target:
                keep = False
                break
        if keep:
            matched.append(row)
    return matched


class TableStore:
    """Loads and caches CSV files as CsvTable instances."""

    def __init__(self, persistent: set[str] | None = None) -> None:
        self._persistent: set[str] = (
            set(persistent) if persistent is not None else {"data/places.world.csv"}
        )
        self._cache: dict[str, CsvTable] = {}

    def load(self, filename: str | Path, *, persist: bool = False) -> CsvTable:
        key = str(filename)
        if key in self._cache and not persist:
            return self._cache[key]

        path = Path(filename)
        with path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            raw_fields = list(reader.fieldnames or [])
            # Drop unnamed pandas index column if present.
            has_empty_index = bool(raw_fields and raw_fields[0] == "")
            fields = [f for f in raw_fields if f != ""]
            has_pid = "pid" in fields
            if not has_pid:
                fields.append("pid")

            rows: list[dict[str, Any]] = []
            for idx, raw_row in enumerate(reader):
                row: dict[str, Any] = {}
                for field in fields:
                    if field == "pid" and not has_pid:
                        row["pid"] = idx
                    else:
                        val = raw_row.get(field)
                        row[field] = "" if val is None else val
                if has_empty_index and None in raw_row:
                    # Ignore extra unnamed overflow columns gracefully.
                    pass
                rows.append(row)

        table = CsvTable(columns=tuple(fields), rows=tuple(rows))
        if persist:
            self._persistent.add(key)
        if key in self._persistent:
            self._cache[key] = table
        return table

    def __getitem__(self, filename: str | Path) -> CsvTable:
        key = str(filename)
        if key in self._cache:
            return self._cache[key]
        return self.load(filename)

    def edit_to_csv(
        self,
        filename: str | Path,
        created: Iterable[dict[str, Any]],
        updated: dict[str, dict[str, Any]],
    ) -> str:
        """Apply point creations and updates and serialize the edited table to CSV."""
        table = self.load(filename)
        export_columns = [c for c in table.columns if c != "pid"]
        rows_by_pid: dict[int, dict[str, Any]] = {}
        order: list[int] = []

        for row in table.rows:
            pid = int(row["pid"])
            rows_by_pid[pid] = dict(row)
            order.append(pid)

        for pid_str, changes in updated.items():
            pid = int(pid_str)
            if pid not in rows_by_pid:
                continue
            for col, value in changes.items():
                if col in export_columns:
                    rows_by_pid[pid][col] = value

        for item in created:
            pid = int(item.get("pid", (max(order) + 1) if order else 0))
            new_row = {col: item.get(col, "") for col in export_columns}
            new_row["pid"] = pid
            if pid not in rows_by_pid:
                order.append(pid)
            rows_by_pid[pid] = new_row

        buf = io.StringIO()
        writer = csv.DictWriter(buf, fieldnames=export_columns, extrasaction="ignore")
        writer.writeheader()
        for pid in order:
            writer.writerow(rows_by_pid[pid])
        return buf.getvalue()
