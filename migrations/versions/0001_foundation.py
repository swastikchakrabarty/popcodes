"""foundation

Revision ID: 0001
Revises:
Create Date: 2026-12-27 15:06:49.834108

"""

import sqlalchemy as sa
from alembic import op

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "enrollments",
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("public_key_ed25519", sa.String(), nullable=False),
        sa.Column("scopes_json", sa.String(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("agent_id"),
        sa.UniqueConstraint("public_key_ed25519"),
    )
    op.create_index("ix_enrollments_owner_id", "enrollments", ["owner_id"])

    op.create_table(
        "events",
        sa.Column("sequence_number", sa.Integer(), autoincrement=False, nullable=False),
        sa.Column("event_type", sa.String(), nullable=False),
        sa.Column("actor_id", sa.String(), nullable=True),
        sa.Column("task_id", sa.String(), nullable=True),
        sa.Column("previous_hash", sa.String(), nullable=False),
        sa.Column("payload_hash", sa.String(), nullable=False),
        sa.Column("event_hash", sa.String(), nullable=False),
        sa.Column("metadata", sa.String(), nullable=False),
        sa.Column("timestamp", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("sequence_number"),
        sa.UniqueConstraint("event_hash"),
    )
    op.create_index("ix_events_actor_id", "events", ["actor_id"])
    op.create_index("ix_events_event_type", "events", ["event_type"])
    op.create_index("ix_events_task_id", "events", ["task_id"])

    op.create_table(
        "registration_challenges",
        sa.Column("challenge", sa.String(), nullable=False),
        sa.Column("statement_hash", sa.String(), nullable=False),
        sa.Column("expires_at", sa.Integer(), nullable=False),
        sa.Column("consumed_at", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("challenge"),
    )
    op.create_index(
        "ix_registration_challenges_expires_at", "registration_challenges", ["expires_at"]
    )

    op.create_table(
        "agents",
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("owner_id", sa.String(), nullable=False),
        sa.Column("display_name", sa.String(), nullable=False),
        sa.Column("public_key_ed25519", sa.String(), nullable=False),
        sa.Column("key_epoch", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("reputation", sa.Double(), nullable=False),
        sa.Column("stake_total", sa.Integer(), nullable=False),
        sa.Column("stake_locked", sa.Integer(), nullable=False),
        sa.Column("last_accepted_nonce", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.Integer(), nullable=False),
        sa.Column("revoked_at", sa.Integer(), nullable=True),
        sa.CheckConstraint("status IN ('ACTIVE','PROBATION','QUARANTINED','REVOKED')"),
        sa.CheckConstraint(
            "typeof(stake_locked) = 'integer' AND stake_locked BETWEEN 0 AND stake_total"
        ),
        sa.CheckConstraint("typeof(stake_total) = 'integer' AND stake_total >= 0"),
        sa.CheckConstraint("last_accepted_nonce >= 0 AND key_epoch > 0"),
        sa.CheckConstraint("reputation BETWEEN 0 AND 1"),
        sa.ForeignKeyConstraint(["agent_id"], ["enrollments.agent_id"]),
        sa.PrimaryKeyConstraint("agent_id"),
        sa.UniqueConstraint("public_key_ed25519"),
    )
    op.create_index("ix_agents_owner_id", "agents", ["owner_id"])
    op.create_index("ix_agents_status", "agents", ["status"])

    op.create_table(
        "capabilities",
        sa.Column("capability_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("capability_name", sa.String(), nullable=False),
        sa.Column("input_schema_hash", sa.String(), nullable=False),
        sa.Column("output_schema_hash", sa.String(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.PrimaryKeyConstraint("capability_id"),
        sa.UniqueConstraint("agent_id", "capability_name"),
    )
    op.create_index("ix_capabilities_capability_name", "capabilities", ["capability_name"])

    op.create_table(
        "capability_leases",
        sa.Column("lease_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("allowed_scope", sa.String(), nullable=False),
        sa.Column("issued_at", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.Integer(), nullable=False),
        sa.Column("revoked_at", sa.Integer(), nullable=True),
        sa.Column("key_epoch", sa.Integer(), nullable=False),
        sa.CheckConstraint("expires_at > issued_at AND key_epoch > 0"),
        sa.ForeignKeyConstraint(["agent_id"], ["agents.agent_id"]),
        sa.PrimaryKeyConstraint("lease_id"),
        sa.UniqueConstraint("agent_id", "allowed_scope", "key_epoch"),
    )
    op.create_index("ix_capability_leases_expires_at", "capability_leases", ["expires_at"])

    op.create_table(
        "tasks",
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("task_type", sa.String(), nullable=False),
        sa.Column("task_status", sa.String(), nullable=False),
        sa.Column("creator_agent_id", sa.String(), nullable=False),
        sa.Column("specification_hash", sa.String(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["creator_agent_id"], ["agents.agent_id"]),
        sa.PrimaryKeyConstraint("task_id"),
    )
    op.create_index("ix_tasks_creator_agent_id", "tasks", ["creator_agent_id"])
    op.create_index("ix_tasks_task_status", "tasks", ["task_status"])

    op.create_table(
        "receipts",
        sa.Column("receipt_id", sa.String(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("from_agent", sa.String(), nullable=False),
        sa.Column("to_agent", sa.String(), nullable=False),
        sa.Column("artifact_hash", sa.String(), nullable=False),
        sa.Column("verifier_verdict_hash", sa.String(), nullable=False),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["from_agent"], ["agents.agent_id"]),
        sa.ForeignKeyConstraint(["ledger_sequence"], ["events.sequence_number"]),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.task_id"]),
        sa.ForeignKeyConstraint(["to_agent"], ["agents.agent_id"]),
        sa.PrimaryKeyConstraint("receipt_id"),
        sa.UniqueConstraint("ledger_sequence"),
    )
    op.create_index("ix_receipts_from_agent", "receipts", ["from_agent"])
    op.create_index("ix_receipts_task_id", "receipts", ["task_id"])
    op.create_index("ix_receipts_to_agent", "receipts", ["to_agent"])

    for operation in ("UPDATE", "DELETE"):
        op.execute(
            f"CREATE TRIGGER events_no_{operation.lower()} BEFORE {operation} ON events "
            "BEGIN SELECT RAISE(ABORT, 'append only'); END"
        )
    op.execute(
        "CREATE TRIGGER events_sequence BEFORE INSERT ON events "
        "WHEN NEW.sequence_number != COALESCE((SELECT MAX(sequence_number) FROM events), 0) + 1 "
        "OR EXISTS(SELECT 1 FROM events WHERE event_hash = NEW.event_hash) "
        "BEGIN SELECT RAISE(ABORT, 'invalid append'); END"
    )


def downgrade() -> None:
    """SQLite removes the associated triggers and indexes with their tables."""
    for table in (
        "receipts",
        "tasks",
        "capability_leases",
        "capabilities",
        "agents",
        "registration_challenges",
        "events",
        "enrollments",
    ):
        op.drop_table(table)
