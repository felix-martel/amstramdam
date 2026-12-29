from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import dataclass

import geopy.distance as geod

from amstramdam.game.types import Coordinates, CoordinatesTuple


@dataclass(frozen=True, slots=True)
class Point:
    """Geographic point represented as (lon, lat) in degrees."""

    lon: float
    lat: float

    def __getitem__(self, index: int) -> float:
        if index == 0:
            return self.lon
        if index == 1:
            return self.lat
        raise IndexError(f"Point index must be 0 or 1, got {index}")

    def __iter__(self) -> Iterator[float]:
        yield self.lon
        yield self.lat

    def to_json(self) -> Coordinates:
        return {"lon": self.lon, "lat": self.lat}

    @classmethod
    def from_latlon(cls, lat: float, lon: float) -> Point:
        return cls(lon=lon, lat=lat)

    @property
    def lonlat(self) -> CoordinatesTuple:
        return (self.lon, self.lat)

    @property
    def latlon(self) -> CoordinatesTuple:
        return (self.lat, self.lon)


PointLike = CoordinatesTuple | Point


def normalize_coordinates(lon: float, lat: float) -> CoordinatesTuple:
    """Validate finite coordinates and wrap longitude into [-180, 180]."""
    if not (math.isfinite(lon) and math.isfinite(lat)):
        raise ValueError(f"Coordinates must be finite numbers, got ({lon!r}, {lat!r})")
    if lat < -90.0 or lat > 90.0:
        raise ValueError(f"Latitude must be in [-90, 90], got {lat!r}")
    # Leaflet can emit unwrapped longitudes when panning across the antimeridian.
    wrapped_lon = ((lon + 180.0) % 360.0) - 180.0
    return (wrapped_lon, lat)


def distance(point_a: PointLike, point_b: PointLike) -> float:
    """Geodesic distance in kilometers between two (lon, lat) points."""
    p1 = geod.lonlat(*point_a)
    p2 = geod.lonlat(*point_b)
    return float(geod.geodesic(p1, p2).km)
