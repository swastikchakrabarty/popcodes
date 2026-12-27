from pathlib import Path
from time import time_ns

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


def now_ms() -> int:
    return time_ns() // 1_000_000


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AEGIS_", env_file=".env", extra="ignore")

    db_path: Path = Path("data/aegismesh.sqlite3")
    max_skew_seconds: int = Field(default=30, ge=1, le=300)
    challenge_seconds: int = Field(default=120, ge=1, le=600)
    lease_seconds: int = Field(default=86400, ge=1, le=2592000)
    busy_timeout_ms: int = Field(default=10000, ge=1, le=60000)
