from fastapi import APIRouter

from backend.dependencies import Limit, Offset, Reader
from backend.schemas.agents import Identifier
from backend.schemas.events import EventView
from backend.schemas.governance import TaskReplayView
from backend.schemas.responses import Page
from backend.services import governance
from backend.services.audit import history

router = APIRouter(tags=["audit"])


@router.get("/trace/{task_id}")
def trace(
    task_id: Identifier, session: Reader, limit: Limit = 25, offset: Offset = 0
) -> Page[EventView]:
    return history(session, limit, offset, task_id)


@router.get("/trace/{task_id}/replay")
def replay(task_id: Identifier, session: Reader) -> TaskReplayView:
    return governance.replay_task(session, task_id)
