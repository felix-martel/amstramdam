from __future__ import annotations

import pytest

from amstramdam import AppRuntime, create_app
from amstramdam.datasets.catalog import DatasetCatalog
from amstramdam.settings import Settings


@pytest.fixture(scope="session")
def catalog() -> DatasetCatalog:
    return DatasetCatalog("datasets.json", "data/codes.txt")


@pytest.fixture
def runtime(catalog: DatasetCatalog) -> AppRuntime:
    settings = Settings(
        debug=False,
        async_mode="threading",
        force_https=False,
        editor_access_key="secret-read",
        editor_commit_key="secret-write",
    )
    rt = create_app(settings, catalog=catalog)
    rt.app.config["TESTING"] = True
    return rt


@pytest.fixture
def client(runtime: AppRuntime):
    return runtime.app.test_client()
