"""FastAPI entry point for the forecast service."""

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import date, timedelta
from typing import Annotated, Literal

import pandas as pd
from fastapi import FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.config import Settings
from app.db import load_history, make_engine
from app.features import LOOKBACK_DAYS, MAX_HORIZON, build_features
from app.model import predict
from app.model_store import load_bundle

logger = logging.getLogger("stockpilot.forecast")


class ForecastRequest(BaseModel):
    item_ids: Annotated[list[int], Field(min_length=1, max_length=50)]
    as_of_date: date
    horizon_days: Annotated[int, Field(ge=1, le=MAX_HORIZON)] = MAX_HORIZON


class DailyForecast(BaseModel):
    date: date
    qty: float


class ItemForecast(BaseModel):
    item_id: int
    daily: list[DailyForecast]
    total: float


class ForecastResponse(BaseModel):
    model_version: str
    as_of_date: date
    forecasts: list[ItemForecast]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    model_loaded: bool
    model_version: str | None
    database: Literal["ok", "unreachable"]


def create_app(settings: Settings) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.engine = make_engine(settings.sqlalchemy_url)
        try:
            app.state.model = load_bundle(settings)
        except Exception:
            # Keep running, so /health can report what is wrong instead of a crash loop
            logger.exception("Could not load the model")
            app.state.model = None
        yield
        app.state.engine.dispose()

    app = FastAPI(title="StockPilot forecast service", lifespan=lifespan)

    @app.get("/health")
    def health(request: Request, response: Response) -> HealthResponse:
        model = request.app.state.model
        try:
            with request.app.state.engine.connect() as connection:
                connection.execute(text("select 1"))
            database = "ok"
        except SQLAlchemyError:
            database = "unreachable"
        healthy = model is not None and database == "ok"
        response.status_code = 200 if healthy else 503
        return HealthResponse(
            status="ok" if healthy else "degraded",
            model_loaded=model is not None,
            model_version=model.version if model else None,
            database=database,
        )

    @app.post("/forecast")
    def forecast(body: ForecastRequest, request: Request) -> ForecastResponse:
        model = request.app.state.model
        if model is None:
            raise HTTPException(503, "The model is not loaded")

        # No peeking into the future: the query stops at as_of_date
        history = load_history(
            request.app.state.engine,
            until=body.as_of_date,
            since=body.as_of_date - timedelta(days=LOOKBACK_DAYS - 1),
            item_ids=body.item_ids,
        )
        as_of = pd.Timestamp(body.as_of_date)
        if history.empty or history["date"].max() < as_of:
            raise HTTPException(422, f"Sales for {body.as_of_date} are not recorded yet")
        unknown = sorted(set(body.item_ids) - set(history["item_id"]))
        if unknown:
            raise HTTPException(404, f"No sales history for items {unknown}")

        rows = build_features(history, pd.DatetimeIndex([as_of]), range(1, body.horizon_days + 1))
        rows["qty"] = predict(model.booster, rows).round(2)
        return ForecastResponse(
            model_version=model.version,
            as_of_date=body.as_of_date,
            forecasts=[
                ItemForecast(
                    item_id=item_id,
                    daily=[
                        DailyForecast(date=row.target_date.date(), qty=row.qty)
                        for row in item_rows.itertuples()
                    ],
                    total=round(float(item_rows["qty"].sum()), 2),
                )
                for item_id, item_rows in rows.groupby("item_id")
            ],
        )

    return app


app = create_app(Settings())
