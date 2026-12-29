from __future__ import annotations

import csv
import io

import pytest

from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.datasets.table import apply_filters


def test_catalog_loads_all_levels_and_samples(catalog: DatasetCatalog) -> None:
    groups = catalog.get_datasets(full=False)
    assert len(groups) > 0
    assert len(catalog) > 100

    for map_id in ("world_capitals", "world", "france", "paris_subway", "lyon_subway"):
        assert map_id in catalog
        gm = catalog.load(map_id)
        places = gm.sample(10)
        assert len(places) == 10
        assert len({p[0] for p in places}) == 10


def test_borders_loaded_only_when_configured(catalog: DatasetCatalog) -> None:
    bretagne = catalog.load("fr_region_bretagne")
    assert bretagne.borders is not None
    assert bretagne.borders["properties"]["code"] == "53"

    world = catalog.load("world")
    assert world.borders is None


def test_sample_clamps_to_available_points(catalog: DatasetCatalog) -> None:
    gm = catalog.load("paris_subway", level=0)
    sampled = gm.sample(10_000)
    assert len(sampled) == gm.sampleable_count


def test_apply_filters_eq_and_isin() -> None:
    rows = [
        {"city": "Paris", "iso2": "FR"},
        {"city": "Lyon", "iso2": "FR"},
        {"city": "Berlin", "iso2": "DE"},
        {"city": "Rome", "iso2": "IT"},
    ]
    cols = ("city", "iso2")

    assert len(apply_filters(rows, cols, [{"column": "iso2", "values": "FR"}])) == 2
    assert len(apply_filters(rows, cols, [{"column": "iso2", "values": ["FR", "IT"]}])) == 3

    with pytest.raises(ValueError, match="Unknown filter column"):
        apply_filters(rows, cols, [{"column": "missing", "values": "FR"}])


def test_export_edited_csv_updates_and_creates_rows(catalog: DatasetCatalog) -> None:
    buf, filename = catalog.export_edited_csv(
        "paris_subway",
        {
            "update": {"0": {"place": "Gare du Nord Updated"}},
            "create": [
                {
                    "place": "Station Test",
                    "lon": "2.35",
                    "lat": "48.86",
                    "ligne": "1",
                    "group": "0",
                }
            ],
        },
    )
    assert filename == "paris_subway_edited.csv"
    rows = list(csv.DictReader(io.StringIO(buf.getvalue().decode("utf-8"))))
    assert rows[0]["place"] == "Gare du Nord Updated"
    assert rows[-1]["place"] == "Station Test"
    assert "pid" not in rows[0]
