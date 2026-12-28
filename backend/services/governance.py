"""Operator enrollment, authentication, kill switch, network freeze, and deterministic replay."""

from typing import Any
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.config import Settings, now_ms
from backend.core.canonical import digest
from backend.core.crypto import load_public, verify
from backend.core.ledger import append, verify_chain
from backend.core.ranking import reputation_points
from backend.database.models import (
    Agent,
    AuditExecution,
    DiscoveryRun,
    Event,
    NetworkGovernance,
    OperatorAuditAction,
    OperatorPrincipal,
    Receipt,
    ReviewEdge,
    SlashEvent,
    Task,
    TaskHistory,
)
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.agents import Identifier
from backend.schemas.governance import (
    KillResultView,
    NetworkStatusView,
    OperatorAction,
    ReviewEdgeView,
    SignedOperator,
    SlashEventView,
    TaskReplayView,
)
from backend.services import discovery as discovery_service
from backend.services import receipts as receipt_service
from backend.services.slashing import _purge_routing_and_bids, _revoke_active_leases


def enroll_operator(
    db: Session, operator_id: str, public_key_ed25519: str, *, now: int | None = None
) -> OperatorPrincipal:
    try:
        load_public(public_key_ed25519)
    except ValueError as exc:
        raise Problem(422, "invalid_public_key", "Invalid Ed25519 operator public key") from exc
    if db.get(OperatorPrincipal, operator_id) is not None or (
        db.scalar(select(OperatorPrincipal).filter_by(public_key_ed25519=public_key_ed25519))
        is not None
    ):
        raise Problem(409, "duplicate_operator", "Operator or public key already enrolled")
    ts = now_ms() if now is None else now
    row = OperatorPrincipal(
        operator_id=operator_id,
        public_key_ed25519=public_key_ed25519,
        created_at=ts,
    )
    db.add(row)
    append(
        db,
        "OPERATOR_ENROLLED",
        digest({"operator_id": operator_id, "public_key_ed25519": public_key_ed25519}),
        metadata={"operator_id": operator_id},
    )
    db.flush()
    return row


def is_frozen(db: Session) -> bool:
    try:
        state = db.get(NetworkGovernance, 1)
    except SQLAlchemyError:
        return False
    return bool(state and state.frozen)


def require_unfrozen(db: Session) -> None:
    if is_frozen(db):
        raise Problem(423, "network_frozen", "Network is frozen by operator governance")


def network_status(db: Session, now: int) -> NetworkStatusView:
    state = db.get(NetworkGovernance, 1)
    if state is None:
        return NetworkStatusView(frozen=False, reason=None, updated_by=None, updated_at=now)
    return NetworkStatusView(
        frozen=state.frozen,
        reason=state.reason,
        updated_by=state.updated_by,
        updated_at=state.updated_at,
    )


def authenticate_operator(
    db: Session,
    signed: SignedOperator[Any],
    settings: Settings,
    now: int,
    expected_action: OperatorAction,
    expected_target: str,
    *,
    audit_rejections: bool = True,
) -> OperatorPrincipal:
    body = signed.body
    body_hash = digest(body.model_dump())
    principal = db.get(OperatorPrincipal, body.operator_id)
    if principal is None or principal.revoked_at is not None:
        if audit_rejections:
            append(db, "AUTH_REJECTED", body_hash, metadata={"reason": "unknown_operator"})
        raise Problem(401, "unknown_operator", "Operator key is not authorized")
    if not verify(principal.public_key_ed25519, body.model_dump(), signed.signature):
        if audit_rejections:
            append(db, "AUTH_REJECTED", body_hash, metadata={"reason": "invalid_signature"})
        raise Problem(401, "invalid_signature", "Operator signature verification failed")
    raw_payload = signed.payload.model_dump(exclude_unset=True)
    if (
        digest(raw_payload) != body.payload_hash
        and digest(signed.payload.model_dump()) != body.payload_hash
    ):
        if audit_rejections:
            append(db, "AUTH_REJECTED", body_hash, metadata={"reason": "payload_mismatch"})
        raise Problem(401, "payload_mismatch", "Operator payload digest mismatch")
    if abs(now - body.timestamp_ms) > settings.max_skew_seconds * 1000:
        if audit_rejections:
            append(db, "AUTH_REJECTED", body_hash, metadata={"reason": "stale_timestamp"})
        raise Problem(401, "stale_timestamp", "Operator timestamp outside allowed window")
    if body.nonce <= principal.last_accepted_nonce:
        if audit_rejections:
            append(db, "AUTH_REJECTED", body_hash, metadata={"reason": "replay"})
        raise Problem(409, "replay", "Operator nonce must strictly increase")
    if body.action != expected_action or body.target_id != expected_target:
        if audit_rejections:
            append(
                db,
                "ACTION_REJECTED",
                body_hash,
                actor=principal.operator_id,
                metadata={"reason": "wrong_target"},
            )
        raise Problem(403, "wrong_target", "Operator envelope does not match governance action")
    return principal


