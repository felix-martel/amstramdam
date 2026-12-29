from __future__ import annotations

import glob
import io
import json
import logging
from copy import deepcopy
from pathlib import Path
from typing import Any

from amstramdam.datasets.codes import read_codes
from amstramdam.datasets.game_map import GameMap
from amstramdam.datasets.loader import (
    DEFAULTS,
    load_json_file,
    merge_descriptor,
    resolve_descriptor,
)
from amstramdam.datasets.table import TableStore, apply_filters
from amstramdam.datasets.types import (
    DatasetGroup,
    DatasetInformation,
    FilteredDatasetGroup,
    PointChangeRecords,
)

logger = logging.getLogger(__name__)

MIN_MAP_POINTS = 10


class DatasetCatalog:
    """Loads dataset definitions from datasets.json and instantiates GameMap objects."""

    def __init__(
        self,
        datasets_path: str | Path = "datasets.json",
        codes_path: str | Path = "data/codes.txt",
    ) -> None:
        self.tables = TableStore()
        self._codes = read_codes(codes_path)
        self._borders_cache: dict[str, dict[str, Any]] = {}
        self.presets: dict[str, dict[str, Any]] = {}
        self.datasets: list[DatasetGroup] = self._load_catalog(datasets_path)
        self.flattened: dict[str, dict[str, Any]] = {
            item["map_id"]: {"group": group["group"], **item}
            for group in self.datasets
            for item in group["maps"]
        }

    def __len__(self) -> int:
        return len(self.flattened)

    def __contains__(self, map_id: str) -> bool:
        return map_id in self.flattened

    def load(self, map_id: str, level: int | None = None) -> GameMap:
        if map_id not in self.flattened:
            raise KeyError(f"Unknown dataset: {map_id!r}")
        return self._build_game_map(self.flattened[map_id], level)

    def _load_borders(
        self,
        filename: str | None,
        filter_key: str | None,
        filter_value: str | None,
    ) -> dict[str, Any] | None:
        if not filename:
            return None
        path = Path(filename)
        if not path.exists():
            logger.warning("Border file not found: %s", filename)
            return None
        if filename not in self._borders_cache:
            self._borders_cache[filename] = json.loads(path.read_text(encoding="utf-8"))
        geojson = self._borders_cache[filename]
        if filter_value is None or filter_key is None:
            return geojson
        for feature in geojson.get("features", []):
            if feature.get("properties", {}).get(filter_key) == filter_value:
                return dict(feature)
        return None

    def _build_game_map(self, map_params: dict[str, Any], level: int | None = None) -> GameMap:
        levels: list[dict[str, Any]] = map_params["levels"]
        if level is None:
            level = int(map_params.get("default_level", 0))
        if level < 0 or level >= len(levels):
            level = min(max(level, 0), len(levels) - 1)

        level_params = levels[level]
        datafile: str = map_params["file"]
        table = self.tables[datafile]
        filtered_rows = apply_filters(table.rows, table.columns, level_params.get("filters", []))

        borders = None
        if level_params.get("map_borders"):
            borders = self._load_borders(
                filename=level_params.get("map_borders_file"),
                filter_key=level_params.get("map_borders_filter_key"),
                filter_value=level_params.get("map_borders_filter_value"),
            )

        return GameMap(
            name=map_params["name"],
            map_id=map_params["map_id"],
            columns=table.columns,
            raw_rows=filtered_rows,
            col_place=level_params["col_place"],
            col_hint=level_params["col_hint"],
            col_lon=level_params["col_lon"],
            col_lat=level_params["col_lat"],
            col_group=level_params["col_group"],
            col_rank=level_params["col_rank"],
            use_hint=bool(level_params["use_hint"]),
            single_group=bool(level_params["single_group"]),
            harshness=float(level_params.get("harshness", 0.7)),
            weights=level_params.get("weights"),
            min_group=int(level_params.get("min_group", 0)),
            max_group=level_params.get("max_group"),
            tiles=str(level_params.get("tiles", "flat")),
            borders=borders,
        )

    def _load_catalog(self, path: str | Path) -> list[DatasetGroup]:
        raw_catalog = load_json_file(path)
        presets = {k: self._preprocess(deepcopy(v)) for k, v in raw_catalog["presets"].items()}
        presets["default"] = merge_descriptor(presets["default"], DEFAULTS)
        self.presets = presets

        groups: list[DatasetGroup] = []
        for raw_group in raw_catalog["datasets"]:
            group_name: str | None = raw_group.get("group")
            maps: list[dict[str, Any]] = []
            for raw_map in raw_group.get("maps", []):
                expanded = self._process_entry(raw_map)
                expanded.sort(key=lambda m: str(m["name"]))
                maps.extend(expanded)
            groups.append({"group": group_name, "maps": maps})
        return groups

    def _preprocess(self, map_descr: dict[str, Any]) -> dict[str, Any]:
        if map_descr.get("single_group") is True:
            map_descr["weights*"] = [[1]]
            map_descr["label*"] = ["Normal"]
        return map_descr

    def _process_entry(self, map_descr: dict[str, Any]) -> list[dict[str, Any]]:
        raw_maps = self._expand_entry(map_descr)
        resolved_maps: list[dict[str, Any]] = []
        for raw_map in raw_maps:
            prepared = self._preprocess(raw_map)
            merged = resolve_descriptor(prepared, self.presets)
            validated = self._validate_levels(merged)
            if validated is not None:
                resolved_maps.append(validated)
        return resolved_maps

    def _validate_levels(self, map_descr: dict[str, Any]) -> dict[str, Any] | None:
        levels: list[dict[str, Any]] = map_descr["levels"]
        valid_levels: list[dict[str, Any]] = []
        possible_levels: list[int] = []

        for idx, level in enumerate(levels):
            gm = self._build_game_map(map_descr, idx)
            if len(gm) >= MIN_MAP_POINTS:
                possible_levels.append(idx)
            if gm.sampleable_count >= MIN_MAP_POINTS:
                valid_levels.append(level)

        if not valid_levels:
            if possible_levels:
                logger.debug("Switching map %r to single_group mode", map_descr["name"])
                map_descr["single_group"] = True
                fallback_level = dict(levels[possible_levels[0]])
                fallback_level["single_group"] = True
                fallback_level["weights"] = [1]
                valid_levels = [fallback_level]
            else:
                logger.debug(
                    "Dropping map %r: fewer than %d points", map_descr["name"], MIN_MAP_POINTS
                )
                return None

        map_descr["levels"] = valid_levels
        if int(map_descr.get("default_level", 0)) >= len(valid_levels):
            map_descr["default_level"] = len(valid_levels) - 1
        return map_descr

    def _generate_countries(self, base_file: str, column: str, preset: str) -> list[dict[str, Any]]:
        table = self.tables[base_file]
        return [
            {
                "name": self._codes.get(code, code),
                "map_id": code,
                "preset": preset,
                "file": base_file,
                "filters": [{"column": column, "values": code}],
            }
            for code in table.unique_values(column)
        ]

    def _expand_entry(self, entry: dict[str, Any]) -> list[dict[str, Any]]:
        entry = deepcopy(entry)
        if entry.get("method") == "generate_countries":
            args = entry.get("args", {})
            return self._generate_countries(**args)

        to_process: list[tuple[str, dict[str, Any]]]
        if "spec_file" in entry:
            pattern = str(entry.pop("spec_file"))
            prefix, suffix = pattern.split("*") if "*" in pattern else ("", "")
            to_process = [
                (fn, {**entry, **load_json_file(fn)}) for fn in sorted(glob.glob(pattern))
            ]
        elif "file" in entry and "*" in str(entry["file"]):
            pattern = str(entry["file"])
            prefix, suffix = pattern.split("*")
            to_process = [(fn, {**entry, "file": fn}) for fn in sorted(glob.glob(pattern))]
        else:
            return [entry]

        expanded: list[dict[str, Any]] = []
        for fn, params in to_process:
            code = fn[len(prefix) : len(fn) - len(suffix)] if suffix else fn[len(prefix) :]
            display_name = self._codes.get(code, code)
            resolved: dict[str, Any] = {}
            for key, value in params.items():
                if isinstance(value, str):
                    resolved[key] = value.replace("<id>", code).replace("<name>", display_name)
                else:
                    resolved[key] = value
            expanded.append(resolved)
        return expanded

    def get_dataset_information(self, map_descr: dict[str, Any]) -> DatasetInformation:
        return {
            "map_id": map_descr["map_id"],
            "name": map_descr["name"],
            "default_level": int(map_descr["default_level"]),
            "levels": [
                {"index": idx, "name": str(level["label"])}
                for idx, level in enumerate(map_descr["levels"])
            ],
        }

    def get_datasets(
        self, *, full: bool = False
    ) -> list[DatasetGroup] | list[FilteredDatasetGroup]:
        if full:
            return self.datasets
        return [
            FilteredDatasetGroup(
                group=group["group"],
                maps=[self.get_dataset_information(m) for m in group["maps"]],
            )
            for group in self.datasets
        ]

    def export_edited_csv(self, map_id: str, changes: PointChangeRecords) -> tuple[io.BytesIO, str]:
        if map_id not in self.flattened:
            raise KeyError(f"Unknown dataset: {map_id!r}")
        filename = self.flattened[map_id].get("file")
        if not filename:
            raise ValueError(f"Dataset {map_id!r} has no backing CSV file")
        csv_text = self.tables.edit_to_csv(
            filename,
            created=changes.get("create", []),
            updated=changes.get("update", {}),
        )
        return io.BytesIO(csv_text.encode("utf-8")), f"{map_id}_edited.csv"
