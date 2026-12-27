from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import digest
from backend.core.crypto import verify
from backend.core.permissions import ACTIONS, MARKET_ACTIONS
from backend.database.models import Agent
from backend.database.repositories import find_lease
from backend.exceptions import Problem
from backend.schemas.envelopes import Body, Envelope


def authenticate(
    session: Session, envelope: Envelope, settings: Settings, now: int, *, worker: bool = False
) -> Agent:
    body = envelope.body
    agent = session.get(Agent, body.agent_id)
    if agent is None:
        raise Problem(401, "unknown_agent", "Agent is not registered")
    if not verify(agent.public_key_ed25519, body.model_dump(), envelope.signature):
        raise Problem(401, "invalid_signature", "Signature verification failed")
    if digest(envelope.payload) != body.payload_hash:
        raise Problem(401, "payload_mismatch", "Payload digest mismatch")
    if body.key_epoch != agent.key_epoch:
        raise Problem(401, "stale_epoch", "Incorrect key epoch")
    if abs(now - body.timestamp_ms) > settings.max_skew_seconds * 1000:
        raise Problem(401, "stale_timestamp", "Timestamp outside allowed window")
    if (
        agent.status != "ACTIVE" and not (worker and agent.status == "PROBATION")
    ) or agent.revoked_at is not None:
        raise Problem(403, "inactive_agent", "Agent is inactive")
    if body.nonce <= agent.last_accepted_nonce:
        raise Problem(409, "replay", "Nonce must strictly increase")
    return agent


def authorize(
    session: Session, agent: Agent, body: Body, now: int, *, route: str | None = None
) -> None:
    expected = ACTIONS.get(body.action) if route is None else MARKET_ACTIONS.get(route)
    if (route is not None and body.action != route) or expected != body.scope:
        raise Problem(403, "scope_mismatch", "Action and scope are not an allowed pair")
    lease = find_lease(session, agent, body.scope)
    if lease is None:
        raise Problem(403, "missing_lease", "Scope is not leased for this key")
    if lease.revoked_at is not None:
        raise Problem(403, "revoked_lease", "Lease was revoked")
    if not lease.issued_at <= now < lease.expires_at:
        raise Problem(403, "expired_lease", "Lease is outside its validity interval")
