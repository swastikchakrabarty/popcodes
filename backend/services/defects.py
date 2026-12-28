"""Server-verified work defects: bounded, atomic reputation and free-stake penalties."""

from uuid import uuid4

from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.core.ranking import reputation_points
from backend.database.models import AgentGovernanceState, ReputationHistory
from backend.database.repositories import require_agent


def record_verified_defect(
    db: Session, agent_id: str, task_id: str, config: Settings, now: int
) -> None:
    """Record only a signed artifact independently rejected by the deterministic verifier.

    The caller invokes this once per participant after terminal reservation release.
    Deduct available (never reserved) collateral; the event is not impersonated as
    an operator slash. Do not penalize unauthenticated demo/simulation outputs.
    """
    agent = require_agent(db, agent_id)
    previous = agent.reputation
    new_bp = max(0, reputation_points(previous) - 1000)
    agent.reputation = new_bp / 10000
    penalty = min(config.minor_slash_amount, agent.stake_total - agent.stake_locked)
    agent.stake_total -= penalty
    agent.updated_at = now
    state = db.get(AgentGovernanceState, agent_id)
    if state is None:
        state = AgentGovernanceState(agent_id=agent_id, defect_count=0, updated_at=now)
        db.add(state)
    state.defect_count += 1
    state.updated_at = now
    detail: dict[str, str | int] = {
        "task_id": task_id,
        "agent_id": agent_id,
        "previous_bp": reputation_points(previous),
        "new_bp": new_bp,
        "stake_penalty": penalty,
        "defect_count": state.defect_count,
    }
    event = append(
        db,
        "VERIFIED_WORK_DEFECT",
        digest(detail),
        actor=agent_id,
        task=task_id,
        metadata={k: v for k, v in detail.items() if k not in {"task_id", "agent_id"}},
    )
    db.add(
        ReputationHistory(
            history_id=uuid4().hex,
            run_id=uuid4().hex,
            agent_id=agent_id,
            previous_reputation=previous,
            new_reputation=agent.reputation,
            score_bp=new_bp,
            verified_edge_count=0,
            rejected_edge_count=1,
            self_cluster_penalized=False,
            reason="verified_bad_work",
            ledger_sequence=event.sequence_number,
            recorded_at=now,
        )
    )
    db.flush()
