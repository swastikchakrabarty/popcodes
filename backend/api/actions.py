from fastapi import APIRouter

from backend.dependencies import Config, Database
from backend.schemas.envelopes import Accepted, Envelope
from backend.services.authentication import admit

router = APIRouter(tags=["actions"])


@router.post("/actions")
def submit(envelope: Envelope, db: Database, config: Config) -> Accepted:
    """Authenticate and record an action. No task or model is run."""
    return admit(db, config, envelope)
