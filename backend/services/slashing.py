"""Atomic stake locking/release, defect tracking, slashing, and accountable lifecycle transitions."""

from typing import cast
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.database.models import (
    Agent,
    AgentGovernanceState,
    Assignment,
    Bid,
    CapacityReservation,
    Lease,
    SlashEvent,
    StakeReservation,
)
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.governance import SlashPayload, SlashResultView
from backend.schemas.market import Lifecycle
from backend.services.tasks import LIVE_BIDS


def lock_stake(db: Session, agent: Agent, amount: int, now: int) -> None:
    if amount < 0:
        raise Problem(400, "invalid_stake_amount", "Stake lock amount must be non-negative")
    if agent.stake_locked + amount > agent.stake_total:
        raise Problem(409, "INSUFFICIENT_STAKE", "Stake lock exceeds total collateral")
    agent.stake_locked += amount
    agent.updated_at = now


def release_stake(
    db: Session, agent: Agent, amount: int, now: int, *, task_id: str | None = None
) -> int:
    if amount < 0:
        raise Problem(400, "invalid_stake_amount", "Stake release amount must be non-negative")
    released = min(amount, agent.stake_locked)
    agent.stake_locked -= released
    agent.updated_at = now
    if released > 0:
        append(
            db,
            "STAKE_RELEASED",
            digest({"agent_id": agent.agent_id, "amount": released, "task_id": task_id}),
            actor=agent.agent_id,
            task=task_id,
            metadata={"amount": released},
        )
    return released


def _revoke_active_leases(db: Session, agent_id: str, now: int) -> int:
    leases = list(db.scalars(select(Lease).filter_by(agent_id=agent_id, revoked_at=None)))
    for lease in leases:
        lease.revoked_at = now
        append(
            db,
            "LEASE_REVOKED",
            digest(lease.lease_id),
            actor=agent_id,
            metadata={
                "lease_id": lease.lease_id,
                "scope": lease.allowed_scope,
                "operator": "governance",
            },
        )
    return len(leases)


def _purge_routing_and_bids(db: Session, agent: Agent, now: int) -> tuple[int, int]:
    bids = list(
        db.scalars(
            select(Bid)
            .filter_by(agent_id=agent.agent_id)
            .where(Bid.status.in_([*LIVE_BIDS, "SELECTED"]))
        )
    )
    for bid in bids:
        bid.status = "CANCELLED"
        append(
            db,
            "BID_CANCELLED",
            bid.signature_reference,
            actor=agent.agent_id,
            task=bid.task_id,
            metadata={"bid_id": bid.bid_id, "reason": "governance_purge"},
        )
    released_assignments = 0
    for cap in db.scalars(
        select(CapacityReservation).filter_by(agent_id=agent.agent_id, released_at=None)
    ):
        cap.released_at = now
        stake_res = db.get(StakeReservation, cap.task_id)
        if stake_res is not None and stake_res.released_at is None:
            release_stake(db, agent, stake_res.amount, now, task_id=cap.task_id)
            stake_res.released_at = now
        assignment = db.get(Assignment, cap.task_id)
        if assignment is not None and assignment.released_at is None:
            assignment.released_at = now
        released_assignments += 1
    return len(bids), released_assignments


