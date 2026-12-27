from typing import cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.canonical import canonical, digest
from backend.core.ledger import append
from backend.database.models import (
    Agent,
    Assignment,
    Availability,
    Bid,
    CapacityReservation,
    Requirements,
    StakeReservation,
    Task,
    TaskHistory,
)
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.market import TaskSpec, TaskState, Terms

TRANSITIONS = {
    "DRAFT": {"OPEN", "CANCELLED", "EXPIRED"},
    "OPEN": {"BIDDING", "CANCELLED", "EXPIRED"},
    "BIDDING": {"ASSIGNED", "CANCELLED", "EXPIRED"},
    "ASSIGNED": {"IN_PROGRESS", "CANCELLED", "EXPIRED"},
    "IN_PROGRESS": {"COMPLETED", "FAILED", "CANCELLED", "EXPIRED"},
}
LIVE_BIDS = ("SUBMITTED", "ELIGIBLE")


def require_task(db: Session, task_id: str) -> Task:
    task = db.get(Task, task_id)
    if task is None or db.get(Requirements, task_id) is None:
        raise Problem(404, "task_not_found", "No marketplace task with that ID")
    return task


def owned(db: Session, task_id: str, actor: Agent, spec_hash: str) -> Task:
    task = require_task(db, task_id)
    if task.creator_agent_id != actor.agent_id:
        raise Problem(403, "not_creator", "Only the creator can manage this task")
    if spec_hash != task.specification_hash:
        raise Problem(409, "stale_specification", "Incorrect task specification hash")
    return task


def describe(db: Session, task: Task) -> TaskSpec:
    requirements = db.get_one(Requirements, task.task_id)
    terms = Terms.model_validate_json(requirements.terms_json)
    return TaskSpec(
        **terms.model_dump(),
        task_id=task.task_id,
        creator_agent_id=task.creator_agent_id,
        status=cast(TaskState, task.task_status),
        created_at=task.created_at,
        updated_at=task.updated_at,
        specification_hash=task.specification_hash,
        capability_schema_hash=terms.schema_digest(),
    )


def record(db: Session, task: Task, actor: str | None, kind: str) -> None:
    event = append(
        db,
        kind,
        task.specification_hash,
        actor=actor,
        task=task.task_id,
        metadata={"status": task.task_status},
    )
    db.add(
        TaskHistory(
            sequence=event.sequence_number,
            task_id=task.task_id,
            status=cast(TaskState, task.task_status),
            actor_id=actor,
            changed_at=task.updated_at,
        )
    )


def release(db: Session, task_id: str, now: int) -> None:
    assignment = db.get(Assignment, task_id)
    if assignment is None or assignment.released_at is not None:
        return
    agent = require_agent(db, assignment.agent_id)
    stake = db.get_one(StakeReservation, task_id)
    capacity = db.get_one(CapacityReservation, task_id)
    agent.stake_locked -= stake.amount
    agent.updated_at = now
    assignment.released_at = stake.released_at = capacity.released_at = now
    append(
        db,
        "RESERVATION_RELEASED",
        assignment.contract_hash,
        actor=agent.agent_id,
        task=task_id,
        metadata={"amount": stake.amount, "slots": 1},
    )


def transition(db: Session, task: Task, state: str, actor: str | None, now: int, kind: str) -> None:
    if state not in TRANSITIONS.get(task.task_status, set()):
        raise Problem(409, "invalid_transition", "Task transition is not allowed")
    task.task_status = state
    task.updated_at = now
    if state not in TRANSITIONS:
        release(db, task.task_id, now)
        for bid in db.scalars(
            select(Bid)
            .filter_by(task_id=task.task_id)
            .where(Bid.status.in_([*LIVE_BIDS, "SELECTED"]))
        ):
            bid.status = "EXPIRED" if state == "EXPIRED" else "CANCELLED"
    record(db, task, actor, kind)


def validate_deadlines(terms: Terms, now: int) -> None:
    if terms.bid_deadline <= now or terms.task_deadline - now < terms.maximum_execution_time * 1000:
        raise Problem(400, "invalid_deadline", "Allow time for bidding and execution")


def create(db: Session, actor: Agent, task_id: str, terms: Terms, now: int) -> TaskSpec:
    if db.get(Task, task_id):
        raise Problem(409, "duplicate_task", "Task ID already exists")
    validate_deadlines(terms, now)
    data = terms.model_dump()
    task = Task(
        task_id=task_id,
        task_type=terms.task_type,
        creator_agent_id=actor.agent_id,
        specification_hash=digest(
            {"task_id": task_id, "creator_agent_id": actor.agent_id, "terms": data}
        ),
        task_status="DRAFT",
        created_at=now,
        updated_at=now,
    )
    db.add(task)
    db.flush()
    db.add(
        Requirements(
            task_id=task_id,
            terms_json=canonical(data).decode(),
            bid_deadline=terms.bid_deadline,
            task_deadline=terms.task_deadline,
        )
    )
    record(db, task, actor.agent_id, "TASK_CREATED")
    return describe(db, task)


def expire(db: Session, now: int, offline_seconds: int) -> None:
    """Process due transitions lazily under the caller's writer lock."""
    stale = (
        select(Availability)
        .where(
            Availability.offline_recorded.is_(False),
            Availability.last_heartbeat <= now - offline_seconds * 1000,
        )
        .order_by(Availability.agent_id)
    )
    for state in db.scalars(stale):
        state.offline_recorded = True
        append(db, "AGENT_OFFLINE", digest(state.last_heartbeat), actor=state.agent_id)
    due = (
        select(Task)
        .join(Requirements)
        .where(Task.task_status.in_(list(TRANSITIONS)), Requirements.task_deadline <= now)
        .order_by(Task.task_id)
    )
    for task in db.scalars(due):
        transition(db, task, "EXPIRED", None, now, "TASK_EXPIRED")
    for bid in db.scalars(
        select(Bid).where(Bid.status.in_(LIVE_BIDS), Bid.expires_at <= now).order_by(Bid.bid_id)
    ):
        bid.status = "EXPIRED"
        append(
            db,
            "BID_EXPIRED",
            bid.signature_reference,
            task=bid.task_id,
            metadata={"bid_id": bid.bid_id},
        )
