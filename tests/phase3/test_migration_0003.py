import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError

from backend.config import Settings, now_ms
from backend.core.crypto import generate_key, sign
from backend.core.ledger import head, verify_chain
from backend.database.models import Agent, AuditExecution, AuditStep, Task
from backend.database.session import make_engine, migrate, transaction
from backend.schemas.agents import Intent, Registration
from backend.services.registration import issue, register
from scripts.demo_phase1 import intent, provision


def downgrade(engine, target="0002"):
    with engine.begin() as connection:
        cfg = Config("alembic.ini")
        cfg.attributes["connection"] = connection
        command.downgrade(cfg, target)


def test_0003_upgrade_downgrade_preserves_phase1_and_phase2_data(tmp_path):
    cfg = Settings.model_construct(db_path=tmp_path / "phase3_mig.sqlite3")
    db = make_engine(cfg)
    migrate(db, "0002")
    private = generate_key()
    data = intent("legacy_p3", private, ["emit:claims"])
    provision(db, data, ["emit:claims"])
    with transaction(db, write=True) as session:
        stmt = issue(session, Intent.model_validate(data), cfg)
        register(
            session, Registration(statement=stmt, signature=sign(private, stmt.model_dump())), cfg
        )
        session.add(
            Task(
                task_id="legacy_task",
                task_type="EXTRACT_CLAIMS",
                creator_agent_id="legacy_p3",
                specification_hash="a" * 64,
                task_status="DRAFT",
                created_at=now_ms(),
                updated_at=now_ms(),
            )
        )
        previous = head(session)

    for fn in (lambda e: migrate(e, "0003"), downgrade, lambda e: migrate(e, "0003")):
        fn(db)
        present = "audit_executions" in inspect(db).get_table_names()
        assert present == (fn is not downgrade)
        with transaction(db) as session:
            assert head(session) == previous and verify_chain(session).valid
            assert session.get_one(Agent, "legacy_p3").agent_id == "legacy_p3"
            assert session.get_one(Task, "legacy_task").task_status == "DRAFT"
    db.dispose()


async def test_0003_constraints_and_active_execution_downgrade_guard(
    audit_lab, assigned_task, engine
):
    spec, _ = assigned_task
    with transaction(engine, write=True) as db:
        from backend.database.models import Assignment

        assign = db.get_one(Assignment, spec["task_id"])
        db.add(
            AuditExecution(
                execution_id="exec_active",
                task_id=spec["task_id"],
                assignment_id=assign.assignment_id,
                adapter_name="deterministic",
                status="IN_PROGRESS",
                primary_scout_id="scout_01",
                final_scout_id="scout_01",
                verifier_id="verifier_01",
                synthesizer_id="synthesizer_01",
                backup_escalated=False,
                retry_count=0,
                source_sha256="a" * 64,
                started_at=audit_lab.now,
            )
        )
    with pytest.raises(RuntimeError, match="active executions"):
        downgrade(engine, "0002")

    with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
        db.add(
            AuditStep(
                step_id="bad_step",
                execution_id="exec_active",
                attempt=3,
                stage="SCOUT",
                agent_id="scout_01",
                status="COMPLETED",
                ledger_sequence=head(db).sequence_number,
                created_at=audit_lab.now,
            )
        )
