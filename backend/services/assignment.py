from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import canonical, digest
from backend.core.discovery import evaluate
from backend.core.ledger import append
from backend.database.models import Agent, Assignment, Bid, CapacityReservation, StakeReservation
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.market import Acceptance, AssignmentView, Contract, Signed
from backend.services.bidding import require_bid, verified_offer
from backend.services.discovery import evidence, latest, snapshot
from backend.services.tasks import LIVE_BIDS, owned, transition


def view(row: Assignment) -> AssignmentView:
    try:
        contract = Contract.model_validate_json(row.contract_json)
    except ValidationError as exc:
        raise Problem(409, "corrupt_contract", "Stored contract digest mismatch") from exc
    if digest(contract.model_dump()) != row.contract_hash:
        raise Problem(409, "corrupt_contract", "Stored contract digest mismatch")
    return AssignmentView(
        assignment_id=row.assignment_id,
        task_id=row.task_id,
        agent_id=row.agent_id,
        bid_id=row.bid_id,
        discovery_id=row.discovery_id,
        contract=contract,
        contract_hash=row.contract_hash,
        assigned_at=row.assigned_at,
        released_at=row.released_at,
    )


def assign(
    db: Session, creator: Agent, signed: Signed[Acceptance], config: Settings, now: int
) -> AssignmentView:
    terms = signed.payload
    task = owned(db, signed.body.task_id, creator, terms.specification_hash)
    if task.task_status != "BIDDING" or db.get(Assignment, task.task_id) is not None:
        raise Problem(409, "not_assignable", "Task must have bids and no prior assignment")
    run = latest(db, task.task_id)
    if (
        run.discovery_id != terms.discovery_id
        or not 0 <= now - run.evaluation_timestamp < config.discovery_ttl_seconds * 1000
    ):
        raise Problem(409, "stale_discovery", "A fresh discovery is required")
    saved = evidence(db, run.discovery_id)
    if saved.decision.contract_terms != terms:
        raise Problem(409, "contract_mismatch", "Signed acceptance must match selected offer")
    fresh = snapshot(db, task, config, now)
    ranking, _ = evaluate(fresh)
    if (
        ranking.selected_agent != terms.selected_agent
        or ranking.rejection_reasons != saved.decision.rejection_reasons
        or fresh.model_copy(update={"evaluation_timestamp": saved.snapshot.evaluation_timestamp})
        != saved.snapshot
    ):
        raise Problem(409, "stale_discovery", "Eligibility or auction inputs changed")
    bid = require_bid(db, terms.bid_id)
    winner = require_agent(db, terms.selected_agent)
    contract = Contract(offer=verified_offer(db, bid), acceptance=signed)
    proof = contract.model_dump()
    row = Assignment(
        task_id=task.task_id,
        assignment_id=uuid4().hex,
        agent_id=winner.agent_id,
        bid_id=bid.bid_id,
        discovery_id=run.discovery_id,
        contract_json=canonical(proof).decode(),
        contract_hash=digest(proof),
        assigned_at=now,
    )
    db.add(row)
    db.flush()
    winner.stake_locked += bid.stake_offered
    winner.updated_at = now
    db.add(StakeReservation(task_id=task.task_id, amount=bid.stake_offered))
    append(
        db,
        "STAKE_RESERVED",
        row.contract_hash,
        task=task.task_id,
        metadata={"amount": bid.stake_offered, "agent_id": winner.agent_id},
    )
    db.add(CapacityReservation(task_id=task.task_id, agent_id=winner.agent_id))
    append(
        db,
        "CAPACITY_RESERVED",
        row.contract_hash,
        task=task.task_id,
        metadata={"agent_id": winner.agent_id, "slots": 1},
    )
    for offer in db.scalars(
        select(Bid).filter_by(task_id=task.task_id).where(Bid.status.in_(LIVE_BIDS))
    ):
        offer.status = "SELECTED" if offer.bid_id == bid.bid_id else "CANCELLED"
    transition(db, task, "ASSIGNED", creator.agent_id, now, "TASK_ASSIGNED")
    return view(row)
