import numpy as np
import pandas as pd
import pytest

from app.features import FEATURES, build_features, build_labelled_rows, same_weekday_lag


def counting_history(days: int = 40) -> pd.DataFrame:
    """Item 1 sells 0, 1, 2, ... so every expected feature value is easy to work out."""
    dates = pd.date_range("2017-01-01", periods=days, freq="D")
    return pd.DataFrame({"date": dates, "item_id": 1, "qty_sold": range(days)})


def test_feature_values():
    origin = pd.Timestamp("2017-01-31")  # sold 30 units
    row = build_features(counting_history(), pd.DatetimeIndex([origin]), [3]).iloc[0]

    assert row["target_date"] == pd.Timestamp("2017-02-03")
    assert (row["day_of_week"], row["month"], row["horizon"]) == (4, 2, 3)
    assert row["mean_7"] == 27  # days 24..30
    assert row["mean_28"] == 16.5  # days 3..30
    assert row["same_weekday_1"] == 26  # 27 January
    assert row["same_weekday_2"] == 19  # 20 January


@pytest.mark.parametrize(
    ("horizon", "weeks", "lag"), [(1, 1, 7), (7, 1, 7), (7, 2, 14), (8, 1, 14), (15, 2, 21)]
)
def test_same_weekday_lag_never_lands_after_the_origin(horizon, weeks, lag):
    assert same_weekday_lag(horizon, weeks) == lag
    assert lag >= horizon


def test_features_ignore_everything_after_the_origin(history):
    origins = pd.DatetimeIndex([pd.Timestamp("2017-03-15")])
    tampered = history.copy()
    tampered.loc[tampered["date"] > origins[0], "qty_sold"] = 9999

    pd.testing.assert_frame_equal(
        build_features(history, origins), build_features(tampered, origins)
    )


def test_training_rows_never_use_data_after_their_origin(history):
    """Rebuild training rows from data cut off at their origin: the features must not change."""
    rows = build_labelled_rows(history, pd.Timestamp("2017-02-01"), pd.Timestamp("2017-03-31"))
    assert (rows["origin_date"] < rows["target_date"]).all()

    for origin, expected in rows.groupby("origin_date"):
        known_then = history[history["date"] <= origin]
        rebuilt = build_features(known_then, pd.DatetimeIndex([origin]))
        merged = expected.merge(rebuilt, on=["origin_date", "target_date", "item_id"])
        assert len(merged) == len(expected)
        for feature in set(FEATURES) - {"item_id"}:
            np.testing.assert_allclose(merged[f"{feature}_x"], merged[f"{feature}_y"])


def test_labels_are_the_sales_of_the_target_day():
    rows = build_labelled_rows(
        counting_history(), pd.Timestamp("2017-01-30"), pd.Timestamp("2017-02-02")
    )
    expected = (rows["target_date"] - pd.Timestamp("2017-01-01")).dt.days
    assert (rows["actual"] == expected).all()
    assert rows["target_date"].nunique() == 4
