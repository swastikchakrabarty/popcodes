from typing import Annotated

from fastapi import APIRouter, Request
from sqlalchemy import select

from backend.api.market import Context, example, page
from backend.api.tasks import REF
from backend.database.models import AuditExecution
from backend.dependencies import Limit, Offset
from backend.schemas.agents import Identifier
from backend.schemas.audit import (
    ExecuteRequest,
    ExecutionArtifactPayloadView,
    ExecutionView,
    TaskReceiptView,
    TeamPlan,
)
from backend.schemas.market import Signed
from backend.schemas.responses import Page
from backend.services import audit_pipeline, receipts, tasks

router = APIRouter(tags=["executions"])
EXECUTE_SAMPLE = {
    **REF,
    "contract_text": "Supplier shall deliver records within 5 days.",
    "verifier_agent_id": "verifier_01",
    "synthesizer_agent_id": "synthesizer_01",
}


@router.post("/tasks/{task_id}/execute", status_code=201)
def execute(
    task_id: Identifier,
    data: Annotated[Signed[ExecuteRequest], example("execute_task", EXECUTE_SAMPLE)],
    ctx: Context,
    request: Request,
) -> ExecutionView:
    with ctx.signed(data, "execute_task", task_id) as actor:
        return audit_pipeline.execute(
            ctx.db,
            actor,
            task_id,
            data.payload,
            ctx.config,
            ctx.now,
            execution_control=request.app.state.execution_control,
        )


@router.get("/executions/{execution_id}")
def detail(execution_id: Identifier, ctx: Context) -> ExecutionView:
    return audit_pipeline.view(ctx.db, audit_pipeline.require_execution(ctx.db, execution_id))


@router.get("/executions/{execution_id}/artifacts")
def execution_artifacts(
    execution_id: Identifier, ctx: Context
) -> list[ExecutionArtifactPayloadView]:
    return audit_pipeline.artifact_payloads(ctx.db, execution_id)


@router.get("/tasks/{task_id}/team")
def discover_team(task_id: Identifier, ctx: Context) -> TeamPlan:
    return audit_pipeline.discover_team(ctx.db, task_id, ctx.config, ctx.now)


@router.get("/tasks/{task_id}/executions")
def list_for_task(
    task_id: Identifier, ctx: Context, limit: Limit = 25, offset: Offset = 0
) -> Page[ExecutionView]:
    tasks.require_task(ctx.db, task_id)
    rows = ctx.db.scalars(
        select(AuditExecution).filter_by(task_id=task_id).order_by(AuditExecution.started_at)
    )
    return page([audit_pipeline.view(ctx.db, row) for row in rows], limit, offset)


@router.get("/receipts/{receipt_id}")
def receipt(receipt_id: Identifier, ctx: Context) -> TaskReceiptView:
    return receipts.verify_receipt(ctx.db, receipt_id)
