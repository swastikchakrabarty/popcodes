"""Integer basis points only. All divisions round down."""

from decimal import Decimal
from typing import Protocol

from backend.config import Weights
from backend.schemas.discovery import Breakdown, Candidate, Evaluation
from backend.schemas.market import TaskSpec


class TrustPolicy(Protocol):
    def scores(self, agent_id: str, reputation: int) -> tuple[int, int]: ...


class ProvisionalTrust:
    def scores(self, agent_id: str, reputation: int) -> tuple[int, int]:
        return reputation, 5000


def reputation_points(value: float) -> int:
    return int(Decimal(str(value)) * 10000)


def components(task: TaskSpec, c: Candidate) -> Breakdown:
    p = c.profile
    matched = sum(
        c.schemas.get(name) == [task.input_schema_hash, task.expected_output_schema_hash]
        for name in task.required_capabilities
    )
    stake = 0 if c.bid is None else min(c.bid.stake_offered, p.available_stake)
    return Breakdown(
        capability_fit=matched * 10000 // len(task.required_capabilities),
        effective_trust=c.effective_trust,
        available_capacity=p.available_capacity * 10000 // max(p.maximum_concurrency, 1),
        stake_sufficiency=min(10000, stake * 5000 // task.minimum_stake)
        if task.minimum_stake
        else 10000,
        historical_reliability=c.historical_reliability,
    )


def score(parts: Breakdown, weights: Weights) -> int:
    return sum(int(getattr(parts, k)) * int(v) for k, v in weights.model_dump().items()) // 100


def order(item: Evaluation) -> tuple[int, int, int, int, str]:
    assert item.score is not None
    return (
        -item.score,
        -item.components.effective_trust,
        -item.components.capability_fit,
        item.workload,
        item.agent_id,
    )