def record_operator_audit(
    db: Session,
    operator_id: str,
    action_type: str,
    target_id: str | None,
    payload_hash: str,
    ledger_sequence: int,
    now: int,
) -> None:
    db.add(
        OperatorAuditAction(
            action_id=uuid4().hex,
            operator_id=operator_id,
            action_type=action_type,
            target_id=target_id,
            payload_hash=payload_hash,
            ledger_sequence=ledger_sequence,
            created_at=now,
        )
    )


def kill_agent(
    db: Session, operator: OperatorPrincipal, agent_id: str, reason: str, now: int
) -> KillResultView:
    agent = require_agent(db, agent_id)
    if agent.revoked_at is not None and agent.status == "REVOKED":
        raise Problem(409, "already_revoked", "Agent has already been killed or revoked")
    agent.status = "REVOKED"
    agent.revoked_at = now
    agent.key_epoch += 1
    agent.updated_at = now
    revoked_leases = _revoke_active_leases(db, agent_id, now)
    cancelled_bids, released_assignments = _purge_routing_and_bids(db, agent, now)
    payload_hash = digest({"agent_id": agent_id, "key_epoch": agent.key_epoch, "reason": reason})
    event = append(
        db,
        "AGENT_KILLED",
        payload_hash,
        actor=agent_id,
        metadata={
            "operator_id": operator.operator_id,
            "key_epoch": agent.key_epoch,
            "revoked_leases": revoked_leases,
            "cancelled_bids": cancelled_bids,
            "released_assignments": released_assignments,
        },
    )
    record_operator_audit(
        db, operator.operator_id, "AGENT_KILLED", agent_id, payload_hash, event.sequence_number, now
    )
    db.flush()
    return KillResultView(
        agent_id=agent_id,
        status="REVOKED",
        key_epoch=agent.key_epoch,
        revoked_leases=revoked_leases,
        cancelled_bids=cancelled_bids,
        released_assignments=released_assignments,
        ledger_sequence=event.sequence_number,
        killed_at=now,
    )


def freeze_network(
    db: Session, operator: OperatorPrincipal, reason: str, now: int
) -> NetworkStatusView:
    state = db.get(NetworkGovernance, 1)
    if state is not None and state.frozen:
        raise Problem(409, "already_frozen", "Network is already frozen")
    if state is None:
        state = NetworkGovernance(
            singleton_id=1,
            frozen=True,
            reason=reason,
            updated_by=operator.operator_id,
            updated_at=now,
        )
        db.add(state)
    else:
        state.frozen = True
        state.reason = reason
        state.updated_by = operator.operator_id
        state.updated_at = now
    payload_hash = digest({"frozen": True, "reason": reason})
    event = append(
        db,
        "NETWORK_FROZEN",
        payload_hash,
        actor=operator.operator_id,
        metadata={"reason": reason},
    )
    record_operator_audit(
        db,
        operator.operator_id,
        "NETWORK_FROZEN",
        "network",
        payload_hash,
        event.sequence_number,
        now,
    )
    db.flush()
    return network_status(db, now)


def unfreeze_network(
    db: Session, operator: OperatorPrincipal, reason: str, now: int
) -> NetworkStatusView:
    state = db.get(NetworkGovernance, 1)
    if state is None or not state.frozen:
        raise Problem(409, "not_frozen", "Network is not currently frozen")
    state.frozen = False
    state.reason = reason
    state.updated_by = operator.operator_id
    state.updated_at = now
    payload_hash = digest({"frozen": False, "reason": reason})
    event = append(
        db,
        "NETWORK_UNFROZEN",
        payload_hash,
        actor=operator.operator_id,
        metadata={"reason": reason},
    )
    record_operator_audit(
        db,
        operator.operator_id,
        "NETWORK_UNFROZEN",
        "network",
        payload_hash,
        event.sequence_number,
        now,
    )
    db.flush()
    return network_status(db, now)


