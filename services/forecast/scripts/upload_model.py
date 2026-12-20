"""Copy the trained model to S3, using the AWS profile of the person who runs this.

uv run python scripts/upload_model.py --bucket my-bucket [--key model.joblib] [--profile name]
"""

import argparse

import boto3

from app.config import Settings
from app.model_store import load_bundle


def upload(bucket: str, key: str, profile: str | None = None) -> str:
    """Upload the local model and return its version."""
    settings = Settings(model_source="local")
    bundle = load_bundle(settings)  # fails here, before the upload, if the file is broken
    session = boto3.Session(profile_name=profile)
    session.client("s3").upload_file(str(settings.model_path), bucket, key)
    return bundle.version


if __name__ == "__main__":
    defaults = Settings()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bucket", default=defaults.s3_bucket, required=not defaults.s3_bucket)
    parser.add_argument("--key", default=defaults.s3_model_key)
    parser.add_argument("--profile", help="AWS profile name, if not the default one")
    args = parser.parse_args()

    version = upload(args.bucket, args.key, args.profile)
    print(f"Uploaded {version} to s3://{args.bucket}/{args.key}")
