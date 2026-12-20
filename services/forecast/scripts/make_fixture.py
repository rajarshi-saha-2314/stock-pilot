"""Generate synthetic sales for tests and CI. No Kaggle data may enter the repo.

Each item has a base level, a weekly pattern, a yearly wave and random noise.
"""

from pathlib import Path

import numpy as np
import pandas as pd

FIXTURE_PATH = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "sales.csv"
WEEKDAY_FACTOR = np.array([0.8, 0.9, 0.95, 1.0, 1.1, 1.25, 1.3])  # Monday to Sunday


def make_sales(start: str = "2016-01-01", days: int = 640, items: int = 6) -> pd.DataFrame:
    rng = np.random.default_rng(seed=7)
    dates = pd.date_range(start, periods=days, freq="D")
    yearly_wave = 1 + 0.2 * np.sin(2 * np.pi * dates.day_of_year.to_numpy() / 365)
    frames = []
    for item_id in range(1, items + 1):
        expected = 5 * item_id * WEEKDAY_FACTOR[dates.day_of_week] * yearly_wave
        frames.append(
            pd.DataFrame({"date": dates, "item_id": item_id, "qty_sold": rng.poisson(expected)})
        )
    return pd.concat(frames, ignore_index=True)


if __name__ == "__main__":
    FIXTURE_PATH.parent.mkdir(parents=True, exist_ok=True)
    make_sales().to_csv(FIXTURE_PATH, index=False, lineterminator="\n")
    print(f"Wrote {FIXTURE_PATH}")
