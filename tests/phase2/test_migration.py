import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from backend.config import Settings, now_ms
from backend.core.canonical import digest
from backend.core.crypto import generate_key, sign
from backend.core.ledger import head, verify_chain
from backend.database.models import (
    Agent,
    Availability,
    Bid,
    Requirements,
    StakeReservation,
    Task,
)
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


async def test_phase2_sqlite_check_and_partial_unique_constraints(lab, auction, decision, engine):
    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.add(Availability(agent_id="scout", maximum_concurrency=-1))
    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.add(
            Task(
                task_id="bad_req",
                task_type="EXTRACT_CLAIMS",
                creator_agent_id="creator",
                specification_hash="a" * 64,
                task_status="DRAFT",
                created_at=1,
                updated_at=1,
            )
        )
        db.flush()
        db.add(
            Requirements(task_id="bad_req", terms_json="{}", bid_deadline=100, task_deadline=100)
        )
    for bad_bid in (
        {"stake_offered": -1, "proposed_execution_time": 10},
        {"stake_offered": 10, "proposed_execution_time": 0},
    ):
        with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
            db.add(
                Bid(
                    bid_id="bad_" + str(bad_bid["stake_offered"]),
                    task_id="audit",
                    agent_id="scout",
                    agent_key_epoch=1,
                    task_specification_hash="a" * 64,
                    capability_schema_hash="b" * 64,
                    submitted_at=lab.now,
                    auth_sequence=head(db).sequence_number,
                    expires_at=lab.now + 1000,
                    status="ELIGIBLE",
                    signature_reference=digest(bad_bid),
                    signed_offer="{}",
                    **bad_bid,
                )
            )
    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.add(
            Bid(
                bid_id="dup_live_db",
                task_id="audit",
                agent_id="scout",
                agent_key_epoch=1,
                task_specification_hash="a" * 64,
                proposed_execution_time=10,
                stake_offered=100,
                capability_schema_hash="b" * 64,
                submitted_at=lab.now,
                auth_sequence=head(db).sequence_number,
                expires_at=lab.now + 1000,
                status="ELIGIBLE",
                signature_reference="f" * 64,
                signed_offer="{}",
            )
        )
    await lab.assign(decision)
    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.get_one(StakeReservation, "audit").amount = -1
