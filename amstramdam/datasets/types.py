from __future__ import annotations

from dataclasses import dataclass
from typing import Any, TypedDict


class FilterSpec(TypedDict, total=False):
    column: str
    method: str
    values: Any


class PointChangeRecords(TypedDict, total=False):
    create: list[dict[str, Any]]
    update: dict[str, dict[str, Any]]
    output: str
    auth: str


class LevelDescription(TypedDict):
    index: int
    name: str


class DatasetInformation(TypedDict):
    map_id: str
    name: str
    default_level: int
    levels: list[LevelDescription]


class DatasetGroup(TypedDict):
    group: str | None
    maps: list[dict[str, Any]]


class FilteredDatasetGroup(TypedDict):
    group: str | None
    maps: list[DatasetInformation]


BoundingBoxArray = list[list[float]]


class PointData(TypedDict):
    rank: int
    group: int


class JsonifiedPoint(TypedDict):
    coords: tuple[float, float]
    data: PointData


class DatasetGeometry(TypedDict):
    dataset: str
    bbox: BoundingBoxArray
    points: list[JsonifiedPoint]
    stats: dict[str, Any]


class JsonifiedDataset(TypedDict):
    dataset: str
    points: list[dict[str, Any]]
    bbox: BoundingBoxArray
    columns: list[str]
    converter: dict[str, str]


@dataclass(frozen=True, slots=True)
class PlaceRow:
    place: str
    hint: str
    lon: float
    lat: float
    group: int
