"""Timestamps are UTC Unix milliseconds. Only integer units are used for stake."""

from sqlalchemy import CheckConstraint, ForeignKey, Index, UniqueConstraint, text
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


class Availability(Base):
    __tablename__ = "agent_availability"
    __table_args__ = (CheckConstraint("maximum_concurrency >= 0"),)

    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), primary_key=True)
    maximum_concurrency: Mapped[int]
    draining: Mapped[bool] = mapped_column(default=False)
    last_heartbeat: Mapped[int | None] = mapped_column(index=True)
    heartbeat_epoch: Mapped[int | None]
    offline_recorded: Mapped[bool] = mapped_column(default=True)


class Heartbeat(Base):
    __tablename__ = "heartbeats"
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), primary_key=True)
    nonce: Mapped[int] = mapped_column(primary_key=True)
    key_epoch: Mapped[int]
    received_at: Mapped[int] = mapped_column(index=True)
    signature_reference: Mapped[str]


class Requirements(Base):
    """Separate immutable terms keep legacy task and receipt rows intact."""

    __tablename__ = "task_requirements"
    __table_args__ = (CheckConstraint("bid_deadline < task_deadline"),)

    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), primary_key=True)
    terms_json: Mapped[str]
    bid_deadline: Mapped[int] = mapped_column(index=True)
    task_deadline: Mapped[int] = mapped_column(index=True)


class TaskHistory(Base):
    __tablename__ = "task_history"
    sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), index=True)
    status: Mapped[str]
    changed_at: Mapped[int]
    actor_id: Mapped[str | None] = mapped_column(ForeignKey("agents.agent_id"))


class Bid(Base):
    __tablename__ = "bids"
    __table_args__ = (
        Index(
            "uq_live_bid",
            "task_id",
            "agent_id",
            unique=True,
            sqlite_where=text("status IN ('SUBMITTED','ELIGIBLE','SELECTED')"),
        ),
        CheckConstraint("stake_offered >= 0 AND proposed_execution_time > 0"),
        CheckConstraint(
            "status IN ('SUBMITTED','ELIGIBLE','REJECTED','WITHDRAWN','SELECTED','CANCELLED','EXPIRED')"
        ),
    )

    bid_id: Mapped[str] = mapped_column(primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), index=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    agent_key_epoch: Mapped[int]
    task_specification_hash: Mapped[str]
    proposed_execution_time: Mapped[int]
    stake_offered: Mapped[int]
    capability_schema_hash: Mapped[str]
    submitted_at: Mapped[int]
    auth_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"), unique=True)
    expires_at: Mapped[int] = mapped_column(index=True)
    status: Mapped[str]
    signature_reference: Mapped[str] = mapped_column(unique=True)
    signed_offer: Mapped[str]


class DiscoveryRun(Base):
    __tablename__ = "discovery_runs"
    run_number: Mapped[int] = mapped_column(primary_key=True)
    discovery_id: Mapped[str] = mapped_column(unique=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), index=True)
    evaluation_timestamp: Mapped[int]
    snapshot_json: Mapped[str]
    result_json: Mapped[str]
    decision_hash: Mapped[str]
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"), unique=True)


class CandidateEvaluation(Base):
    __tablename__ = "discovery_candidate_evaluations"
    discovery_id: Mapped[str] = mapped_column(
        ForeignKey("discovery_runs.discovery_id"), primary_key=True
    )
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), primary_key=True)
    evaluation_json: Mapped[str]
    score: Mapped[int | None] = mapped_column(index=True)


