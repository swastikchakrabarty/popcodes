import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from backend.config import Settings, now_ms
from backend.core.crypto import generate_key, sign
from backend.core.ledger import head, verify_chain
from backend.database.models import Agent, Task
from backend.database.session import make_engine, migrate, transaction
from backend.schemas.agents import Intent, Registration
from backend.services.registration import issue, register
from scripts.demo_phase1 import intent, provision


def downgrade(engine):
    with engine.begin() as connection:
        cfg = Config("alembic.ini")
        cfg.attributes["connection"] = connection
        command.downgrade(cfg, "0001")


def test_upgrade_existing_identity_and_task(tmp_path):
    cfg = Settings.model_construct(db_path=tmp_path / "legacy.sqlite3")
    db = make_engine(cfg)
    migrate(db, "0001")
    private = generate_key()
    data = intent("legacy", private, ["emit:claims"])
    provision(db, data, ["emit:claims"])
    with transaction(db, write=True) as session:
        stmt = issue(session, Intent.model_validate(data), cfg)
        register(
            session, Registration(statement=stmt, signature=sign(private, stmt.model_dump())), cfg
        )
        session.get_one(Agent, "legacy").last_accepted_nonce = 4
        session.add(
            Task(
                task_id="existing",
                task_type="legacy",
                creator_agent_id="legacy",
                specification_hash="a" * 64,
                task_status="pending",
                created_at=now_ms(),
                updated_at=now_ms(),
            )
        )
        previous = head(session)
    for step in [migrate, downgrade, migrate]:
        step(db)
        assert ("bids" in inspect(db).get_table_names()) == (step == migrate)
        with transaction(db) as session:
            assert head(session) == previous and verify_chain(session).valid
            assert session.get_one(Agent, "legacy").last_accepted_nonce == 4
            assert session.get_one(Task, "existing").task_status == "pending"
    db.dispose()


async def test_downgrade_protects_locked_collateral(lab, decision, engine):
    await lab.assign(decision)
    with pytest.raises(RuntimeError, match="Release outstanding"):
        downgrade(engine)
    with transaction(engine) as db:
        assert db.get_one(Agent, "scout").stake_locked == 200
