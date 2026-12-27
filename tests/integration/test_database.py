import pytest
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from backend.core.ledger import head
from backend.database.models import Agent, Base, Task
from backend.database.session import migrate, transaction
from scripts.demo_phase1 import action


def test_migration_round_trip(engine):
    migrate(engine, "base")
    assert set(inspect(engine).get_table_names()) == {"alembic_version"}
    migrate(engine)
    assert set(inspect(engine).get_table_names()) == set(Base.metadata.tables) | {"alembic_version"}
    with engine.connect() as db:
        assert db.exec_driver_sql("PRAGMA journal_mode").scalar() == "wal"
        assert db.exec_driver_sql("PRAGMA foreign_keys").scalar() == 1
        assert db.exec_driver_sql("PRAGMA recursive_triggers").scalar() == 1


def test_foreign_key(engine):
    with (
        pytest.raises(IntegrityError, match="FOREIGN KEY"),
        transaction(engine, write=True) as session,
    ):
        session.add(
            Task(
                task_id="task",
                creator_agent_id="ghost",
                specification_hash="a" * 64,
                task_type="test",
                task_status="pending",
                created_at=1,
                updated_at=1,
            )
        )


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("stake_total", -1),
        ("stake_total", 1.5),
        ("stake_locked", 1),
        ("stake_locked", -1),
        ("key_epoch", 0),
        ("reputation", -0.1),
        ("reputation", 1.1),
        ("status", "ADMIN"),
        ("last_accepted_nonce", -1),
    ],
)
async def test_domain_constraints(registered, engine, field, value):
    with pytest.raises(IntegrityError), transaction(engine, write=True) as session:
        setattr(session.get(Agent, "scout_01"), field, value)


async def test_atomic_admission_failure(client, registered, engine, caplog):
    with transaction(engine, write=True) as session:
        before = head(session)
        session.execute(
            text(
                "CREATE TRIGGER fail_append BEFORE INSERT ON events "
                "WHEN NEW.event_type='ACTION_ACCEPTED' "
                "BEGIN SELECT RAISE(ABORT, 'private failure detail'); END"
            )
        )
    signed = action(registered)
    failed = await client.post("actions", json=signed)
    assert failed.status_code == 500 and failed.json()["error"]["code"] == "internal_error"
    assert "private failure detail" not in failed.text + caplog.text
    assert signed["signature"] not in caplog.text
    with transaction(engine, write=True) as session:
        assert session.get(Agent, "scout_01").last_accepted_nonce == 0
        assert head(session) == before
        session.execute(text("DROP TRIGGER fail_append"))
    assert (await client.post("actions", json=signed)).status_code == 200


async def test_registration_atomicity(client, approved, engine, key):
    from scripts.demo_phase1 import proof

    signed = await proof(client, approved, key)
    with transaction(engine, write=True) as session:
        session.execute(
            text(
                "CREATE TRIGGER reject_grant BEFORE INSERT ON events "
                "WHEN NEW.event_type='LEASE_GRANTED' "
                "BEGIN SELECT RAISE(ABORT, 'unavailable'); END"
            )
        )
    assert (await client.post("agents/register", json=signed)).status_code == 500
    with transaction(engine, write=True) as session:
        assert session.get(Agent, "scout_01") is None
        assert head(session).sequence_number == 1
        session.execute(text("DROP TRIGGER reject_grant"))
    assert (await client.post("agents/register", json=signed)).status_code == 201


def test_restrict_new_database_permissions(app):
    import os

    if os.name == "posix":
        assert app.state.settings.db_path.stat().st_mode & 0o077 == 0
