"""Naive forecasts. A trained model is only worth its complexity if it beats these.

They read the same feature table as LightGBM, so every model is scored on identical rows.
"""

import numpy as np
import pandas as pd


def moving_average(features: pd.DataFrame) -> np.ndarray:
    """Every coming day sells as much as the average of the last 7 days."""
    return features["mean_7"].to_numpy()


def seasonal_naive(features: pd.DataFrame) -> np.ndarray:
    """Each day sells as much as the same weekday last week."""
    return features["same_weekday_1"].to_numpy()
