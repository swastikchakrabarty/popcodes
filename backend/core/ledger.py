import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import now_ms
from backend.core.canonical import canonical, digest, sha256
from backend.database.models import Event
from backend.schemas.events import EventView, Head, Verification

GENESIS = sha256(b"aegismesh.ledger.v1.genesis")


def head(session: Session) -> Head:
    last = session.scalar(select(Event).order_by(Event.sequence_number.desc()).limit(1))
    if last is None:
        return Head(sequence_number=0, event_hash=GENESIS)
    return Head(sequence_number=last.sequence_number, event_hash=last.event_hash)


def view(event: Event) -> EventView:
    return EventView(
        sequence_number=event.sequence_number,
        event_type=event.event_type,
        actor_id=event.actor_id,
        task_id=event.task_id,
        previous_hash=event.previous_hash,
        payload_hash=event.payload_hash,
        metadata=json.loads(event.metadata_json),
        timestamp=event.timestamp,
        event_hash=event.event_hash,
    )


def append(
    session: Session,
    event_type: str,
    payload_hash: str,
    *,
    actor: str | None = None,
    task: str | None = None,
    metadata: dict[str, str | int] | None = None,
) -> Event:
    """Caller owns an IMMEDIATE transaction including any associated state changes."""
    previous = head(session)
    row = Event(
        sequence_number=previous.sequence_number + 1,
        previous_hash=previous.event_hash,
        event_type=event_type,
        actor_id=actor,
        task_id=task,
        payload_hash=payload_hash,
        metadata_json=canonical(metadata or {}).decode(),
        timestamp=now_ms(),
        event_hash=GENESIS,
    )
    row.event_hash = digest(view(row).model_dump(exclude={"event_hash"}))
    session.add(row)
    session.flush()
    return row


def verify_chain(session: Session) -> Verification:
    previous = GENESIS
    count = 0
    query = select(Event).order_by(Event.sequence_number).execution_options(yield_per=256)
    for row in session.scalars(query):
        try:
            event = view(row)
            valid = (
                event.sequence_number == count + 1
                and event.previous_hash == previous
                and canonical(event.metadata).decode() == row.metadata_json
                and digest(event.model_dump(exclude={"event_hash"})) == event.event_hash
            )
        except (ValueError, TypeError, RecursionError):
            valid = False
        if not valid:
            return Verification(valid=False, verified_count=count, first_invalid=count + 1)
        count += 1
        previous = row.event_hash
    return Verification(valid=True, verified_count=count)
