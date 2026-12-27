"""Local operator only. No administrative HTTP endpoint exists."""

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import now_ms
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.database.models import Lease
from backend.database.repositories import require_agent
from backend.exceptions import Problem


def revoke(session: Session, agent_id: str, scope: str | None = None) -> None:
    agent = require_agent(session, agent_id)
    if agent.revoked_at is not None:
        raise Problem(409, "already_revoked", "Key already revoked")
    query = select(Lease).filter_by(agent_id=agent_id, revoked_at=None)
    if scope is not None:
        query = query.filter_by(allowed_scope=scope)
    leases = session.scalars(query).all()
    if scope is not None and not leases:
        raise Problem(404, "no_lease", "No matching unrevoked lease")
    now = now_ms()
    for lease in leases:
        lease.revoked_at = now
        append(
            session,
            "LEASE_REVOKED",
            digest(lease.lease_id),
            actor=agent_id,
            metadata={
                "lease_id": lease.lease_id,
                "scope": lease.allowed_scope,
                "operator": "local",
            },
        )
    if scope is None:
        agent.status = "REVOKED"
        agent.updated_at = agent.revoked_at = now
        append(
            session,
            "KEY_REVOKED",
            digest(agent.public_key_ed25519),
            actor=agent_id,
            metadata={"key_epoch": agent.key_epoch, "operator": "local"},
        )
