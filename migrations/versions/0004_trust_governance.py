"""trust_governance

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-27 17:10:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema with Phase 4 EigenTrust-lite, slashing, and operator governance tables."""
    op.create_table(
        "operator_principals",
        sa.Column("operator_id", sa.String(), nullable=False),
        sa.Column("public_key_ed25519", sa.String(), nullable=False),
        sa.Column("last_accepted_nonce", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.Column("revoked_at", sa.Integer(), nullable=True),
        sa.CheckConstraint("last_accepted_nonce >= 0"),
        sa.PrimaryKeyConstraint("operator_id"),
        sa.UniqueConstraint("public_key_ed25519"),
    )

    op.create_table(
        "network_governance",
        sa.Column("singleton_id", sa.Integer(), nullable=False),
        sa.Column("frozen", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.String(), nullable=True),
        sa.Column("updated_by", sa.String(), nullable=True),
        sa.Column("updated_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("singleton_id = 1"),
        sa.PrimaryKeyConstraint("singleton_id"),
    )

    op.create_table(
        "agent_governance_state",
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("defect_count", sa.Integer(), nullable=False),
        sa.Column("last_slashed_at", sa.Integer(), nullable=True),
        sa.Column("updated_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("defect_count >= 0"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.PrimaryKeyConstraint("agent_id"),
    )

    op.create_table(
        "review_edges",
        sa.Column("edge_id", sa.String(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("reviewer_id", sa.String(), nullable=False),
        sa.Column("subject_id", sa.String(), nullable=False),
        sa.Column("receipt_id", sa.String(), nullable=True),
        sa.Column("rating_bp", sa.Integer(), nullable=False),
        sa.Column("effective_weight_bp", sa.Integer(), nullable=False),
        sa.Column("verified", sa.Boolean(), nullable=False),
        sa.Column("self_cluster_penalized", sa.Boolean(), nullable=False),
        sa.Column("rejection_reason", sa.String(), nullable=True),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("rating_bp BETWEEN 0 AND 10000"),
        sa.CheckConstraint("effective_weight_bp BETWEEN 0 AND 10000"),
        sa.ForeignKeyConstraint(["ledger_sequence"], ["events.sequence_number"]),
        sa.ForeignKeyConstraint(["reviewer_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["subject_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.task_id"]),
        sa.PrimaryKeyConstraint("edge_id"),
    )
    with op.batch_alter_table("review_edges", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_review_edges_reviewer_id"), ["reviewer_id"])
        batch_op.create_index(batch_op.f("ix_review_edges_subject_id"), ["subject_id"])
        batch_op.create_index(batch_op.f("ix_review_edges_task_id"), ["task_id"])

    op.create_table(
        "reputation_history",
        sa.Column("history_id", sa.String(), nullable=False),
        sa.Column("run_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("previous_reputation", sa.Double(), nullable=False),
        sa.Column("new_reputation", sa.Double(), nullable=False),
        sa.Column("score_bp", sa.Integer(), nullable=False),
        sa.Column("verified_edge_count", sa.Integer(), nullable=False),
        sa.Column("rejected_edge_count", sa.Integer(), nullable=False),
        sa.Column("self_cluster_penalized", sa.Boolean(), nullable=False),
        sa.Column("reason", sa.String(), nullable=False),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.Column("recorded_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("previous_reputation BETWEEN 0 AND 1"),
        sa.CheckConstraint("new_reputation BETWEEN 0 AND 1"),
        sa.CheckConstraint("score_bp BETWEEN 0 AND 10000"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["ledger_sequence"], ["events.sequence_number"]),
        sa.PrimaryKeyConstraint("history_id"),
    )
    with op.batch_alter_table("reputation_history", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_reputation_history_agent_id"), ["agent_id"])
        batch_op.create_index(batch_op.f("ix_reputation_history_run_id"), ["run_id"])

    op.create_table(
        "slash_events",
        sa.Column("slash_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=True),
        sa.Column("severity", sa.String(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("released_locked_amount", sa.Integer(), nullable=False),
        sa.Column("previous_status", sa.String(), nullable=False),
        sa.Column("new_status", sa.String(), nullable=False),
        sa.Column("defect_count", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(), nullable=False),
        sa.Column("operator_id", sa.String(), nullable=False),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.CheckConstraint("severity IN ('MINOR','MAJOR','CRITICAL')"),
        sa.CheckConstraint("amount >= 0 AND released_locked_amount >= 0 AND defect_count >= 0"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["ledger_sequence"], ["events.sequence_number"]),
        sa.ForeignKeyConstraint(["operator_id"], ["operator_principals.operator_id"]),
        sa.PrimaryKeyConstraint("slash_id"),
        sa.UniqueConstraint("ledger_sequence"),
    )
    with op.batch_alter_table("slash_events", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_slash_events_agent_id"), ["agent_id"])

    op.create_table(
        "operator_audit_actions",
        sa.Column("action_id", sa.String(), nullable=False),
        sa.Column("operator_id", sa.String(), nullable=False),
        sa.Column("action_type", sa.String(), nullable=False),
        sa.Column("target_id", sa.String(), nullable=True),
        sa.Column("payload_hash", sa.String(), nullable=False),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["ledger_sequence"], ["events.sequence_number"]),
        sa.ForeignKeyConstraint(["operator_id"], ["operator_principals.operator_id"]),
        sa.PrimaryKeyConstraint("action_id"),
        sa.UniqueConstraint("ledger_sequence"),
    )
    with op.batch_alter_table("operator_audit_actions", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_operator_audit_actions_operator_id"), ["operator_id"])


def downgrade() -> None:
    """Drop Phase 4 trust, slashing, and operator governance tables."""
    for table in (
        "operator_audit_actions",
        "slash_events",
        "reputation_history",
        "review_edges",
        "agent_governance_state",
        "network_governance",
        "operator_principals",
    ):
        op.drop_table(table)