class Assignment(Base):
    __tablename__ = "task_assignments"
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), primary_key=True)
    assignment_id: Mapped[str] = mapped_column(unique=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    discovery_id: Mapped[str] = mapped_column(
        ForeignKey("discovery_runs.discovery_id"), unique=True
    )
    bid_id: Mapped[str] = mapped_column(ForeignKey("bids.bid_id"), unique=True)
    contract_json: Mapped[str]
    contract_hash: Mapped[str] = mapped_column(unique=True)
    assigned_at: Mapped[int]
    released_at: Mapped[int | None]


class StakeReservation(Base):
    __tablename__ = "stake_reservations"
    __table_args__ = (CheckConstraint("amount >= 0 AND typeof(amount) = 'integer'"),)
    task_id: Mapped[str] = mapped_column(ForeignKey("task_assignments.task_id"), primary_key=True)
    amount: Mapped[int]
    released_at: Mapped[int | None]


class CapacityReservation(Base):
    __tablename__ = "capacity_reservations"
    task_id: Mapped[str] = mapped_column(ForeignKey("task_assignments.task_id"), primary_key=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    released_at: Mapped[int | None] = mapped_column(index=True)


class AuditExecution(Base):
    __tablename__ = "audit_executions"
    __table_args__ = (
        CheckConstraint("status IN ('IN_PROGRESS','COMPLETED','FAILED')"),
        CheckConstraint("retry_count BETWEEN 0 AND 1"),
        CheckConstraint(
            "memo_status IS NULL OR memo_status IN ('COMPLETE','INSUFFICIENT_EVIDENCE')"
        ),
    )

    execution_id: Mapped[str] = mapped_column(primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), index=True)
    assignment_id: Mapped[str] = mapped_column(
        ForeignKey("task_assignments.assignment_id"), unique=True
    )
    adapter_name: Mapped[str]
    status: Mapped[str] = mapped_column(index=True)
    primary_scout_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"))
    final_scout_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"))
    verifier_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"))
    synthesizer_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"))
    backup_escalated: Mapped[bool] = mapped_column(default=False)
    retry_count: Mapped[int] = mapped_column(default=0)
    source_sha256: Mapped[str]
    memo_status: Mapped[str | None]
    failure_reason: Mapped[str | None]
    memo_json: Mapped[str | None]
    started_at: Mapped[int]
    completed_at: Mapped[int | None]


class AuditStep(Base):
    __tablename__ = "audit_steps"
    __table_args__ = (
        UniqueConstraint("execution_id", "attempt", "stage"),
        CheckConstraint("attempt BETWEEN 1 AND 2"),
        CheckConstraint("stage IN ('SCOUT','VERIFIER','SYNTHESIZER')"),
    )

    step_id: Mapped[str] = mapped_column(primary_key=True)
    execution_id: Mapped[str] = mapped_column(
        ForeignKey("audit_executions.execution_id"), index=True
    )
    attempt: Mapped[int]
    stage: Mapped[str]
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    status: Mapped[str]
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"))
    created_at: Mapped[int]


class AuditArtifact(Base):
    __tablename__ = "audit_artifacts"
    __table_args__ = (CheckConstraint("artifact_type IN ('CLAIM_SET','VERDICT_SET','RISK_MEMO')"),)

    artifact_id: Mapped[str] = mapped_column(primary_key=True)
    execution_id: Mapped[str] = mapped_column(
        ForeignKey("audit_executions.execution_id"), index=True
    )
    step_id: Mapped[str] = mapped_column(ForeignKey("audit_steps.step_id"), unique=True)
    artifact_type: Mapped[str]
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    artifact_hash: Mapped[str]
    payload_json: Mapped[str]
    signature_reference: Mapped[str | None]
    created_at: Mapped[int]


class ReceiptProof(Base):
    __tablename__ = "receipt_proofs"

    receipt_id: Mapped[str] = mapped_column(ForeignKey("receipts.receipt_id"), primary_key=True)
    execution_id: Mapped[str] = mapped_column(
        ForeignKey("audit_executions.execution_id"), index=True
    )
    receipt_hash: Mapped[str] = mapped_column(unique=True)
    payload_json: Mapped[str]
    from_signature_reference: Mapped[str | None]
    verdict_signature_reference: Mapped[str | None]


class OperatorPrincipal(Base):
    __tablename__ = "operator_principals"
    __table_args__ = (CheckConstraint("last_accepted_nonce >= 0"),)

    operator_id: Mapped[str] = mapped_column(primary_key=True)
    public_key_ed25519: Mapped[str] = mapped_column(unique=True)
    last_accepted_nonce: Mapped[int] = mapped_column(default=0)
    created_at: Mapped[int]
    revoked_at: Mapped[int | None] = mapped_column(default=None)


class NetworkGovernance(Base):
    __tablename__ = "network_governance"
    __table_args__ = (CheckConstraint("singleton_id = 1"),)

    singleton_id: Mapped[int] = mapped_column(primary_key=True, default=1)
    frozen: Mapped[bool] = mapped_column(default=False)
    reason: Mapped[str | None]
    updated_by: Mapped[str | None]
    updated_at: Mapped[int]


class AgentGovernanceState(Base):
    __tablename__ = "agent_governance_state"
    __table_args__ = (CheckConstraint("defect_count >= 0"),)

    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), primary_key=True)
    defect_count: Mapped[int] = mapped_column(default=0)
    last_slashed_at: Mapped[int | None]
    updated_at: Mapped[int]


