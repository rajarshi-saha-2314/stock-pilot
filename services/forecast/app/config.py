"""Settings from environment variables (or the .env file at the repo root)."""

from pathlib import Path
from typing import Literal
from urllib.parse import quote

from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = SERVICE_ROOT.parent.parent


class Settings(BaseSettings):
    # Empty values count as "not set", matching how .env.example is written
    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_ignore_empty=True,
        extra="ignore",
        protected_namespaces=(),
    )

    postgres_user: str = "stockpilot"
    postgres_password: str = "stockpilot"
    postgres_db: str = "stockpilot"
    database_url: str | None = None

    model_source: Literal["local", "s3"] = "local"
    model_path: Path = SERVICE_ROOT / "artifacts" / "model.joblib"
    s3_bucket: str | None = None
    s3_model_key: str = "model.joblib"

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url or (
            f"postgresql://{quote(self.postgres_user)}:{quote(self.postgres_password)}"
            f"@127.0.0.1:5432/{self.postgres_db}"
        )
        # Node accepts postgres://, but SQLAlchemy needs the driver spelled out
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url.removeprefix(prefix)
        return url
