from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import canonical, digest
from backend.core.crypto import verify
from backend.core.eligibility import reasons
from backend.core.ledger import append, head
from backend.database.models import Agent, Bid, Task
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.market import BidView, Offer, Signed
from backend.services.registry import profiles
from backend.services.tasks import LIVE_BIDS, describe, require_task, transition


class RejectedOffer(Problem):
    """Authenticated, structurally valid bid that failed business rules."""

    def __init__(self, bid: Bid, failures: list[str]) -> None:
        super().__init__(
            403 if "INVALID_BID" not in failures else 409, failures[0], ", ".join(failures)
        )
        self.bid = bid


def require_bid(db: Session, bid_id: str) -> Bid:
    bid = db.get(Bid, bid_id)
    if bid is None:
        raise Problem(404, "bid_not_found", "Unknown bid")
    return bid


def view(bid: Bid) -> BidView:
    return BidView.model_validate(bid, from_attributes=True)


def verified_offer(db: Session, bid: Bid) -> Signed[Offer]:
    """Re-check the persisted proof against both indexed terms and the registered key."""
    try:
        signed = Signed[Offer].model_validate_json(bid.signed_offer)
    except ValidationError as exc:
        raise Problem(409, "invalid_bid_proof", "Bid evidence does not match its terms") from exc
    body = signed.body
    key = require_agent(db, bid.agent_id).public_key_ed25519
    if (
        body.agent_id != bid.agent_id
        or body.task_id != bid.task_id
        or body.key_epoch != bid.agent_key_epoch
        or body.action != "submit_bid"
        or body.scope != "submit:bid"
        or signed.payload.model_dump() != view(bid).model_dump(include=set(Offer.model_fields))
        or digest(signed.payload.model_dump()) != body.payload_hash
        or digest(signed.model_dump()) != bid.signature_reference
        or not verify(key, body.model_dump(), signed.signature)
    ):
        raise Problem(409, "invalid_bid_proof", "Bid evidence does not match its terms")
    return signed


def open_task(db: Session, task_id: str) -> Task:
    task = require_task(db, task_id)
    if task.task_status not in {"OPEN", "BIDDING"}:
        raise Problem(409, "closed_task", "Task is not accepting bids or discovery")
    return task


def submit(db: Session, agent: Agent, signed: Signed[Offer], config: Settings, now: int) -> BidView:
    task = open_task(db, signed.body.task_id)
    spec = describe(db, task)
    if now >= spec.bid_deadline:
        raise Problem(409, "bidding_closed", "Bidding deadline has passed")
    if db.scalar(
        select(Bid)
        .filter_by(task_id=task.task_id, agent_id=agent.agent_id)
        .where(Bid.status.in_(LIVE_BIDS))
    ):
        raise Problem(409, "duplicate_bid", "Withdraw the current bid before bidding again")
    ref = digest(signed.model_dump())
    if db.scalar(select(Bid).filter_by(signature_reference=ref)) is not None:
        raise Problem(409, "already_decided", "Submit a fresh signed offer")
    bid = Bid(
        **signed.payload.model_dump(),
        bid_id=uuid4().hex,
        task_id=task.task_id,
        agent_id=agent.agent_id,
        agent_key_epoch=agent.key_epoch,
        submitted_at=now,
        auth_sequence=head(db).sequence_number,
        status="SUBMITTED",
        signature_reference=ref,
        signed_offer=canonical(signed.model_dump()).decode(),
    )
    candidate = profiles(db, config, now, agent.agent_id)[0]
    candidate.bid = view(bid)
    failures = reasons(spec, require_agent(db, task.creator_agent_id).owner_id, candidate, now)
    if failures:
        bid.status = "REJECTED"
        raise RejectedOffer(bid, failures)
    db.add(bid)
    bid.status = "ELIGIBLE"
    append(
        db,
        "BID_SUBMITTED",
        ref,
        actor=agent.agent_id,
        task=task.task_id,
        metadata={"bid_id": bid.bid_id},
    )
    if task.task_status == "OPEN":
        transition(db, task, "BIDDING", agent.agent_id, now, "BIDDING_STARTED")
    return view(bid)


def withdraw(db: Session, agent: Agent, bid_id: str, task_id: str) -> BidView:
    bid = require_bid(db, bid_id)
    if (
        bid.agent_id != agent.agent_id
        or bid.task_id != task_id
        or bid.agent_key_epoch != agent.key_epoch
    ):
        raise Problem(403, "not_bidder", "Only the original bidder may withdraw")
    open_task(db, task_id)
    if bid.status not in LIVE_BIDS:
        raise Problem(409, "inactive_bid", "Bid cannot be withdrawn")
    bid.status = "WITHDRAWN"
    append(
        db,
        "BID_WITHDRAWN",
        bid.signature_reference,
        actor=agent.agent_id,
        task=task_id,
        metadata={"bid_id": bid_id},
    )
    return view(bid)
