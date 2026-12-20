"""The global LightGBM model: one model for all items, with the item id as a category."""

from dataclasses import dataclass

import lightgbm as lgb
import numpy as np
import pandas as pd

from app.features import FEATURES

# Fixed in advance and not tuned on the validation window, so the reported scores stay honest
PARAMS = {
    "objective": "poisson",  # sales are counts
    "learning_rate": 0.05,
    "num_leaves": 31,
    "min_data_in_leaf": 100,
    "feature_fraction": 0.9,
    "seed": 42,
    "deterministic": True,
    "force_col_wise": True,
    "verbose": -1,
}
NUM_ROUNDS = 300


@dataclass
class ModelBundle:
    """Everything serving needs, saved as one file."""

    booster: lgb.Booster
    version: str
    trained_through: str


def train_lightgbm(rows: pd.DataFrame, num_rounds: int = NUM_ROUNDS) -> lgb.Booster:
    data = lgb.Dataset(rows[FEATURES], rows["actual"], categorical_feature=["item_id"])
    return lgb.train(PARAMS, data, num_boost_round=num_rounds)


def predict(booster: lgb.Booster, features: pd.DataFrame) -> np.ndarray:
    # The Poisson objective cannot go below zero; the clip keeps that true for any future model
    return np.clip(booster.predict(features[FEATURES]), 0, None)
