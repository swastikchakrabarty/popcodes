"""Receipt-backed review graph persistence, EigenTrust-lite recomputation, and trust views."""

from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.core.ranking import reputation_points
from backend.core.trust_graph import TrustEdgeInput, compute_eigentrust
from backend.database.models import (
    Agent,
    AgentGovernanceState,
    Assignment,
    Bid,
    Receipt,
    ReputationHistory,
    ReviewEdge,
)
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.governance import (
    ReputationHistoryView,
    ReviewEdgeView,
    ReviewSubmission,
    TrustAgentView,
    TrustRecomputeView,
)
from backend.schemas.market import Lifecycle
from backend.services.receipts import verify_receipt

# Only economically meaningful, independently signed handoffs can increase trust.
MIN_TRUST_STAKE = 100


def _find_verified_co_task_receipt(
    db: Session, task_id: str, reviewer_id: str, subject_id: str, receipt_id: str | None
) -> str | None:
    if reviewer_id == subject_id:
        return None
    assignment = db.get(Assignment, task_id)
    bid = db.get(Bid, assignment.bid_id) if assignment is not None else None
    if bid is None or bid.stake_offered < MIN_TRUST_STAKE:
        return None
    if receipt_id is not None:
        try:
            view = verify_receipt(db, receipt_id)
        except Problem:
            return None
        pair = {view.from_agent, view.to_agent}
        if (
            view.task_id == task_id
            and pair == {reviewer_id, subject_id}
            and view.from_signature_reference
            and view.verdict_signature_reference
        ):
            return view.receipt_id
        return None

    candidates = list(
        db.scalars(select(Receipt).filter_by(task_id=task_id).order_by(Receipt.created_at))
    )
    for row in candidates:
        if {row.from_agent, row.to_agent} != {reviewer_id, subject_id}:
            continue
        try:
            verified = verify_receipt(db, row.receipt_id)
            if verified.from_signature_reference and verified.verdict_signature_reference:
                return verified.receipt_id
        except Problem:
            continue
    return None


def submit_review(db: Session, reviewer: Agent, sub: ReviewSubmission, now: int) -> ReviewEdgeView:
    subject = require_agent(db, sub.subject_id)
    verified_rcpt = _find_verified_co_task_receipt(
        db, sub.task_id, reviewer.agent_id, subject.agent_id, sub.receipt_id
    )
    # The signed-action write transaction serializes concurrent submissions.
    existing = db.scalar(
        select(ReviewEdge).filter_by(
            task_id=sub.task_id,
            reviewer_id=reviewer.agent_id,
            subject_id=subject.agent_id,
            receipt_id=verified_rcpt,
        )
    )
    if existing is not None and verified_rcpt is not None:
        raise Problem(409, "duplicate_review", "Receipt has already been reviewed by this pair")
    same_owner = reviewer.owner_id == subject.owner_id
    self_review = reviewer.agent_id == subject.agent_id

    if self_review:
        verified = False
        reason: str | None = "SELF_REVIEW"
        eff_bp = 0
        penalized = False
    elif verified_rcpt is None:
        verified = False
        reason = "UNVERIFIED_PAIR"
        eff_bp = 0
        penalized = False
    elif same_owner:
        verified = False
        reason = "SELF_CLUSTER_PENALTY"
        eff_bp = 0
        penalized = True
    else:
        verified = True
        reason = None
        eff_bp = sub.rating_bp
        penalized = False

    edge_id = uuid4().hex
    event = append(
        db,
        "REVIEW_RECORDED",
        digest(
            {
                "edge_id": edge_id,
                "task_id": sub.task_id,
                "reviewer_id": reviewer.agent_id,
                "subject_id": subject.agent_id,
                "verified": verified,
                "reason": reason or "VERIFIED",
            }
        ),
        actor=reviewer.agent_id,
        task=sub.task_id,
        metadata={
            "edge_id": edge_id,
            "subject_id": subject.agent_id,
            "verified": int(verified),
            "reason": reason or "VERIFIED",
        },
    )
    row = ReviewEdge(
        edge_id=edge_id,
        task_id=sub.task_id,
        reviewer_id=reviewer.agent_id,
        subject_id=subject.agent_id,
        receipt_id=verified_rcpt,
        rating_bp=sub.rating_bp,
        effective_weight_bp=eff_bp,
        verified=verified,
        self_cluster_penalized=penalized,
        rejection_reason=reason,
        ledger_sequence=event.sequence_number,
        created_at=now,
    )
    db.add(row)
    db.flush()
    return ReviewEdgeView.model_validate(row, from_attributes=True)