def slash(
    db: Session,
    agent_id: str,
    payload: SlashPayload,
    operator_id: str,
    config: Settings,
    now: int,
) -> SlashResultView:
    agent = require_agent(db, agent_id)
    prev_status = cast(Lifecycle, "REVOKED" if agent.revoked_at is not None else agent.status)
    if prev_status == "REVOKED":
        raise Problem(409, "already_revoked", "Revoked agent cannot be slashed further")

    default_penalty = (
        config.minor_slash_amount if payload.severity == "MINOR" else config.major_slash_amount
    )
    requested = default_penalty if payload.amount is None else payload.amount

    # Release or deduct from task reservation first if slashing a specific task collateral.
    released_locked = 0
    if payload.task_id is not None:
        stake_res = db.get(StakeReservation, payload.task_id)
        assignment = db.get(Assignment, payload.task_id)
        if (
            stake_res is not None
            and assignment is not None
            and assignment.agent_id == agent.agent_id
            and stake_res.released_at is None
        ):
            forfeit = min(requested, stake_res.amount, agent.stake_locked)
            stake_res.amount -= forfeit
            agent.stake_locked -= forfeit
            released_locked = forfeit
            if forfeit > 0:
                append(
                    db,
                    "STAKE_RELEASED",
                    digest({"agent_id": agent_id, "amount": forfeit, "task_id": payload.task_id}),
                    actor=agent_id,
                    task=payload.task_id,
                    metadata={"amount": forfeit},
                )
            if stake_res.amount == 0:
                stake_res.released_at = now
                cap_res = db.get(CapacityReservation, payload.task_id)
                if cap_res is not None and cap_res.released_at is None:
                    cap_res.released_at = now
                assignment.released_at = now

    # Enforce 0 <= stake_locked <= stake_total strictly at service and DB layers.
    available_after_lock_release = agent.stake_total - agent.stake_locked
    if requested > available_after_lock_release + released_locked:
        # Never allow stake_total < stake_locked; release excess locked collateral if needed.
        max_slashed = min(requested, agent.stake_total)
        new_total = agent.stake_total - max_slashed
        if agent.stake_locked > new_total:
            excess_release = agent.stake_locked - new_total
            release_stake(db, agent, excess_release, now, task_id=payload.task_id)
            released_locked += excess_release
        actual_slashed = max_slashed
    else:
        actual_slashed = min(requested, agent.stake_total)

    agent.stake_total -= actual_slashed
    agent.updated_at = now

    gov = db.get(AgentGovernanceState, agent_id)
    if gov is None:
        gov = AgentGovernanceState(agent_id=agent_id, defect_count=0, updated_at=now)
        db.add(gov)
    defect_delta = 1 if payload.severity == "MINOR" else (2 if payload.severity == "MAJOR" else 3)
    gov.defect_count += defect_delta
    gov.last_slashed_at = now
    gov.updated_at = now

    new_status: Lifecycle = prev_status
    if payload.severity == "CRITICAL" or gov.defect_count >= config.revocation_defect_threshold:
        new_status = "REVOKED"
        agent.status = "REVOKED"
        agent.revoked_at = now
        agent.key_epoch += 1
        _revoke_active_leases(db, agent_id, now)
        _purge_routing_and_bids(db, agent, now)
        append(
            db,
            "KEY_REVOKED",
            digest(agent.public_key_ed25519),
            actor=agent_id,
            metadata={"key_epoch": agent.key_epoch, "operator": operator_id},
        )
    elif payload.severity == "MAJOR" or gov.defect_count >= config.quarantine_defect_threshold:
        if prev_status != "QUARANTINED":
            new_status = "QUARANTINED"
            agent.status = "QUARANTINED"
            _revoke_active_leases(db, agent_id, now)
            append(
                db,
                "AGENT_QUARANTINED",
                digest({"agent_id": agent_id, "defects": gov.defect_count}),
                actor=agent_id,
                metadata={"operator": operator_id, "defect_count": gov.defect_count},
            )
    elif gov.defect_count >= config.probation_defect_threshold and prev_status == "ACTIVE":
        new_status = "PROBATION"
        agent.status = "PROBATION"
        append(
            db,
            "AGENT_PROBATED",
            digest({"agent_id": agent_id, "defects": gov.defect_count}),
            actor=agent_id,
            metadata={"operator": operator_id, "defect_count": gov.defect_count},
        )

    slash_id = uuid4().hex
    slash_event = append(
        db,
        "STAKE_SLASHED",
        digest(
            {
                "slash_id": slash_id,
                "agent_id": agent_id,
                "amount": actual_slashed,
                "severity": payload.severity,
                "new_status": new_status,
            }
        ),
        actor=agent_id,
        task=payload.task_id,
        metadata={
            "slash_id": slash_id,
            "amount": actual_slashed,
            "severity": payload.severity,
            "new_status": new_status,
            "operator": operator_id,
        },
    )
    db.add(
        SlashEvent(
            slash_id=slash_id,
            agent_id=agent_id,
            task_id=payload.task_id,
            severity=payload.severity,
            amount=actual_slashed,
            released_locked_amount=released_locked,
            previous_status=prev_status,
            new_status=new_status,
            defect_count=gov.defect_count,
            reason=payload.reason,
            operator_id=operator_id,
            ledger_sequence=slash_event.sequence_number,
            created_at=now,
        )
    )
    db.flush()

    return SlashResultView(
        slash_id=slash_id,
        agent_id=agent_id,
        task_id=payload.task_id,
        severity=payload.severity,
        amount=actual_slashed,
        released_locked_amount=released_locked,
        stake_total=agent.stake_total,
        stake_locked=agent.stake_locked,
        previous_status=prev_status,
        new_status=new_status,
        defect_count=gov.defect_count,
        key_epoch=agent.key_epoch,
        reason=payload.reason,
        ledger_sequence=slash_event.sequence_number,
        created_at=now,
    )
