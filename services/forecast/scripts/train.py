"""Train, compare, and export the demand model.

1. Backtest the baselines and LightGBM on the validation window.
2. Stop if LightGBM does not beat both baselines.
3. Retrain on training + validation data, so the live model knows the most recent weeks.
4. Register the model in MLflow and save it to artifacts/ for serving.
"""

import json

import mlflow
from evaluate import VALIDATION_END, backtest, report, write_report

from app.config import SERVICE_ROOT, Settings
from app.db import load_categories, load_history, make_engine
from app.features import FEATURES, build_labelled_rows
from app.model import NUM_ROUNDS, PARAMS, ModelBundle, train_lightgbm
from app.model_store import save_bundle

ARTIFACTS = SERVICE_ROOT / "artifacts"
MLRUNS = SERVICE_ROOT / "mlruns"
EXPERIMENT = "stockpilot-demand"


def start_tracking() -> None:
    """Keep everything MLflow writes in mlruns/: a SQLite file for runs, a folder for artifacts."""
    MLRUNS.mkdir(exist_ok=True)
    mlflow.set_tracking_uri(f"sqlite:///{(MLRUNS / 'mlflow.db').as_posix()}")
    if mlflow.get_experiment_by_name(EXPERIMENT) is None:
        mlflow.create_experiment(EXPERIMENT, artifact_location=(MLRUNS / "artifacts").as_uri())
    mlflow.set_experiment(EXPERIMENT)


def main() -> None:
    engine = make_engine(Settings().sqlalchemy_url)
    # The simulation adds later days to the same table; training must never see them
    history = load_history(engine, until=VALIDATION_END.date())

    start_tracking()

    metrics = backtest(history, load_categories(engine))
    for name, result in metrics["models"].items():
        with mlflow.start_run(run_name=f"validate-{name}"):
            mlflow.log_param("model", name)
            if name == "lightgbm":
                mlflow.log_params({**PARAMS, "num_rounds": NUM_ROUNDS})
            mlflow.log_metrics(result["overall"])
            mlflow.log_metrics({f"wape_h{h}": s["wape"] for h, s in result["per_horizon"].items()})
            mlflow.log_dict(result, "metrics.json")

    wapes = {name: result["overall"]["wape"] for name, result in metrics["models"].items()}
    print("Validation WAPE:", {name: f"{value:.2%}" for name, value in wapes.items()})
    if min(wapes, key=wapes.__getitem__) != "lightgbm":
        raise SystemExit("LightGBM did not beat both baselines, so no model was exported")

    with mlflow.start_run(run_name="final-lightgbm") as run:
        rows = build_labelled_rows(history, history["date"].min(), VALIDATION_END)
        booster = train_lightgbm(rows)
        bundle = ModelBundle(
            booster=booster,
            version=f"lightgbm-{run.info.run_id[:8]}",
            trained_through=str(VALIDATION_END.date()),
        )
        mlflow.log_params({**PARAMS, "num_rounds": NUM_ROUNDS, "features": ",".join(FEATURES)})
        mlflow.log_metrics({f"validation_wape_{name}": value for name, value in wapes.items()})
        mlflow.lightgbm.log_model(booster, name="model", registered_model_name=EXPERIMENT)

        save_bundle(bundle, ARTIFACTS / "model.joblib")
        # These scores come from before the retrain: the final model has seen the validation data
        summary = {"model_version": bundle.version, "trained_through": bundle.trained_through}
        (ARTIFACTS / "metrics.json").write_text(
            json.dumps(summary | metrics, indent=2) + "\n", encoding="utf-8", newline="\n"
        )
        mlflow.log_artifacts(str(ARTIFACTS), "export")

    write_report(report(metrics))
    print(f"Exported {bundle.version} to {ARTIFACTS}")


if __name__ == "__main__":
    main()
