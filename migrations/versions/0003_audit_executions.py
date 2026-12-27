"""audit_executions

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-27 16:50:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema with Phase 3 execution DAG, artifacts, and receipt proof tables."""
    op.create_table(
        "audit_executions",
        sa.Column("execution_id", sa.String(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("assignment_id", sa.String(), nullable=False),
        sa.Column("adapter_name", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("primary_scout_id", sa.String(), nullable=False),
        sa.Column("final_scout_id", sa.String(), nullable=False),
        sa.Column("verifier_id", sa.String(), nullable=False),
        sa.Column("synthesizer_id", sa.String(), nullable=False),
        sa.Column("backup_escalated", sa.Boolean(), nullable=False),
        sa.Column("retry_count", sa.Integer(), nullable=False),
        sa.Column("source_sha256", sa.String(), nullable=False),
        sa.Column("memo_status", sa.String(), nullable=True),
        sa.Column("failure_reason", sa.String(), nullable=True),
        sa.Column("memo_json", sa.String(), nullable=True),
        sa.Column("started_at", sa.Integer(), nullable=False),
        sa.Column("completed_at", sa.Integer(), nullable=True),
        sa.CheckConstraint("status IN ('IN_PROGRESS','COMPLETED','FAILED')"),
        sa.CheckConstraint("retry_count BETWEEN 0 AND 1"),
        sa.CheckConstraint(
            "memo_status IS NULL OR memo_status IN ('COMPLETE','INSUFFICIENT_EVIDENCE')"
        ),
        sa.ForeignKeyConstraint(["assignment_id"], ["task_assignments.assignment_id"]),
        sa.ForeignKeyConstraint(["final_scout_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["primary_scout_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["synthesizer_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.task_id"]),
        sa.ForeignKeyConstraint(["verifier_id"], ["agents.agent_id"]),
        sa.PrimaryKeyConstraint("execution_id"),
        sa.UniqueConstraint("assignment_id"),
    )
    with op.batch_alter_table("audit_executions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_audit_executions_status"), ["status"], unique=False)
        batch_op.create_index(batch_op.f("ix_audit_executions_task_id"), ["task_id"], unique=False)

    op.create_table(
        "audit_steps",
        sa.Column("step_id", sa.String(), nullable=False),
        sa.Column("execution_id", sa.String(), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("stage", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("attempt BETWEEN 1 AND 2"),
        sa.CheckConstraint("stage IN ('SCOUT','VERIFIER','SYNTHESIZER')"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["execution_id"], ["audit_executions.execution_id"]),
        sa.ForeignKeyConstraint(["ledger_sequence"], ["events.sequence_number"]),
        sa.PrimaryKeyConstraint("step_id"),
        sa.UniqueConstraint("execution_id", "attempt", "stage"),
    )
    with op.batch_alter_table("audit_steps", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_audit_steps_agent_id"), ["agent_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_audit_steps_execution_id"), ["execution_id"], unique=False
        )

    op.create_table(
        "audit_artifacts",
        sa.Column("artifact_id", sa.String(), nullable=False),
        sa.Column("execution_id", sa.String(), nullable=False),
        sa.Column("step_id", sa.String(), nullable=False),
        sa.Column("artifact_type", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("artifact_hash", sa.String(), nullable=False),
        sa.Column("payload_json", sa.String(), nullable=False),
        sa.Column("signature_reference", sa.String(), nullable=True),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("artifact_type IN ('CLAIM_SET','VERDICT_SET','RISK_MEMO')"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["execution_id"], ["audit_executions.execution_id"]),
        sa.ForeignKeyConstraint(["step_id"], ["audit_steps.step_id"]),
        sa.PrimaryKeyConstraint("artifact_id"),
        sa.UniqueConstraint("step_id"),
    )
    with op.batch_alter_table("audit_artifacts", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_audit_artifacts_agent_id"), ["agent_id"], unique=False)
        batch_op.create_index(
            batch_op.f("ix_audit_artifacts_execution_id"), ["execution_id"], unique=False
        )

    op.create_table(
        "receipt_proofs",
        sa.Column("receipt_id", sa.String(), nullable=False),
        sa.Column("execution_id", sa.String(), nullable=False),
        sa.Column("receipt_hash", sa.String(), nullable=False),
        sa.Column("payload_json", sa.String(), nullable=False),
        sa.Column("from_signature_reference", sa.String(), nullable=True),
        sa.Column("verdict_signature_reference", sa.String(), nullable=True),
        sa.ForeignKeyConstraint(["execution_id"], ["audit_executions.execution_id"]),
        sa.ForeignKeyConstraint(["receipt_id"], ["receipts.receipt_id"]),
        sa.PrimaryKeyConstraint("receipt_id"),
        sa.UniqueConstraint("receipt_hash"),
    )
    with op.batch_alter_table("receipt_proofs", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_receipt_proofs_execution_id"), ["execution_id"], unique=False
        )


def downgrade() -> None:
    """Drop Phase 3 tables after ensuring no execution remains active."""
    if (
        op.get_bind()
        .execute(sa.text("SELECT 1 FROM audit_executions WHERE status = 'IN_PROGRESS'"))
        .first()
    ):
        raise RuntimeError("Complete or fail active executions before downgrading")
    for table in ("receipt_proofs", "audit_artifacts", "audit_steps", "audit_executions"):
        op.drop_table(table)