def recompute(
    db: Session,
    config: Settings,
    now: int,
    *,
    operator_id: str | None = None,
    seed_agents: list[str] | None = None,
    reason: str = "scheduled_recompute",
) -> TrustRecomputeView:
    agents = list(db.scalars(select(Agent).order_by(Agent.agent_id)))
    agent_ids = [a.agent_id for a in agents]
    owners = {a.agent_id: a.owner_id for a in agents}
    statuses = {a.agent_id: ("REVOKED" if a.revoked_at is not None else a.status) for a in agents}

    stored_edges = list(
        db.scalars(select(ReviewEdge).order_by(ReviewEdge.created_at, ReviewEdge.edge_id))
    )
    edge_inputs: list[TrustEdgeInput] = []
    seen: set[tuple[str, str, str, str]] = set()
    for e in stored_edges:
        rcpt_ok = False
        if e.receipt_id is not None:
            rcpt_ok = (
                _find_verified_co_task_receipt(
                    db, e.task_id, e.reviewer_id, e.subject_id, e.receipt_id
                )
                is not None
            )
        if rcpt_ok and e.receipt_id is not None:
            key = (e.task_id, e.reviewer_id, e.subject_id, e.receipt_id)
            if key in seen:
                rcpt_ok = False
            else:
                seen.add(key)
        edge_inputs.append(
            TrustEdgeInput(
                edge_id=e.edge_id,
                reviewer_id=e.reviewer_id,
                subject_id=e.subject_id,
                rating_bp=e.rating_bp,
                receipt_verified=rcpt_ok,
            )
        )

    result = compute_eigentrust(
        agent_ids,
        owners,
        statuses,
        edge_inputs,
        seed_agents=seed_agents,
        alpha=config.eigentrust_alpha,
        max_iterations=config.eigentrust_max_iterations,
        same_owner_penalty_bp=config.same_owner_trust_penalty_bp,
    )

    # A recomputation cannot erase an operator or automatic bad-work penalty
    # before fresh verified co-task feedback exists. Apply a bounded defect cap
    # even when later feedback qualifies for trust recovery.
    for agent in agents:
        gov = db.get(AgentGovernanceState, agent.agent_id)
        if gov is None or gov.defect_count == 0:
            continue
        cap_bp = max(0, 10000 - 1000 * gov.defect_count)
        assessed = db.scalar(
            select(ReputationHistory)
            .filter_by(agent_id=agent.agent_id, reason="verified_bad_work")
            .order_by(
                ReputationHistory.recorded_at.desc(), ReputationHistory.ledger_sequence.desc()
            )
            .limit(1)
        )
        if assessed is not None:
            # Recovery from a proven bad-work assessment needs an explicit
            # rehabilitation policy; ordinary review propagation is insufficient.
            cap_bp = min(cap_bp, reputation_points(assessed.new_reputation))
        if gov.last_slashed_at is not None:
            verified_ids = {edge.edge_id for edge in result.evaluated_edges if edge.verified}
            new_feedback = any(
                edge.edge_id in verified_ids
                and edge.subject_id == agent.agent_id
                and edge.created_at > gov.last_slashed_at
                for edge in stored_edges
            )
            if not new_feedback:
                cap_bp = min(cap_bp, reputation_points(agent.reputation))
        score_bp = min(result.scores_bp[agent.agent_id], cap_bp)
        result.scores_bp[agent.agent_id] = score_bp
        result.scores[agent.agent_id] = score_bp / 10000.0

    run_id = uuid4().hex
    event = append(
        db,
        "TRUST_RECOMPUTED",
        digest(
            {
                "run_id": run_id,
                "scores": result.scores_bp,
                "verified_edge_count": result.verified_edge_count,
                "rejected_edge_count": result.rejected_edge_count,
            }
        ),
        actor=operator_id,
        metadata={
            "run_id": run_id,
            "iterations": result.iterations,
            "verified_edges": result.verified_edge_count,
            "rejected_edges": result.rejected_edge_count,
            "unverified_pairs": result.unverified_pair_count,
            "self_cluster_penalties": result.self_cluster_penalty_count,
        },
    )

    eval_map = {e.edge_id: e for e in result.evaluated_edges}
    for e in stored_edges:
        ev = eval_map.get(e.edge_id)
        if ev is not None:
            e.effective_weight_bp = ev.effective_weight_bp
            e.verified = ev.verified
            e.self_cluster_penalized = ev.self_cluster_penalized
            e.rejection_reason = ev.rejection_reason

    for agent in agents:
        prev = agent.reputation
        new_rep = result.scores.get(agent.agent_id, 0.0)
        new_bp = result.scores_bp.get(agent.agent_id, 0)
        agent.reputation = new_rep
        agent.updated_at = now
        db.add(
            ReputationHistory(
                history_id=uuid4().hex,
                run_id=run_id,
                agent_id=agent.agent_id,
                previous_reputation=prev,
                new_reputation=new_rep,
                score_bp=new_bp,
                verified_edge_count=result.agent_verified_counts.get(agent.agent_id, 0),
                rejected_edge_count=result.agent_rejected_counts.get(agent.agent_id, 0),
                self_cluster_penalized=agent.agent_id in result.self_cluster_penalized_agents,
                reason=reason,
                ledger_sequence=event.sequence_number,
                recorded_at=now,
            )
        )
    db.flush()

    return TrustRecomputeView(
        run_id=run_id,
        alpha_bp=int(round(config.eigentrust_alpha * 10000)),
        iterations=result.iterations,
        converged=result.converged,
        verified_edge_count=result.verified_edge_count,
        rejected_edge_count=result.rejected_edge_count,
        unverified_pair_count=result.unverified_pair_count,
        self_cluster_penalty_count=result.self_cluster_penalty_count,
        scores=result.scores_bp,
        ledger_sequence=event.sequence_number,
        recorded_at=now,
    )


