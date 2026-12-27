"""Timestamps are UTC Unix milliseconds. Only integer units are used for stake."""

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Enrollment(Base):
    """Local operator approval binds an owner to a particular agent and key."""

    __tablename__ = "enrollments"

    agent_id: Mapped[str] = mapped_column(primary_key=True)
    owner_id: Mapped[str] = mapped_column(index=True)
    public_key_ed25519: Mapped[str] = mapped_column(unique=True)
    scopes_json: Mapped[str]
    created_at: Mapped[int]


class Challenge(Base):
    __tablename__ = "registration_challenges"

    challenge: Mapped[str] = mapped_column(primary_key=True)
    statement_hash: Mapped[str]
    expires_at: Mapped[int] = mapped_column(index=True)
    consumed_at: Mapped[int | None]


class Agent(Base):
    __tablename__ = "agents"
    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE','PROBATION','QUARANTINED','REVOKED')"),
        CheckConstraint("reputation BETWEEN 0 AND 1"),
        CheckConstraint("typeof(stake_total) = 'integer' AND stake_total >= 0"),
        CheckConstraint(
            "typeof(stake_locked) = 'integer' AND stake_locked BETWEEN 0 AND stake_total"
        ),
        CheckConstraint("last_accepted_nonce >= 0 AND key_epoch > 0"),
    )

    agent_id: Mapped[str] = mapped_column(ForeignKey("enrollments.agent_id"), primary_key=True)
    owner_id: Mapped[str] = mapped_column(index=True)
    display_name: Mapped[str]
    public_key_ed25519: Mapped[str] = mapped_column(unique=True)
    key_epoch: Mapped[int] = mapped_column(default=1)
    status: Mapped[str] = mapped_column(default="ACTIVE", index=True)
    reputation: Mapped[float] = mapped_column(default=0.0)
    stake_total: Mapped[int] = mapped_column(default=0)
    stake_locked: Mapped[int] = mapped_column(default=0)
    last_accepted_nonce: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[int]
    updated_at: Mapped[int]
    revoked_at: Mapped[int | None]


class Capability(Base):
    __tablename__ = "capabilities"
    __table_args__ = (UniqueConstraint("agent_id", "capability_name"),)

    capability_id: Mapped[str] = mapped_column(primary_key=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"))
    capability_name: Mapped[str] = mapped_column(index=True)
    input_schema_hash: Mapped[str]
    output_schema_hash: Mapped[str]
    created_at: Mapped[int]


class Lease(Base):
    __tablename__ = "capability_leases"
    __table_args__ = (
        UniqueConstraint("agent_id", "allowed_scope", "key_epoch"),
        CheckConstraint("expires_at > issued_at AND key_epoch > 0"),
    )

    lease_id: Mapped[str] = mapped_column(primary_key=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"))
    allowed_scope: Mapped[str]
    issued_at: Mapped[int]
    expires_at: Mapped[int] = mapped_column(index=True)
    revoked_at: Mapped[int | None]
    key_epoch: Mapped[int]


class Task(Base):
    __tablename__ = "tasks"

    task_id: Mapped[str] = mapped_column(primary_key=True)
    task_type: Mapped[str]
    task_status: Mapped[str] = mapped_column(index=True)
    creator_agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    specification_hash: Mapped[str]
    created_at: Mapped[int]
    updated_at: Mapped[int]


class Event(Base):
    __tablename__ = "events"

    sequence_number: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    event_type: Mapped[str] = mapped_column(index=True)
    actor_id: Mapped[str | None] = mapped_column(index=True)
    task_id: Mapped[str | None] = mapped_column(index=True)
    previous_hash: Mapped[str]
    payload_hash: Mapped[str]
    event_hash: Mapped[str] = mapped_column(unique=True)
    metadata_json: Mapped[str] = mapped_column("metadata")
    timestamp: Mapped[int]


class Receipt(Base):
    __tablename__ = "receipts"

    receipt_id: Mapped[str] = mapped_column(primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), index=True)
    from_agent: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    to_agent: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    artifact_hash: Mapped[str]
    verifier_verdict_hash: Mapped[str]
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"), unique=True)
    created_at: Mapped[int]
