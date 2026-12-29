from __future__ import annotations

import math
import random
from collections import Counter
from typing import Any

from amstramdam.datasets.types import (
    BoundingBoxArray,
    DatasetGeometry,
    JsonifiedDataset,
    JsonifiedPoint,
    PlaceRow,
)
from amstramdam.game.geo import Point, distance
from amstramdam.game.types import PlaceToGuess


def _parse_int(value: Any, default: int = 0) -> int:
    if value is None or value == "":
        return default
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return default


def _parse_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return None
    return parsed if math.isfinite(parsed) else None


class GameMap:
    """A single playable dataset + difficulty level."""

    def __init__(
        self,
        *,
        name: str,
        map_id: str,
        columns: tuple[str, ...],
        raw_rows: list[dict[str, Any]],
        col_place: str = "city",
        col_hint: str = "admin",
        col_lon: str = "lng",
        col_lat: str = "lat",
        col_group: str = "group",
        col_rank: str = "population",
        use_hint: bool = True,
        single_group: bool = False,
        harshness: float = 0.7,
        weights: list[float] | None = None,
        min_group: int = 0,
        max_group: int | None = None,
        tiles: str = "flat",
        borders: dict[str, Any] | None = None,
    ) -> None:
        self.name = name
        self.map_id = map_id
        self.columns = columns
        self.raw_rows = raw_rows
        self.converter = {
            "place": col_place,
            "hint": col_hint,
            "lon": col_lon,
            "lat": col_lat,
            "group": col_group,
            "rank": col_rank,
        }
        col_set = set(columns)
        self.use_hint = use_hint and col_hint in col_set
        self.single_group = single_group or col_group not in col_set

        places: list[PlaceRow] = []
        for row in raw_rows:
            lon = _parse_float(row.get(col_lon))
            lat = _parse_float(row.get(col_lat))
            if lon is None or lat is None:
                continue
            place_name = str(row.get(col_place, "")).strip()
            hint_val = str(row.get(col_hint, "")).strip() if self.use_hint else ""
            group_val = 0 if self.single_group else _parse_int(row.get(col_group), default=0)
            places.append(
                PlaceRow(place=place_name, hint=hint_val, lon=lon, lat=lat, group=group_val)
            )
        self.places: tuple[PlaceRow, ...] = tuple(places)

        self.counts: Counter[int] = Counter(row.group for row in self.places)
        self.min_group = min_group
        self.max_group = (
            max_group if max_group is not None else (max(self.counts.keys()) if self.counts else 0)
        )

        raw_weights = weights if weights is not None else [1.0] * max(len(self.counts), 1)
        self.weights: dict[int, float] = self._normalize_weights(raw_weights)
        self.harshness = harshness
        self.bbox: BoundingBoxArray = self._compute_bounding_box()
        self.char_dist: float = self._compute_characteristic_distance()
        self.tiles = tiles
        self.borders = borders

    def __len__(self) -> int:
        return len(self.places)

    @property
    def sampleable_count(self) -> int:
        return sum(
            count for group, count in self.counts.items() if self.weights.get(group, 0.0) > 0.0
        )

    @property
    def distance(self) -> float:
        return float(self.char_dist**self.harshness)

    def _normalize_weights(self, weights: list[float]) -> dict[int, float]:
        cropped = weights[self.min_group : self.max_group + 1]
        weighted = [
            (group, float(w) * self.counts.get(group, 0))
            for group, w in enumerate(cropped, start=self.min_group)
        ]
        total = sum(weight for _, weight in weighted)
        if total <= 0.0:
            return {}
        return {group: weight / total for group, weight in weighted if weight > 0.0}

    def _compute_bounding_box(self) -> BoundingBoxArray:
        if not self.places:
            return [[0.0, 0.0], [0.0, 0.0]]
        max_lat = max(p.lat for p in self.places)
        min_lat = min(p.lat for p in self.places)
        min_lon = min(p.lon for p in self.places)
        max_lon = max(p.lon for p in self.places)
        return [[max_lat, min_lon], [min_lat, max_lon]]

    def _compute_characteristic_distance(self) -> float:
        north_west, south_east = self.bbox
        p1 = Point.from_latlon(north_west[0], north_west[1])
        p2 = Point.from_latlon(south_east[0], south_east[1])
        return distance(p1, p2)

    def get_geometry(self, max_points: int = 400) -> DatasetGeometry:
        rows = list(self.places)
        if max_points > 0 and len(rows) > max_points:
            rows = random.sample(rows, max_points)
        points: list[JsonifiedPoint] = [
            {
                "coords": (p.lat, p.lon),
                "data": {"rank": p.group, "group": p.group},
            }
            for p in rows
        ]
        return {
            "dataset": self.name,
            "bbox": self.bbox,
            "points": points,
            "stats": {},
        }

    def jsonify_dataset(self) -> JsonifiedDataset:
        return {
            "dataset": self.name,
            "points": list(self.raw_rows),
            "bbox": self.bbox,
            "columns": list(self.columns),
            "converter": dict(self.converter),
        }

    def sample(self, k: int) -> list[PlaceToGuess]:
        """Weighted sample of up to `k` distinct places without replacement."""
        eligible: list[tuple[PlaceRow, float]] = []
        for place in self.places:
            if place.group < self.min_group or place.group > self.max_group:
                continue
            weight = self.weights.get(place.group, 0.0)
            if weight > 0.0:
                eligible.append((place, weight))

        if not eligible:
            raise ValueError(f"Dataset {self.map_id!r} has no sampleable points")

        count = min(k, len(eligible))
        # Efraimidis-Spirakis algorithm in log-space (exact weighted sampling without replacement).
        keyed = [
            (math.log(max(random.random(), 1e-300)) / weight, place) for place, weight in eligible
        ]
        keyed.sort(key=lambda pair: pair[0], reverse=True)
        chosen = [place for _, place in keyed[:count]]
        random.shuffle(chosen)
        return [((p.place, p.hint), Point(p.lon, p.lat)) for p in chosen]
