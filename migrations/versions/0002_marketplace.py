"""marketplace

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-27 15:52:50.252537

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "agent_availability",
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("maximum_concurrency", sa.Integer(), nullable=False),
        sa.Column("draining", sa.Boolean(), nullable=False),
        sa.Column("last_heartbeat", sa.Integer(), nullable=True),
        sa.Column("heartbeat_epoch", sa.Integer(), nullable=True),
        sa.Column("offline_recorded", sa.Boolean(), nullable=False),
        sa.CheckConstraint("maximum_concurrency >= 0"),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.agent_id"],
        ),
        sa.PrimaryKeyConstraint("agent_id"),
    )
    with op.batch_alter_table("agent_availability", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_agent_availability_last_heartbeat"), ["last_heartbeat"], unique=False
        )

    op.create_table(
        "heartbeats",
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("nonce", sa.Integer(), nullable=False),
        sa.Column("key_epoch", sa.Integer(), nullable=False),
        sa.Column("received_at", sa.Integer(), nullable=False),
        sa.Column("signature_reference", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.agent_id"],
        ),
        sa.PrimaryKeyConstraint("agent_id", "nonce"),
    )
    with op.batch_alter_table("heartbeats", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_heartbeats_received_at"), ["received_at"], unique=False
        )

    op.create_table(
        "bids",
        sa.Column("bid_id", sa.String(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("agent_key_epoch", sa.Integer(), nullable=False),
        sa.Column("task_specification_hash", sa.String(), nullable=False),
        sa.Column("proposed_execution_time", sa.Integer(), nullable=False),
        sa.Column("stake_offered", sa.Integer(), nullable=False),
        sa.Column("capability_schema_hash", sa.String(), nullable=False),
        sa.Column("submitted_at", sa.Integer(), nullable=False),
        sa.Column(
            "auth_sequence",
            sa.Integer(),
            sa.ForeignKey("events.sequence_number"),
            nullable=False,
            unique=True,
        ),
        sa.Column("expires_at", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("signature_reference", sa.String(), nullable=False),
        sa.Column("signed_offer", sa.String(), nullable=False),
        sa.CheckConstraint(
            "status IN ('SUBMITTED','ELIGIBLE','REJECTED','WITHDRAWN','SELECTED','CANCELLED','EXPIRED')"
        ),
        sa.CheckConstraint("stake_offered >= 0 AND proposed_execution_time > 0"),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.agent_id"],
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task_id"],
        ),
        sa.PrimaryKeyConstraint("bid_id"),
        sa.UniqueConstraint("signature_reference"),
    )
    with op.batch_alter_table("bids", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_bids_agent_id"), ["agent_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_bids_expires_at"), ["expires_at"], unique=False)
        batch_op.create_index(batch_op.f("ix_bids_task_id"), ["task_id"], unique=False)
        batch_op.create_index(
            "uq_live_bid",
            ["task_id", "agent_id"],
            unique=True,
            sqlite_where=sa.text("status IN ('SUBMITTED','ELIGIBLE','SELECTED')"),
        )

    op.create_table(
        "discovery_runs",
        sa.Column("run_number", sa.Integer(), nullable=False),
        sa.Column("discovery_id", sa.String(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("evaluation_timestamp", sa.Integer(), nullable=False),
        sa.Column("snapshot_json", sa.String(), nullable=False),
        sa.Column("result_json", sa.String(), nullable=False),
        sa.Column("decision_hash", sa.String(), nullable=False),
        sa.Column("ledger_sequence", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["ledger_sequence"],
            ["events.sequence_number"],
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task_id"],
        ),
        sa.PrimaryKeyConstraint("run_number"),
        sa.UniqueConstraint("discovery_id"),
        sa.UniqueConstraint("ledger_sequence"),
    )
    with op.batch_alter_table("discovery_runs", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_discovery_runs_task_id"), ["task_id"], unique=False)

    op.create_table(
        "task_history",
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("status", sa.String(), nullable=False),
        sa.Column("changed_at", sa.Integer(), nullable=False),
        sa.Column("actor_id", sa.String(), nullable=True),
        sa.ForeignKeyConstraint(
            ["actor_id"],
            ["agents.agent_id"],
        ),
        sa.ForeignKeyConstraint(
            ["sequence"],
            ["events.sequence_number"],
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task_id"],
        ),
        sa.PrimaryKeyConstraint("sequence"),
    )
    with op.batch_alter_table("task_history", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_task_history_task_id"), ["task_id"], unique=False)

    op.create_table(
        "task_requirements",
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("terms_json", sa.String(), nullable=False),
        sa.Column("bid_deadline", sa.Integer(), nullable=False),
        sa.Column("task_deadline", sa.Integer(), nullable=False),
        sa.CheckConstraint("bid_deadline < task_deadline"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task_id"],
        ),
        sa.PrimaryKeyConstraint("task_id"),
    )
    with op.batch_alter_table("task_requirements", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_task_requirements_bid_deadline"), ["bid_deadline"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_task_requirements_task_deadline"), ["task_deadline"], unique=False
        )

    op.create_table(
        "discovery_candidate_evaluations",
        sa.Column("discovery_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("evaluation_json", sa.String(), nullable=False),
        sa.Column("score", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.agent_id"],
        ),
        sa.ForeignKeyConstraint(
            ["discovery_id"],
            ["discovery_runs.discovery_id"],
        ),
        sa.PrimaryKeyConstraint("discovery_id", "agent_id"),
    )
    with op.batch_alter_table("discovery_candidate_evaluations", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_discovery_candidate_evaluations_score"), ["score"], unique=False
        )

    op.create_table(
        "task_assignments",
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("assignment_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("discovery_id", sa.String(), nullable=False),
        sa.Column("bid_id", sa.String(), nullable=False),
        sa.Column("contract_json", sa.String(), nullable=False),
        sa.Column("contract_hash", sa.String(), nullable=False),
        sa.Column("assigned_at", sa.Integer(), nullable=False),
        sa.Column("released_at", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.agent_id"],
        ),
        sa.ForeignKeyConstraint(
            ["bid_id"],
            ["bids.bid_id"],
        ),
        sa.ForeignKeyConstraint(
            ["discovery_id"],
            ["discovery_runs.discovery_id"],
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["tasks.task_id"],
        ),
        sa.PrimaryKeyConstraint("task_id"),
        sa.UniqueConstraint("assignment_id"),
        sa.UniqueConstraint("bid_id"),
        sa.UniqueConstraint("contract_hash"),
        sa.UniqueConstraint("discovery_id"),
    )
    with op.batch_alter_table("task_assignments", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_task_assignments_agent_id"), ["agent_id"], unique=False
        )

    op.create_table(
        "capacity_reservations",
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("agent_id", sa.String(), nullable=False),
        sa.Column("released_at", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.agent_id"],
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task_assignments.task_id"],
        ),
        sa.PrimaryKeyConstraint("task_id"),
    )
    with op.batch_alter_table("capacity_reservations", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_capacity_reservations_agent_id"), ["agent_id"], unique=False
        )
        batch_op.create_index(
            batch_op.f("ix_capacity_reservations_released_at"), ["released_at"], unique=False
        )

    op.create_table(
        "stake_reservations",
        sa.Column("task_id", sa.String(), nullable=False),
        sa.Column("amount", sa.Integer(), nullable=False),
        sa.Column("released_at", sa.Integer(), nullable=True),
        sa.CheckConstraint("amount >= 0 AND typeof(amount) = 'integer'"),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task_assignments.task_id"],
        ),
        sa.PrimaryKeyConstraint("task_id"),
    )

    for operation in ("UPDATE", "DELETE"):
        op.execute(
            f"CREATE TRIGGER immutable_terms_{operation.lower()} BEFORE {operation} ON task_requirements "
            "BEGIN SELECT RAISE(ABORT, 'immutable task terms'); END"
        )
    op.execute(
        "CREATE TRIGGER immutable_task BEFORE UPDATE OF task_id, task_type, creator_agent_id, "
        "specification_hash, created_at ON tasks WHEN EXISTS "
        "(SELECT 1 FROM task_requirements WHERE task_id=OLD.task_id) "
        "BEGIN SELECT RAISE(ABORT, 'immutable task identity'); END"
    )


def downgrade() -> None:
    if (
        op.get_bind()
        .execute(sa.text("SELECT 1 FROM stake_reservations WHERE released_at IS NULL"))
        .first()
    ):
        raise RuntimeError("Release outstanding reservations before downgrading")
    op.execute("DROP TRIGGER immutable_task")
    for table in (
        "stake_reservations",
        "capacity_reservations",
        "task_assignments",
        "discovery_candidate_evaluations",
        "task_requirements",
        "task_history",
        "discovery_runs",
        "bids",
        "heartbeats",
        "agent_availability",
    ):
        op.drop_table(table)
