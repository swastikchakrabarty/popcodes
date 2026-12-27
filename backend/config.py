from pathlib import Path
from time import time_ns
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def now_ms() -> int:
    return time_ns() // 1_000_000


Weight = Annotated[int, Field(ge=0, le=100)]


class Weights(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    capability_fit: Weight = 35
    effective_trust: Weight = 25
    available_capacity: Weight = 15
    stake_sufficiency: Weight = 15
    historical_reliability: Weight = 10

    @model_validator(mode="after")
    def normalized(self) -> Self:
        if sum(self.model_dump().values()) != 100:
            raise ValueError("Ranking weights must total 100")
        return self


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="AEGIS_", env_file=".env", extra="ignore")

    db_path: Path = Path("data/aegismesh.sqlite3")
    max_skew_seconds: int = Field(default=30, ge=1, le=300)
    challenge_seconds: int = Field(default=120, ge=1, le=600)
    lease_seconds: int = Field(default=86400, ge=1, le=2592000)
    busy_timeout_ms: int = Field(default=10000, ge=1, le=60000)
    heartbeat_interval_seconds: int = Field(default=15, ge=1, le=3600)
    offline_seconds: int = Field(default=45, ge=1, le=86400)
    maximum_concurrency: int = Field(default=2, ge=0, le=10000)
    probation_concurrency: int = Field(default=1, ge=0, le=10000)
    discovery_ttl_seconds: int = Field(default=30, ge=1, le=3600)
    ollama_base_url: str = Field(default="http://127.0.0.1:11434")
    ollama_generation_model: str = Field(default="llama3.2")
    ollama_embedding_model: str = Field(default="nomic-embed-text")
    ollama_timeout_seconds: float = Field(default=5.0, ge=0.1, le=120.0)
    eigentrust_alpha: float = Field(default=0.85, ge=0.05, le=0.99)
    eigentrust_max_iterations: int = Field(default=200, ge=1, le=500)
    same_owner_trust_penalty_bp: int = Field(default=0, ge=0, le=10000)
    minor_slash_amount: int = Field(default=50, ge=0, le=2**53 - 1)
    major_slash_amount: int = Field(default=200, ge=0, le=2**53 - 1)
    probation_defect_threshold: int = Field(default=1, ge=1, le=100)
    quarantine_defect_threshold: int = Field(default=2, ge=1, le=100)
    revocation_defect_threshold: int = Field(default=3, ge=1, le=100)
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://127.0.0.1:3000", "http://localhost:3000"]
    )
    sse_poll_interval_seconds: float = Field(default=0.5, ge=0.05, le=10.0)
    sse_keepalive_seconds: float = Field(default=5.0, ge=0.5, le=60.0)
    ranking_weights: Weights = Field(default_factory=Weights)

    @model_validator(mode="after")
    def intervals(self) -> Self:
        if self.offline_seconds <= self.heartbeat_interval_seconds:
            raise ValueError("Offline threshold must exceed heartbeat interval")
        if not (
            self.probation_defect_threshold
            < self.quarantine_defect_threshold
            < self.revocation_defect_threshold
        ):
            raise ValueError("Defect thresholds must strictly increase")
        return self
