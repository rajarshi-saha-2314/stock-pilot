"""Features for direct multi-horizon forecasting, shared by training and serving.

Each row is a pair (origin date, target date): "standing at the end of the origin day, how much will
sell on the target day?". Every sales-based feature uses data on or before the origin only.
"""

from collections.abc import Iterable

import numpy as np
import pandas as pd

MAX_HORIZON = 7
# The longest look-back of any feature, so serving knows how much history to load
LOOKBACK_DAYS = 28

FEATURES = [
    "item_id",
    "horizon",
    "day_of_week",
    "month",
    "mean_7",
    "mean_28",
    "same_weekday_1",
    "same_weekday_2",
]


def to_daily_table(history: pd.DataFrame) -> pd.DataFrame:
    """One row per calendar day, one column per item. A day without a record means no sales."""
    table = history.pivot(index="date", columns="item_id", values="qty_sold")
    every_day = pd.date_range(table.index.min(), table.index.max(), freq="D")
    return table.reindex(every_day).fillna(0).astype(float).sort_index(axis="columns")


def same_weekday_lag(horizon: int, weeks: int) -> int:
    """Days to go back from the target to the same weekday `weeks` ago.

    If that day is still after the origin, use the latest same weekday that is not.
    """
    weeks_to_reach_origin = -(-horizon // 7)  # ceiling division
    return 7 * max(weeks, weeks_to_reach_origin)


def build_features(
    history: pd.DataFrame,
    origins: pd.DatetimeIndex,
    horizons: Iterable[int] = range(1, MAX_HORIZON + 1),
) -> pd.DataFrame:
    daily = to_daily_table(history)
    item_ids = daily.columns.to_numpy()
    # Rolling windows end at the origin, so they cannot look ahead
    mean_7 = daily.rolling(7).mean().reindex(origins).to_numpy().ravel()
    mean_28 = daily.rolling(28).mean().reindex(origins).to_numpy().ravel()

    frames = []
    for horizon in horizons:
        targets = origins + pd.Timedelta(days=horizon)
        one_week_back = targets - pd.Timedelta(days=same_weekday_lag(horizon, weeks=1))
        two_weeks_back = targets - pd.Timedelta(days=same_weekday_lag(horizon, weeks=2))
        frames.append(
            pd.DataFrame(
                {
                    "origin_date": origins.repeat(len(item_ids)),
                    "target_date": targets.repeat(len(item_ids)),
                    "item_id": np.tile(item_ids, len(origins)),
                    "horizon": horizon,
                    "day_of_week": targets.day_of_week.to_numpy().repeat(len(item_ids)),
                    "month": targets.month.to_numpy().repeat(len(item_ids)),
                    "mean_7": mean_7,
                    "mean_28": mean_28,
                    "same_weekday_1": daily.reindex(one_week_back).to_numpy().ravel(),
                    "same_weekday_2": daily.reindex(two_weeks_back).to_numpy().ravel(),
                }
            )
        )
    return pd.concat(frames, ignore_index=True)


def build_labelled_rows(
    history: pd.DataFrame, first_target: pd.Timestamp, last_target: pd.Timestamp
) -> pd.DataFrame:
    """Features plus the actual sales ("actual") for every target day in the given range."""
    daily = to_daily_table(history)
    # An origin needs a full look-back window before it
    first_origin = max(
        daily.index.min() + pd.Timedelta(days=LOOKBACK_DAYS - 1),
        first_target - pd.Timedelta(days=MAX_HORIZON),
    )
    origins = pd.date_range(first_origin, last_target - pd.Timedelta(days=1), freq="D")
    rows = build_features(history, origins)
    rows = rows[rows["target_date"].between(first_target, last_target)]
    actual = daily.stack().rename("actual").rename_axis(["target_date", "item_id"])
    return rows.join(actual, on=["target_date", "item_id"], how="inner").reset_index(drop=True)