class ReviewEdge(Base):
    __tablename__ = "review_edges"
    __table_args__ = (
        CheckConstraint("rating_bp BETWEEN 0 AND 10000"),
        CheckConstraint("effective_weight_bp BETWEEN 0 AND 10000"),
    )

    edge_id: Mapped[str] = mapped_column(primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.task_id"), index=True)
    reviewer_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    subject_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    receipt_id: Mapped[str | None]
    rating_bp: Mapped[int]
    effective_weight_bp: Mapped[int]
    verified: Mapped[bool]
    self_cluster_penalized: Mapped[bool]
    rejection_reason: Mapped[str | None]
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"))
    created_at: Mapped[int]


class ReputationHistory(Base):
    __tablename__ = "reputation_history"
    __table_args__ = (
        CheckConstraint("previous_reputation BETWEEN 0 AND 1"),
        CheckConstraint("new_reputation BETWEEN 0 AND 1"),
        CheckConstraint("score_bp BETWEEN 0 AND 10000"),
    )

    history_id: Mapped[str] = mapped_column(primary_key=True)
    run_id: Mapped[str] = mapped_column(index=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    previous_reputation: Mapped[float]
    new_reputation: Mapped[float]
    score_bp: Mapped[int]
    verified_edge_count: Mapped[int]
    rejected_edge_count: Mapped[int]
    self_cluster_penalized: Mapped[bool]
    reason: Mapped[str]
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"))
    recorded_at: Mapped[int]


class SlashEvent(Base):
    __tablename__ = "slash_events"
    __table_args__ = (
        CheckConstraint("severity IN ('MINOR','MAJOR','CRITICAL')"),
        CheckConstraint("amount >= 0 AND released_locked_amount >= 0 AND defect_count >= 0"),
    )

    slash_id: Mapped[str] = mapped_column(primary_key=True)
    agent_id: Mapped[str] = mapped_column(ForeignKey("agents.agent_id"), index=True)
    task_id: Mapped[str | None]
    severity: Mapped[str]
    amount: Mapped[int]
    released_locked_amount: Mapped[int]
    previous_status: Mapped[str]
    new_status: Mapped[str]
    defect_count: Mapped[int]
    reason: Mapped[str]
    operator_id: Mapped[str] = mapped_column(ForeignKey("operator_principals.operator_id"))
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"), unique=True)
    created_at: Mapped[int]


class OperatorAuditAction(Base):
    __tablename__ = "operator_audit_actions"

    action_id: Mapped[str] = mapped_column(primary_key=True)
    operator_id: Mapped[str] = mapped_column(
        ForeignKey("operator_principals.operator_id"), index=True
    )
    action_type: Mapped[str]
    target_id: Mapped[str | None]
    payload_hash: Mapped[str]
    ledger_sequence: Mapped[int] = mapped_column(ForeignKey("events.sequence_number"), unique=True)
    created_at: Mapped[int]
