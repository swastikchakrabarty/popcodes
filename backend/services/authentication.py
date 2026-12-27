"""The shared nonce and audit boundary for both legacy and marketplace actions."""

from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import Engine
from sqlalchemy.orm import Session

from backend.config import Settings, now_ms
from backend.core.auth import authenticate, authorize
from backend.core.canonical import digest
from backend.core.ledger import append, head
from backend.database.models import Agent
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.schemas.envelopes import Accepted, Envelope
from backend.services.bidding import RejectedOffer


@contextmanager
def signed_action(
    session: Session,
    settings: Settings,
    now: int,
    envelope: Envelope,
    route: str | None = None,
    task_id: str | None = None,
    *,
    worker_override: bool = False,
) -> Iterator[Agent]:
    body = envelope.body
    body_hash = digest(body.model_dump())
    worker = worker_override or route in {"heartbeat", "submit_bid", "withdraw_bid"}
    try:
        agent = authenticate(session, envelope, settings, now, worker=worker)
    except Problem as error:
        append(session, "AUTH_REJECTED", body_hash, metadata={"reason": error.code})
        raise
    actor = agent.agent_id
    task = None if route == "heartbeat" else body.task_id
    append(session, "AUTH_ACCEPTED", body_hash, actor=actor, task=task)
    try:
        authorize(session, agent, body, now, route=route)
        if (
            route is None
            and body.action == "submit_bid"
            and "task_specification_hash" in envelope.payload
        ):
            raise Problem(403, "wrong_target", "Marketplace bids require the task bid route")
        if task_id is not None and task_id != body.task_id:
            raise Problem(403, "wrong_target", "Signed target does not match request")
        # Business failures roll back tentative work but retain rejection evidence.
        with session.begin_nested():
            yield agent
            agent.last_accepted_nonce = body.nonce
            agent.updated_at = now
            append(
                session,
                "ACTION_ACCEPTED",
                body.payload_hash,
                actor=actor,
                task=task,
                metadata={
                    "nonce": body.nonce,
                    "scope": body.scope,
                    "action": body.action,
                    "key_epoch": body.key_epoch,
                    "body_hash": body_hash,
                },
            )
    except Problem as error:
        kind = "BID_REJECTED" if route == "submit_bid" else "ACTION_REJECTED"
        metadata: dict[str, str | int] = {"reason": error.code}
        if isinstance(error, RejectedOffer):
            # Only authenticated eligibility failures carry a persistable bid.
            session.add(error.bid)
            metadata.update(
                bid_id=error.bid.bid_id,
                signature_reference=error.bid.signature_reference,
                reasons=error.message,
            )
        append(session, kind, body_hash, actor=actor, task=task, metadata=metadata)
        raise


def admit(engine: Engine, settings: Settings, envelope: Envelope) -> Accepted:
    from backend.services.governance import require_unfrozen

    failure: Problem | None = None
    with transaction(engine, write=True) as session:
        try:
            require_unfrozen(session)
            with signed_action(session, settings, now_ms(), envelope):
                pass
        except Problem as error:
            failure = error
        else:
            event = head(session)
            return Accepted(
                nonce=envelope.body.nonce,
                ledger_sequence=event.sequence_number,
                event_hash=event.event_hash,
            )
    raise failure
