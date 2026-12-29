from __future__ import annotations

import json
from copy import deepcopy
from pathlib import Path
from typing import Any

SYMBOL = "*"
PROTECTED = frozenset({"file", "name", "map_id", "default_level", "preset"})
DEFAULTS: dict[str, Any] = {
    "col_group": "group",
    "col_hint": "admin",
    "col_lat": "lat",
    "col_lon": "lng",
    "col_place": "city",
    "col_rank": "population",
    "default_level": 0,
    "file": "data/places.world.csv",
    "filters": [],
    "harshness": 0.7,
    "levels": [
        {"label": "Facile", "weights": [1]},
        {"label": "Moyen", "weights": [1, 1]},
        {"label": "Difficile", "weights": [1, 1, 0.5]},
    ],
    "single_group": False,
    "use_hint": True,
    "tiles": "flat",
    "map_borders": False,
    "map_borders_file": None,
    "map_borders_filter_key": None,
    "map_borders_filter_value": None,
}


def load_json_file(path: str | Path) -> dict[str, Any]:
    with Path(path).open("r", encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    return data


def _has_levels(descr: dict[str, Any]) -> bool:
    return any(k.endswith(SYMBOL) for k in descr) or "levels" in descr


def _count_levels(descr: dict[str, Any]) -> int:
    name = descr.get("name", "<unknown>")
    starred_lengths = {len(values) for key, values in descr.items() if key.endswith(SYMBOL)}
    if not starred_lengths:
        n_starred = -1
    elif len(starred_lengths) != 1:
        raise ValueError(f"Length mismatch ({starred_lengths}) in map {name}")
    else:
        n_starred = next(iter(starred_lengths))

    n_explicit = len(descr.get("levels", []))
    if n_starred <= 0 and n_explicit <= 0:
        return -1
    if n_starred > 0 and n_explicit > 0 and n_starred != n_explicit:
        raise ValueError(f"Level length mismatch in map {name}")
    return max(n_starred, n_explicit)


def _distribute_starred(descr: dict[str, Any], n_levels: int) -> list[dict[str, Any]]:
    keys = [key for key in descr if key.endswith(SYMBOL)]
    levels: list[dict[str, Any]] = [{} for _ in range(n_levels)]
    for key in keys:
        base_key = key[: -len(SYMBOL)]
        for idx, value in enumerate(descr.pop(key)):
            levels[idx][base_key] = value
    return levels


def _distribute_explicit(descr: dict[str, Any], n_levels: int) -> list[dict[str, Any]]:
    if "levels" not in descr:
        return [{} for _ in range(n_levels)]
    return [level if level is not None else {} for level in descr["levels"]]


def _base_descr(descr: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in descr.items() if k != "levels"}


def _distributable_descr(descr: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in descr.items() if k != "levels" and k not in PROTECTED}


def distribute(descr: dict[str, Any]) -> dict[str, Any]:
    descr = deepcopy(descr)
    n_levels = _count_levels(descr)
    if n_levels == -1:
        return descr

    levels_starred = _distribute_starred(descr, n_levels)
    levels_explicit = _distribute_explicit(descr, n_levels)
    base = _distributable_descr(descr)
    merged_levels = [
        {**base, **lvl_a, **lvl_b}
        for lvl_a, lvl_b in zip(levels_starred, levels_explicit, strict=True)
    ]
    distributed = {k: v for k, v in descr.items() if k != "levels"}
    distributed["levels"] = merged_levels
    return distributed


def merge_descriptor(descr: dict[str, Any], default: dict[str, Any]) -> dict[str, Any]:
    distributed_default = distribute(default)
    if not _has_levels(descr):
        common = _distributable_descr(descr)
        return {
            **_base_descr(distributed_default),
            **_base_descr(descr),
            "levels": [{**level, **common} for level in distributed_default["levels"]],
        }

    distributed_descr = distribute(descr)
    base = {**_base_descr(distributed_default), **_base_descr(distributed_descr)}
    common = _distributable_descr(base)
    levels: list[dict[str, Any]] = distributed_descr["levels"]
    default_levels: list[dict[str, Any]] = distributed_default["levels"]
    if len(levels) != len(default_levels):
        default_levels = [{} for _ in range(len(levels))]

    base["levels"] = [
        {**default_level, **common, **level}
        for default_level, level in zip(default_levels, levels, strict=True)
    ]
    return base


def resolve_descriptor(descr: dict[str, Any], presets: dict[str, dict[str, Any]]) -> dict[str, Any]:
    working = deepcopy(descr)
    preset_name = working.pop("preset", None)
    preset = presets.get(preset_name, {}) if isinstance(preset_name, str) else {}
    preset_processed = merge_descriptor(preset, presets["default"])
    return merge_descriptor(working, preset_processed)
