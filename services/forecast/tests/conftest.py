from collections.abc import Iterator
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from app.config import Settings
from app.db import make_engine, metadata
from app.features import build_labelled_rows
from app.main import create_app
from app.model import ModelBundle, train_lightgbm
from app.model_store import save_bundle

FIXTURE = Path(__file__).parent / "fixtures" / "sales.csv"


@pytest.fixture(scope="session")
def history() -> pd.DataFrame:
    return pd.read_csv(FIXTURE, parse_dates=["date"])


@pytest.fixture(scope="session")
def model_path(history: pd.DataFrame, tmp_path_factory: pytest.TempPathFactory) -> Path:
    rows = build_labelled_rows(history, history["date"].min(), pd.Timestamp("2017-06-30"))
    path = tmp_path_factory.mktemp("model") / "model.joblib"
    save_bundle(ModelBundle(train_lightgbm(rows, 50), "test-model", "2017-06-30"), path)
    return path


@pytest.fixture
def engine(history: pd.DataFrame, tmp_path: Path) -> Iterator[Engine]:
    """SQLite with the same tables, so the real SQL runs without a Postgres server."""
    engine = make_engine(f"sqlite:///{(tmp_path / 'test.db').as_posix()}")
    metadata.create_all(engine)
    history.assign(date=history["date"].dt.date).to_sql(
        "sales_daily", engine, if_exists="append", index=False
    )
    yield engine
    engine.dispose()


@pytest.fixture
def client(engine: Engine, model_path: Path) -> Iterator[TestClient]:
    settings = Settings(
        _env_file=None,
        database_url=engine.url.render_as_string(),
        model_source="local",
        model_path=model_path,
    )
    with TestClient(create_app(settings)) as client:
        yield client
