"""Backtest every model on the validation window and write the results to docs/EVAL_RESULTS.md."""

import pandas as pd

from app.baselines import moving_average, seasonal_naive
from app.config import REPO_ROOT, Settings
from app.db import load_categories, load_history, make_engine
from app.features import build_labelled_rows
from app.model import predict, train_lightgbm

VALIDATION_START = pd.Timestamp("2017-07-01")
VALIDATION_END = pd.Timestamp("2017-09-30")

REPORT_PATH = REPO_ROOT / "docs" / "EVAL_RESULTS.md"
START_MARK = "<!-- forecast:start -->"
END_MARK = "<!-- forecast:end -->"


def mae(rows: pd.DataFrame, model: str) -> float:
    return float((rows[model] - rows["actual"]).abs().mean())


def wape(rows: pd.DataFrame, model: str) -> float:
    """Total absolute error as a share of total sales. Unlike MAPE, it allows zero-sales days."""
    return float((rows[model] - rows["actual"]).abs().sum() / rows["actual"].sum())


def backtest(
    history: pd.DataFrame,
    categories: dict[int, str],
    start: pd.Timestamp = VALIDATION_START,
    end: pd.Timestamp = VALIDATION_END,
) -> dict:
    """Train on everything before `start`, then score all models on the same start..end rows."""
    train = build_labelled_rows(history, history["date"].min(), start - pd.Timedelta(days=1))
    rows = build_labelled_rows(history, start, end)
    predictions = {
        "moving_average_7": moving_average(rows),
        "seasonal_naive": seasonal_naive(rows),
        "lightgbm": predict(train_lightgbm(train), rows),
    }
    rows = rows.assign(category=rows["item_id"].map(categories), **predictions)

    def scores(group: pd.DataFrame, model: str) -> dict[str, float]:
        return {"mae": round(mae(group, model), 4), "wape": round(wape(group, model), 4)}

    return {
        "validation_window": [str(start.date()), str(end.date())],
        "rows": {"train": len(train), "validation": len(rows)},
        "models": {
            model: {
                "overall": scores(rows, model),
                "per_category": {
                    name: scores(group, model) for name, group in rows.groupby("category")
                },
                "per_horizon": {
                    str(name): scores(group, model) for name, group in rows.groupby("horizon")
                },
            }
            for model in predictions
        },
    }


def report(metrics: dict) -> str:
    models = metrics["models"]
    start, end = metrics["validation_window"]

    def table(title: str, groups: dict[str, dict[str, dict]]) -> str:
        """Rows are groups, columns are models, cells are "WAPE (MAE)"."""
        lines = [
            f"| {title} | " + " | ".join(models) + " |",
            "|---|" + "---:|" * len(models),
        ]
        for name, by_model in groups.items():
            cells = [f"{by_model[m]['wape']:.1%} ({by_model[m]['mae']:.2f})" for m in models]
            lines.append(f"| {name} | " + " | ".join(cells) + " |")
        return "\n".join(lines)

    def grouped(key: str) -> dict:
        names = next(iter(models.values()))[key]
        return {name: {m: models[m][key][name] for m in models} for name in names}

    return "\n\n".join(
        [
            "## Demand forecast: baselines vs LightGBM",
            f"Validation window {start} to {end}, {metrics['rows']['validation']:,} forecasts "
            "(50 items, horizons of 1 to 7 days). Cells show WAPE, with MAE in units in brackets. "
            "Lower is better.",
            table("Overall", {"All items": {m: models[m]["overall"] for m in models}}),
            table("Category", grouped("per_category")),
            table("Days ahead", grouped("per_horizon")),
        ]
    )


def write_report(section: str) -> None:
    """Add the section to the report, or replace the one from the previous run."""
    current = (
        REPORT_PATH.read_text(encoding="utf-8")
        if REPORT_PATH.exists()
        else "# Evaluation results\n\nFilled in by the evaluation scripts.\n"
    )
    block = f"{START_MARK}\n\n{section}\n\n{END_MARK}"
    if START_MARK in current:
        before, rest = current.split(START_MARK, 1)
        current = before + block + rest.split(END_MARK, 1)[1]
    else:
        current = current.rstrip() + f"\n\n{block}\n"
    REPORT_PATH.write_text(current, encoding="utf-8", newline="\n")


def main() -> None:
    engine = make_engine(Settings().sqlalchemy_url)
    metrics = backtest(load_history(engine, until=VALIDATION_END.date()), load_categories(engine))
    write_report(report(metrics))
    for model, result in metrics["models"].items():
        overall = result["overall"]
        print(f"{model:<18} WAPE {overall['wape']:.2%}  MAE {overall['mae']:.3f}")


if __name__ == "__main__":
    main()
