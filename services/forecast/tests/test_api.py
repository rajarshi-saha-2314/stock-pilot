from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from app.config import Settings
from app.db import sales_daily
from app.main import create_app

AS_OF = date(2017, 7, 15)


def ask(client: TestClient, **changes):
    body = {"item_ids": [1, 2, 3], "as_of_date": str(AS_OF), "horizon_days": 7}
    return client.post("/forecast", json=body | changes)


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "model_loaded": True,
        "model_version": "test-model",
        "database": "ok",
    }


def test_health_reports_a_missing_model(engine, tmp_path):
    settings = Settings(
        _env_file=None,
        database_url=engine.url.render_as_string(),
        model_source="local",
        model_path=tmp_path / "missing.joblib",
    )
    with TestClient(create_app(settings)) as client:
        assert client.get("/health").status_code == 503
        assert client.get("/health").json()["model_loaded"] is False
        assert ask(client).status_code == 503


def test_forecast_contract(client):
    response = ask(client)
    assert response.status_code == 200
    body = response.json()
    assert body["model_version"] == "test-model"
    assert [f["item_id"] for f in body["forecasts"]] == [1, 2, 3]
    for item in body["forecasts"]:
        assert [d["date"] for d in item["daily"]] == [f"2017-07-{day}" for day in range(16, 23)]
        assert all(d["qty"] >= 0 for d in item["daily"])
        assert item["total"] == pytest.approx(sum(d["qty"] for d in item["daily"]), abs=0.01)


def test_changing_the_future_does_not_change_the_forecast(client, engine):
    before = ask(client).json()
    with engine.begin() as connection:
        changed = connection.execute(
            update(sales_daily).where(sales_daily.c.date > AS_OF).values(qty_sold=9999)
        )
        assert changed.rowcount > 0
    assert ask(client).json() == before


def test_changing_the_past_does_change_the_forecast(client, engine):
    """Guards the test above: it would also pass if sales were ignored altogether."""
    before = ask(client).json()
    with engine.begin() as connection:
        connection.execute(
            update(sales_daily).where(sales_daily.c.date <= AS_OF).values(qty_sold=0)
        )
    assert ask(client).json() != before


def test_predictions_are_not_negative_even_without_recent_sales(client, engine):
    with engine.begin() as connection:
        connection.execute(update(sales_daily).values(qty_sold=0))
    forecasts = ask(client).json()["forecasts"]
    assert all(d["qty"] >= 0 for item in forecasts for d in item["daily"])


def test_horizon_can_be_shorter(client):
    assert len(ask(client, horizon_days=2).json()["forecasts"][0]["daily"]) == 2


@pytest.mark.parametrize(
    "changes",
    [{"item_ids": []}, {"item_ids": list(range(51))}, {"horizon_days": 8}, {"horizon_days": 0}],
)
def test_invalid_requests_are_rejected(client, changes):
    assert ask(client, **changes).status_code == 422


def test_unknown_items_are_reported(client):
    response = ask(client, item_ids=[1, 999])
    assert response.status_code == 404
    assert "999" in response.json()["detail"]


def test_a_day_without_recorded_sales_is_refused(client):
    assert ask(client, as_of_date="2017-10-10").status_code == 422