def agent_trust_view(db: Session, agent_id: str) -> TrustAgentView:
    agent = require_agent(db, agent_id)
    gov = db.get(AgentGovernanceState, agent_id)
    edges = list(db.scalars(select(ReviewEdge).filter_by(subject_id=agent_id)))
    verified_count = sum(1 for e in edges if e.verified)
    rejected_count = len(edges) - verified_count
    penalized = any(e.self_cluster_penalized for e in edges)
    from typing import cast

    return TrustAgentView(
        agent_id=agent.agent_id,
        owner_id=agent.owner_id,
        status="REVOKED" if agent.revoked_at is not None else cast(Lifecycle, agent.status),
        reputation=agent.reputation,
        effective_trust_bp=reputation_points(agent.reputation),
        stake_total=agent.stake_total,
        stake_locked=agent.stake_locked,
        available_stake=agent.stake_total - agent.stake_locked,
        defect_count=gov.defect_count if gov else 0,
        key_epoch=agent.key_epoch,
        verified_edge_count=verified_count,
        rejected_edge_count=rejected_count,
        self_cluster_penalized=penalized,
    )


def trust_history(db: Session, agent_id: str) -> list[ReputationHistoryView]:
    require_agent(db, agent_id)
    rows = db.scalars(
        select(ReputationHistory)
        .filter_by(agent_id=agent_id)
        .order_by(ReputationHistory.ledger_sequence, ReputationHistory.history_id)
    )
    return [ReputationHistoryView.model_validate(row, from_attributes=True) for row in rows]
