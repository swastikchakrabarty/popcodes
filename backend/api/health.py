from fastapi import APIRouter
from sqlalchemy import select

from backend.database.models import Agent
from backend.dependencies import Reader

router = APIRouter()


@router.get("/health")
def health(session: Reader) -> dict[str, str]:
    session.scalar(select(Agent.agent_id).limit(1))
    return {"status": "ok", "service": "AegisMesh"}
