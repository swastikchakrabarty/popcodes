import json
import secrets
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings, now_ms
from backend.core.canonical import canonical, digest
from backend.core.crypto import verify
from backend.core.ledger import append
from backend.core.permissions import GRANTABLE
from backend.database.models import Agent, Capability, Challenge, Enrollment, Lease
from backend.exceptions import Problem
from backend.schemas.agents import Identity, Intent, Registration, Statement


def enroll(session: Session, identity: Identity, scopes: set[str]) -> None:
    if not scopes or not scopes <= GRANTABLE:
        raise Problem(403, "invalid_grant", "Only known agent scopes may be granted")
    existing = session.scalar(
        select(Enrollment).where(
            (Enrollment.agent_id == identity.agent_id)
            | (Enrollment.public_key_ed25519 == identity.public_key_ed25519)
        )
    )
    if existing:
        raise Problem(409, "already_enrolled", "Identity or public key already enrolled")
    session.add(
        Enrollment(
            **identity.model_dump(),
            scopes_json=canonical(sorted(scopes)).decode(),
            created_at=now_ms(),
        )
    )
    append(
        session,
        "OWNER_ENROLLED",
        digest({"identity": identity.model_dump(), "scopes": sorted(scopes)}),
        metadata={"agent_id": identity.agent_id, "operator": "local"},
    )


def issue(session: Session, intent: Intent, settings: Settings) -> Statement:
    statement = Statement(
        **intent.model_dump(),
        purpose="aegismesh.register.v1",
        challenge=secrets.token_hex(32),
        expires_at=now_ms() + settings.challenge_seconds * 1000,
    )
    session.add(
        Challenge(
            challenge=statement.challenge,
            statement_hash=digest(statement.model_dump()),
            expires_at=statement.expires_at,
        )
    )
    return statement


def register(session: Session, request: Registration, settings: Settings) -> Agent:
    data = request.statement
    now = now_ms()
    challenge = session.get(Challenge, data.challenge)
    if challenge is None or challenge.statement_hash != digest(data.model_dump()):
        raise Problem(401, "invalid_challenge", "Challenge or statement mismatch")
    if challenge.consumed_at is not None:
        raise Problem(409, "challenge_used", "Challenge has already been used")
    if now >= challenge.expires_at:
        raise Problem(401, "challenge_expired", "Challenge expired")
    if not verify(data.public_key_ed25519, data.model_dump(), request.signature):
        raise Problem(401, "invalid_signature", "Proof of possession failed")

    if session.get(Agent, data.agent_id):
        raise Problem(409, "duplicate_agent", "Agent identifier already registered")
    if session.scalar(select(Agent).filter_by(public_key_ed25519=data.public_key_ed25519)):
        raise Problem(409, "duplicate_key", "Public key already registered")
    approval = session.get(Enrollment, data.agent_id)
    if (
        approval is None
        or approval.owner_id != data.owner_id
        or approval.public_key_ed25519 != data.public_key_ed25519
    ):
        raise Problem(403, "owner_not_approved", "No matching operator approval")
    requested = {c.capability_name for c in data.capabilities}
    if not requested <= GRANTABLE.intersection(json.loads(approval.scopes_json)):
        raise Problem(403, "scope_denied", "Requested capabilities exceed approval")

    challenge.consumed_at = now
    agent = Agent(
        agent_id=data.agent_id,
        owner_id=data.owner_id,
        display_name=data.display_name,
        public_key_ed25519=data.public_key_ed25519,
        created_at=now,
        updated_at=now,
    )
    session.add(agent)
    session.flush()
    append(session, "AGENT_REGISTERED", challenge.statement_hash, actor=data.agent_id)
    for item in data.capabilities:
        session.add(
            Capability(
                capability_id=uuid4().hex,
                agent_id=data.agent_id,
                created_at=now,
                **item.model_dump(),
            )
        )
        lease = Lease(
            lease_id=uuid4().hex,
            agent_id=data.agent_id,
            allowed_scope=item.capability_name,
            key_epoch=agent.key_epoch,
            issued_at=now,
            expires_at=now + settings.lease_seconds * 1000,
        )
        session.add(lease)
        append(
            session,
            "LEASE_GRANTED",
            digest(item.model_dump()),
            actor=data.agent_id,
            metadata={
                "scope": lease.allowed_scope,
                "lease_id": lease.lease_id,
                "expires_at": lease.expires_at,
                "key_epoch": lease.key_epoch,
            },
        )
    return agent
