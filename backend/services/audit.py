from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.ledger import view
from backend.database.models import Event
from backend.schemas.events import EventView
from backend.schemas.responses import Page


def history(session: Session, limit: int, offset: int, task: str | None = None) -> Page[EventView]:
    query = select(Event).order_by(Event.sequence_number)
    if task is not None:
        query = query.filter_by(task_id=task)
    rows = session.scalars(query.offset(offset).limit(limit + 1)).all()
    return Page(
        items=[view(row) for row in rows[:limit]],
        limit=limit,
        offset=offset,
        has_more=len(rows) > limit,
    )