def replay_task(db: Session, task_id: Identifier) -> TaskReplayView:
    verification = verify_chain(db)
    if not verification.valid:
        raise Problem(409, "corrupt_ledger", "Hash-chained audit ledger failed verification")

    task = db.get(Task, task_id)
    events = list(
        db.scalars(select(Event).filter_by(task_id=task_id).order_by(Event.sequence_number))
    )
    history = list(
        db.scalars(select(TaskHistory).filter_by(task_id=task_id).order_by(TaskHistory.sequence))
    )
    status_timeline = [h.status for h in history]
    event_types = [e.event_type for e in events]

    # Verify all discovery runs for this task replay identically.
    discovery_valid = True
    runs = list(
        db.scalars(
            select(DiscoveryRun).filter_by(task_id=task_id).order_by(DiscoveryRun.run_number)
        )
    )
    for run in runs:
        try:
            discovery_service.evidence(db, run.discovery_id)
        except Problem:
            discovery_valid = False
            break

    # Verify all receipts for this task pass cryptographic proof checks.
    receipts_valid = True
    receipt_rows = list(
        db.scalars(select(Receipt).filter_by(task_id=task_id).order_by(Receipt.created_at))
    )
    receipt_ids = [r.receipt_id for r in receipt_rows]
    for rcpt in receipt_rows:
        try:
            receipt_service.verify_receipt(db, rcpt.receipt_id)
        except Problem:
            receipts_valid = False
            break

    # Also verify TaskHistory matches final persisted task status if task exists.
    if task is not None and status_timeline and status_timeline[-1] != task.task_status:
        raise Problem(409, "corrupt_task_history", "Task history disagrees with task state")

    # Collect current reputation snapshot of task participants.
    participant_ids: set[str] = set()
    if task is not None:
        participant_ids.add(task.creator_agent_id)
    for ex in db.scalars(select(AuditExecution).filter_by(task_id=task_id)):
        participant_ids.update(
            {ex.primary_scout_id, ex.final_scout_id, ex.verifier_id, ex.synthesizer_id}
        )
    for rcpt in receipt_rows:
        participant_ids.update({rcpt.from_agent, rcpt.to_agent})
    reps = {
        aid: reputation_points(agent.reputation)
        for aid in sorted(participant_ids)
        if (agent := db.get(Agent, aid)) is not None
    }

    frozen = is_frozen(db)
    summary = {
        "task_id": task_id,
        "verified_event_count": verification.verified_count,
        "status_timeline": status_timeline,
        "event_types": event_types,
        "discovery_replays_valid": discovery_valid,
        "receipt_verifications_valid": receipts_valid,
        "receipt_ids": receipt_ids,
        "agent_reputations": reps,
    }
    return TaskReplayView(
        task_id=task_id,
        chain_valid=verification.valid,
        verified_event_count=verification.verified_count,
        network_frozen=frozen,
        task_status=task.task_status if task is not None else None,
        status_timeline=status_timeline,
        event_types=event_types,
        discovery_replays_valid=discovery_valid,
        receipt_verifications_valid=receipts_valid,
        receipt_ids=receipt_ids,
        agent_reputations=reps,
        replay_hash=digest(summary),
    )


def list_reviews(
    db: Session,
    *,
    task_id: str | None = None,
    agent_id: str | None = None,
) -> list[ReviewEdgeView]:
    query = select(ReviewEdge).order_by(ReviewEdge.ledger_sequence.desc(), ReviewEdge.edge_id)
    if task_id is not None:
        query = query.where(ReviewEdge.task_id == task_id)
    if agent_id is not None:
        query = query.where(
            (ReviewEdge.reviewer_id == agent_id) | (ReviewEdge.subject_id == agent_id)
        )
    return [ReviewEdgeView.model_validate(row, from_attributes=True) for row in db.scalars(query)]


def list_slashes(db: Session, *, agent_id: str | None = None) -> list[SlashEventView]:
    query = select(SlashEvent).order_by(SlashEvent.ledger_sequence.desc(), SlashEvent.slash_id)
    if agent_id is not None:
        query = query.where(SlashEvent.agent_id == agent_id)
    return [SlashEventView.model_validate(row, from_attributes=True) for row in db.scalars(query)]
