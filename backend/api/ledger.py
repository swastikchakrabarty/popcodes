import asyncio
from collections.abc import AsyncIterator, Callable

from fastapi import APIRouter, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from backend.core import ledger
from backend.database.models import Event
from backend.database.session import transaction
from backend.dependencies import Limit, Offset, Reader
from backend.schemas.events import EventView, Head, Verification
from backend.schemas.responses import Page
from backend.services.audit import history

router = APIRouter(prefix="/ledger", tags=["audit"])


@router.get("/events")
def events(session: Reader, limit: Limit = 25, offset: Offset = 0) -> Page[EventView]:
    return history(session, limit, offset)


@router.get("/verify")
def verify(session: Reader) -> Verification:
    return ledger.verify_chain(session)


@router.get("/head")
def head(session: Reader) -> Head:
    return ledger.head(session)


@router.get("/stream")
async def stream(
    request: Request,
    after_sequence: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    once: bool = Query(default=False),
) -> StreamingResponse:
    cursor = after_sequence
    last_id = request.headers.get("last-event-id")
    if last_id is not None and last_id.isdigit():
        cursor = max(cursor, int(last_id))

    engine = request.app.state.engine
    settings = request.app.state.settings
    clock: Callable[[], int] = request.app.state.clock
    poll_interval: float = settings.sse_poll_interval_seconds
    keepalive_ms: int = int(settings.sse_keepalive_seconds * 1000)

    async def event_stream() -> AsyncIterator[str]:
        nonlocal cursor
        yield "retry: 3000\n\n"
        last_keepalive = clock()
        while True:
            if await request.is_disconnected():
                break
            with transaction(engine) as db:
                rows = list(
                    db.scalars(
                        select(Event)
                        .where(Event.sequence_number > cursor)
                        .order_by(Event.sequence_number)
                        .limit(limit)
                    )
                )
                batch = [ledger.view(row) for row in rows]
            if batch:
                for item in batch:
                    cursor = item.sequence_number
                    yield (
                        f"id: {item.sequence_number}\n"
                        "event: ledger\n"
                        f"data: {item.model_dump_json()}\n\n"
                    )
                last_keepalive = clock()
            else:
                now = clock()
                if once or now - last_keepalive >= keepalive_ms:
                    yield f'event: heartbeat\ndata: {{"sequence_number": {cursor}}}\n\n'
                    last_keepalive = now
            if once:
                break
            await asyncio.sleep(poll_interval)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
