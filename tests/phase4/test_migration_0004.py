import sys

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from backend.config import Settings, now_ms
from backend.core.crypto import generate_key, public_key, sign
from backend.core.ledger import head, verify_chain
from backend.database.models import Agent, NetworkGovernance, OperatorPrincipal, ReviewEdge, Task
from backend.database.session import make_engine, migrate, transaction
from backend.schemas.agents import Intent, Registration
from backend.services.registration import issue, register
from scripts.demo_phase1 import intent, provision


def downgrade(engine, target="0003"):
    with engine.begin() as connection:
        cfg = Config("alembic.ini")
        cfg.attributes["connection"] = connection
        command.downgrade(cfg, target)


def test_0004_upgrade_downgrade_preserves_phase1_to_phase3_data(tmp_path):
    cfg = Settings.model_construct(db_path=tmp_path / "phase4_mig.sqlite3")
    db = make_engine(cfg)
    migrate(db, "0003")
    private = generate_key()
    data = intent("legacy_p4", private, ["emit:claims"])
    provision(db, data, ["emit:claims"])
    with transaction(db, write=True) as session:
        stmt = issue(session, Intent.model_validate(data), cfg)
        register(
            session, Registration(statement=stmt, signature=sign(private, stmt.model_dump())), cfg
        )
        session.add(
            Task(
                task_id="legacy_task_4",
                task_type="EXTRACT_CLAIMS",
                creator_agent_id="legacy_p4",
                specification_hash="a" * 64,
                task_status="DRAFT",
                created_at=now_ms(),
                updated_at=now_ms(),
            )
        )
        previous = head(session)

    for fn in (lambda e: migrate(e, "0004"), downgrade, lambda e: migrate(e, "0004")):
        fn(db)
        present = "operator_principals" in inspect(db).get_table_names()
        assert present == (fn is not downgrade)
        with transaction(db) as session:
            assert head(session) == previous and verify_chain(session).valid
            assert session.get_one(Agent, "legacy_p4").agent_id == "legacy_p4"
            assert session.get_one(Task, "legacy_task_4").task_status == "DRAFT"
    db.dispose()


async def test_0004_constraints_and_bootstrap_operator_cli(app, gov_lab, engine, monkeypatch):
    from scripts.bootstrap import main

    op_key = generate_key()
    monkeypatch.setenv("AEGIS_DB_PATH", str(app.state.settings.db_path))
    monkeypatch.setattr(
        sys,
        "argv",
        ["bootstrap", "operator", "--operator", "cli_op", "--public-key", public_key(op_key)],
    )
    main()
    with transaction(engine) as db:
        assert db.get_one(OperatorPrincipal, "cli_op").operator_id == "cli_op"

    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.add(NetworkGovernance(singleton_id=2, frozen=False, updated_at=1))
    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.add(
            ReviewEdge(
                edge_id="bad_rating",
                task_id="missing_task",
                reviewer_id="scout_01",
                subject_id="verifier_01",
                rating_bp=10001,
                effective_weight_bp=0,
                verified=False,
                self_cluster_penalized=False,
                ledger_sequence=1,
                created_at=1,
            )
        )
