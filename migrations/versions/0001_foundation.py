"""foundation

Revision ID: 0001
Revises:
Create Date: 2026-12-27 15:06:49.834108

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0001'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('enrollments',
        sa.Column('agent_id', sa.String(), nullable=False),
        sa.Column('owner_id', sa.String(), nullable=False),
        sa.Column('public_key_ed25519', sa.String(), nullable=False),
        sa.Column('scopes_json', sa.String(), nullable=False),
        sa.Column('created_at', sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint('agent_id'),
        sa.UniqueConstraint('public_key_ed25519')
    )
    with op.batch_alter_table('enrollments', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_enrollments_owner_id'), ['owner_id'], unique=False)

    op.create_table('events',
        sa.Column('sequence_number', sa.Integer(), autoincrement=False, nullable=False),
        sa.Column('event_type', sa.String(), nullable=False),
        sa.Column('actor_id', sa.String(), nullable=True),
        sa.Column('task_id', sa.String(), nullable=True),
        sa.Column('previous_hash', sa.String(), nullable=False),
        sa.Column('payload_hash', sa.String(), nullable=False),
        sa.Column('event_hash', sa.String(), nullable=False),
        sa.Column('metadata', sa.String(), nullable=False),
        sa.Column('timestamp', sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint('sequence_number'),
        sa.UniqueConstraint('event_hash')
    )
    with op.batch_alter_table('events', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_events_actor_id'), ['actor_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_events_event_type'), ['event_type'], unique=False)
        batch_op.create_index(batch_op.f('ix_events_task_id'), ['task_id'], unique=False)

    op.create_table('registration_challenges',
        sa.Column('challenge', sa.String(), nullable=False),
        sa.Column('statement_hash', sa.String(), nullable=False),
        sa.Column('expires_at', sa.Integer(), nullable=False),
        sa.Column('consumed_at', sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint('challenge')
    )
    with op.batch_alter_table('registration_challenges', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_registration_challenges_expires_at'), ['expires_at'], unique=False)

    op.create_table('agents',
        sa.Column('agent_id', sa.String(), nullable=False),
        sa.Column('owner_id', sa.String(), nullable=False),
        sa.Column('display_name', sa.String(), nullable=False),
        sa.Column('public_key_ed25519', sa.String(), nullable=False),
        sa.Column('key_epoch', sa.Integer(), nullable=False),
        sa.Column('status', sa.String(), nullable=False),
        sa.Column('reputation', sa.Double(), nullable=False),
        sa.Column('stake_total', sa.Integer(), nullable=False),
        sa.Column('stake_locked', sa.Integer(), nullable=False),
        sa.Column('last_accepted_nonce', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.Integer(), nullable=False),
        sa.Column('revoked_at', sa.Integer(), nullable=True),
        sa.CheckConstraint("status IN ('ACTIVE','PROBATION','QUARANTINED','REVOKED')"),
        sa.CheckConstraint("typeof(stake_locked) = 'integer' AND stake_locked BETWEEN 0 AND stake_total"),
        sa.CheckConstraint("typeof(stake_total) = 'integer' AND stake_total >= 0"),
        sa.CheckConstraint('last_accepted_nonce >= 0 AND key_epoch > 0'),
        sa.CheckConstraint('reputation BETWEEN 0 AND 1'),
        sa.ForeignKeyConstraint(['agent_id'], ['enrollments.agent_id'], ),
        sa.PrimaryKeyConstraint('agent_id'),
        sa.UniqueConstraint('public_key_ed25519')
    )
    with op.batch_alter_table('agents', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_agents_owner_id'), ['owner_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_agents_status'), ['status'], unique=False)

    op.create_table('capabilities',
        sa.Column('capability_id', sa.String(), nullable=False),
        sa.Column('agent_id', sa.String(), nullable=False),
        sa.Column('capability_name', sa.String(), nullable=False),
        sa.Column('input_schema_hash', sa.String(), nullable=False),
        sa.Column('output_schema_hash', sa.String(), nullable=False),
        sa.Column('created_at', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['agent_id'], ['agents.agent_id'], ),
        sa.PrimaryKeyConstraint('capability_id'),
        sa.UniqueConstraint('agent_id', 'capability_name')
    )
    with op.batch_alter_table('capabilities', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_capabilities_capability_name'), ['capability_name'], unique=False)

    op.create_table('capability_leases',
        sa.Column('lease_id', sa.String(), nullable=False),
        sa.Column('agent_id', sa.String(), nullable=False),
        sa.Column('allowed_scope', sa.String(), nullable=False),
        sa.Column('issued_at', sa.Integer(), nullable=False),
        sa.Column('expires_at', sa.Integer(), nullable=False),
        sa.Column('revoked_at', sa.Integer(), nullable=True),
        sa.Column('key_epoch', sa.Integer(), nullable=False),
        sa.CheckConstraint('expires_at > issued_at AND key_epoch > 0'),
        sa.ForeignKeyConstraint(['agent_id'], ['agents.agent_id'], ),
        sa.PrimaryKeyConstraint('lease_id'),
        sa.UniqueConstraint('agent_id', 'allowed_scope', 'key_epoch')
    )
    with op.batch_alter_table('capability_leases', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_capability_leases_expires_at'), ['expires_at'], unique=False)

    op.create_table('tasks',
        sa.Column('task_id', sa.String(), nullable=False),
        sa.Column('task_type', sa.String(), nullable=False),
        sa.Column('task_status', sa.String(), nullable=False),
        sa.Column('creator_agent_id', sa.String(), nullable=False),
        sa.Column('specification_hash', sa.String(), nullable=False),
        sa.Column('created_at', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['creator_agent_id'], ['agents.agent_id'], ),
        sa.PrimaryKeyConstraint('task_id')
    )
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_tasks_creator_agent_id'), ['creator_agent_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_tasks_task_status'), ['task_status'], unique=False)

    op.create_table('receipts',
        sa.Column('receipt_id', sa.String(), nullable=False),
        sa.Column('task_id', sa.String(), nullable=False),
        sa.Column('from_agent', sa.String(), nullable=False),
        sa.Column('to_agent', sa.String(), nullable=False),
        sa.Column('artifact_hash', sa.String(), nullable=False),
        sa.Column('verifier_verdict_hash', sa.String(), nullable=False),
        sa.Column('ledger_sequence', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(['from_agent'], ['agents.agent_id'], ),
        sa.ForeignKeyConstraint(['ledger_sequence'], ['events.sequence_number'], ),
        sa.ForeignKeyConstraint(['task_id'], ['tasks.task_id'], ),
        sa.ForeignKeyConstraint(['to_agent'], ['agents.agent_id'], ),
        sa.PrimaryKeyConstraint('receipt_id'),
        sa.UniqueConstraint('ledger_sequence')
    )
    with op.batch_alter_table('receipts', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_receipts_from_agent'), ['from_agent'], unique=False)
        batch_op.create_index(batch_op.f('ix_receipts_task_id'), ['task_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_receipts_to_agent'), ['to_agent'], unique=False)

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
    """Downgrade schema."""
    with op.batch_alter_table('receipts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_receipts_to_agent'))
        batch_op.drop_index(batch_op.f('ix_receipts_task_id'))
        batch_op.drop_index(batch_op.f('ix_receipts_from_agent'))

    op.drop_table('receipts')
    with op.batch_alter_table('tasks', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_tasks_task_status'))
        batch_op.drop_index(batch_op.f('ix_tasks_creator_agent_id'))

    op.drop_table('tasks')
    with op.batch_alter_table('capability_leases', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_capability_leases_expires_at'))

    op.drop_table('capability_leases')
    with op.batch_alter_table('capabilities', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_capabilities_capability_name'))

    op.drop_table('capabilities')
    with op.batch_alter_table('agents', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_agents_status'))
        batch_op.drop_index(batch_op.f('ix_agents_owner_id'))

    op.drop_table('agents')
    with op.batch_alter_table('registration_challenges', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_registration_challenges_expires_at'))

    op.drop_table('registration_challenges')
    with op.batch_alter_table('events', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_events_task_id'))
        batch_op.drop_index(batch_op.f('ix_events_event_type'))
        batch_op.drop_index(batch_op.f('ix_events_actor_id'))

    op.drop_table('events')
    with op.batch_alter_table('enrollments', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_enrollments_owner_id'))

    op.drop_table('enrollments')
