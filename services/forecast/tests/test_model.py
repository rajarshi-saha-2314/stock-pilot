import pandas as pd
import pytest
from evaluate import END_MARK, START_MARK, backtest, report, write_report
from make_fixture import make_sales
from upload_model import upload

from app.config import Settings
from app.model_store import load_bundle


@pytest.fixture(scope="module")
def metrics(history):
    categories = {item: "dairy" if item <= 3 else "snacks" for item in range(1, 7)}
    return backtest(history, categories)


def test_fixture_file_matches_its_generator(history):
    pd.testing.assert_frame_equal(history, make_sales(), check_dtype=False)


def test_lightgbm_beats_seasonal_naive(metrics):
    wape = {name: result["overall"]["wape"] for name, result in metrics["models"].items()}
    assert wape["lightgbm"] < wape["seasonal_naive"]


def test_metrics_cover_every_category_and_horizon(metrics):
    result = metrics["models"]["lightgbm"]
    assert set(result["per_category"]) == {"dairy", "snacks"}
    assert set(result["per_horizon"]) == {str(horizon) for horizon in range(1, 8)}


def test_report_is_replaced_and_not_duplicated(metrics, tmp_path, monkeypatch):
    path = tmp_path / "EVAL_RESULTS.md"
    path.write_text("# Evaluation results\n\n## Another section\n", encoding="utf-8")
    monkeypatch.setattr("evaluate.REPORT_PATH", path)
    write_report(report(metrics))
    write_report(report(metrics))

    content = path.read_text(encoding="utf-8")
    assert content.count(START_MARK) == content.count(END_MARK) == 1
    assert "## Another section" in content


def test_s3_model_is_downloaded_without_explicit_credentials(model_path, monkeypatch):
    calls = []

    class FakeS3:
        def download_file(self, bucket, key, target):
            calls.append((bucket, key))
            with open(target, "wb") as file:
                file.write(model_path.read_bytes())

    def fake_client(*args, **kwargs):
        assert (args, kwargs) == (("s3",), {})  # no access keys passed
        return FakeS3()

    monkeypatch.setattr("app.model_store.boto3.client", fake_client)
    settings = Settings(
        _env_file=None, model_source="s3", s3_bucket="my-bucket", s3_model_key="models/m.joblib"
    )
    assert load_bundle(settings).version == "test-model"
    assert calls == [("my-bucket", "models/m.joblib")]


def test_upload_uses_the_aws_profile_and_never_keys(monkeypatch):
    sessions, uploads = [], []

    class FakeSession:
        def __init__(self, **kwargs):
            sessions.append(kwargs)

        def client(self, name):
            return self

        def upload_file(self, path, bucket, key):
            uploads.append((bucket, key))

    monkeypatch.setattr("upload_model.boto3.Session", FakeSession)
    assert upload("my-bucket", "model.joblib", "my-profile").startswith("lightgbm-")
    assert sessions == [{"profile_name": "my-profile"}]
    assert uploads == [("my-bucket", "model.joblib")]
