"""Save and load the model file, from local disk or S3."""

import tempfile
from pathlib import Path

import boto3
import joblib

from app.config import Settings
from app.model import ModelBundle


def save_bundle(bundle: ModelBundle, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, path, compress=3)


def load_bundle(settings: Settings) -> ModelBundle:
    # joblib files can run code when loaded, so only ever load files we produced ourselves
    if settings.model_source == "local":
        return joblib.load(settings.model_path)

    if not settings.s3_bucket:
        raise ValueError("MODEL_SOURCE=s3 needs S3_BUCKET")
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "model.joblib"
        # No keys here: boto3 finds the EC2 instance's IAM role by itself
        boto3.client("s3").download_file(settings.s3_bucket, settings.s3_model_key, str(path))
        return joblib.load(path)
