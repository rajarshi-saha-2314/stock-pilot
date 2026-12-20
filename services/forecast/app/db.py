"""Read-only sales queries.

Only qty_sold is ever read. The table also stores the real demand, but a shopkeeper would not know
it, so the forecaster must not see it either.
"""

from collections.abc import Sequence
from datetime import date

import pandas as pd
from sqlalchemy import Column, Date, Engine, Integer, MetaData, String, Table, create_engine, select

metadata = MetaData()
sales_daily = Table(
    "sales_daily",
    metadata,
    Column("date", Date, primary_key=True),
    Column("item_id", Integer, primary_key=True),
    Column("qty_sold", Integer, nullable=False),
)
items = Table(
    "items",
    metadata,
    Column("id", Integer, primary_key=True),
    Column("category", String, nullable=False),
)


def make_engine(url: str) -> Engine:
    # pre_ping replaces connections that died while Postgres restarted
    return create_engine(url, pool_pre_ping=True)


def load_history(
    engine: Engine,
    until: date,
    since: date | None = None,
    item_ids: Sequence[int] | None = None,
) -> pd.DataFrame:
    """Units sold per day and item, up to and including `until`."""
    query = select(sales_daily).where(sales_daily.c.date <= until)
    if since is not None:
        query = query.where(sales_daily.c.date >= since)
    if item_ids is not None:
        query = query.where(sales_daily.c.item_id.in_(item_ids))
    with engine.connect() as connection:
        history = pd.read_sql(query, connection)
    history["date"] = pd.to_datetime(history["date"])
    return history


def load_categories(engine: Engine) -> dict[int, str]:
    with engine.connect() as connection:
        return {row.id: row.category for row in connection.execute(select(items))}
