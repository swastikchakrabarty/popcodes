from sqlalchemy import Engine

from backend.config import Settings, now_ms
from backend.core.auth import authenticate, authorize
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.schemas.envelopes import Accepted, Envelope


def admit(engine: Engine, settings: Settings, envelope: Envelope) -> Accepted:
    body = envelope.body
    body_hash = digest(body.model_dump())
    failure: Problem | None = None
    with transaction(engine, write=True) as session:
        now = now_ms()
        try:
            agent = authenticate(session, envelope, settings, now)
        except Problem as error:
            # A claimed ID is not an authenticated actor or a trusted trace reference.
            append(session, "AUTH_REJECTED", body_hash, metadata={"reason": error.code})
            failure = error
        else:
            actor = agent.agent_id
            append(session, "AUTH_ACCEPTED", body_hash, actor=actor, task=body.task_id)
            try:
                authorize(session, agent, body, now)
            except Problem as error:
                append(
                    session,
                    "ACTION_REJECTED",
                    body_hash,
                    actor=actor,
                    task=body.task_id,
                    metadata={"reason": error.code},
                )
                failure = error
            else:
                agent.last_accepted_nonce = body.nonce
                agent.updated_at = now
                event = append(
                    session,
                    "ACTION_ACCEPTED",
                    body.payload_hash,
                    actor=actor,
                    task=body.task_id,
                    metadata={
                        "nonce": body.nonce,
                        "scope": body.scope,
                        "action": body.action,
                        "key_epoch": body.key_epoch,
                        "body_hash": body_hash,
                    },
                )
                return Accepted(
                    nonce=body.nonce,
                    ledger_sequence=event.sequence_number,
                    event_hash=event.event_hash,
                )
    # Commit audit-only rejections before propagating the HTTP error.
    assert failure is not None
    raise failure
