from fastapi import APIRouter

from backend.core import ledger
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
