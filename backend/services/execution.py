"""Atomic task execution state transitions and reservation release hooks."""

from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.core.canonical import canonical
from backend.database.models import Agent, Assignment, AuditExecution, Task
from backend.exceptions import Problem
from backend.schemas.audit import RiskMemo
from backend.services.tasks import describe, transition


def start(
    db: Session,
    task: Task,
    assignment: Assignment,
    actor: Agent,
    *,
    adapter_name: str,
    primary_scout_id: str,
    verifier_id: str,
    synthesizer_id: str,
    source_sha256: str,
    now: int,
) -> AuditExecution:
    if (
        task.task_status != "ASSIGNED"
        or assignment.released_at is not None
        or db.scalar(select(AuditExecution).filter_by(assignment_id=assignment.assignment_id))
        is not None
    ):
        raise Problem(409, "not_executable", "Task must be assigned with active reservations")
    if now >= describe(db, task).task_deadline:
        raise Problem(409, "task_expired", "Task execution deadline has passed")
    transition(db, task, "IN_PROGRESS", actor.agent_id, now, "EXECUTION_STARTED")
    row = AuditExecution(
        execution_id=uuid4().hex,
        task_id=task.task_id,
        assignment_id=assignment.assignment_id,
        adapter_name=adapter_name,
        status="IN_PROGRESS",
        primary_scout_id=primary_scout_id,
        final_scout_id=primary_scout_id,
        verifier_id=verifier_id,
        synthesizer_id=synthesizer_id,
        backup_escalated=False,
        retry_count=0,
        source_sha256=source_sha256,
        started_at=now,
    )
    db.add(row)
    db.flush()
    return row


def complete(
    db: Session,
    execution: AuditExecution,
    task: Task,
    memo: RiskMemo,
    *,
    final_scout_id: str,
    backup_escalated: bool,
    retry_count: int,
    now: int,
) -> None:
    execution.status = "COMPLETED"
    execution.final_scout_id = final_scout_id
    execution.backup_escalated = backup_escalated
    execution.retry_count = retry_count
    execution.memo_status = memo.memo_status
    execution.memo_json = canonical(memo.model_dump()).decode()
    execution.completed_at = now
    transition(db, task, "COMPLETED", execution.synthesizer_id, now, "EXECUTION_COMPLETED")


def fail(
    db: Session,
    execution: AuditExecution,
    task: Task,
    reason_code: str,
    *,
    final_scout_id: str,
    backup_escalated: bool,
    retry_count: int,
    now: int,
) -> None:
    execution.status = "FAILED"
    execution.final_scout_id = final_scout_id
    execution.backup_escalated = backup_escalated
    execution.retry_count = retry_count
    execution.failure_reason = reason_code
    execution.completed_at = now
    transition(db, task, "FAILED", execution.verifier_id, now, "EXECUTION_FAILED")
