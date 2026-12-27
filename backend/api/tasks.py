from typing import Annotated

from fastapi import APIRouter
from sqlalchemy import select

from backend.api.market import Context, example, page
from backend.database.models import Requirements, Task, TaskHistory
from backend.dependencies import Limit, Offset
from backend.exceptions import Problem
from backend.schemas.agents import Identifier
from backend.schemas.market import Change, Reference, Signed, TaskSpec, TaskState, TaskType, Terms
from backend.schemas.responses import Page
from backend.services import tasks

router = APIRouter(prefix="/tasks", tags=["tasks"])
SAMPLE = {
    "task_type": "EXTRACT_CLAIMS",
    "title": "Extract obligations",
    "description": "Synthetic fixture",
    "required_capabilities": ["emit:claims"],
    "required_scopes": ["read:contract"],
    "input_schema_hash": "1" * 64,
    "expected_output_schema_hash": "2" * 64,
    "maximum_execution_time": 60,
    "bid_deadline": 1800000120000,
    "task_deadline": 1800000600000,
}
REF = {"specification_hash": "3" * 64}


@router.post("", status_code=201)
def create(
    data: Annotated[Signed[Terms], example("create_task", SAMPLE)], ctx: Context
) -> TaskSpec:
    with ctx.signed(data, "create_task") as actor:
        return tasks.create(ctx.db, actor, data.body.task_id, data.payload, ctx.now)


@router.get("")
def browse(
    ctx: Context,
    status: TaskState | None = None,
    task_type: TaskType | None = None,
    capability: str | None = None,
    limit: Limit = 25,
    offset: Offset = 0,
) -> Page[TaskSpec]:
    query = select(Task).join(Requirements).order_by(Task.task_id)
    if status:
        query = query.where(Task.task_status == status)
    if task_type:
        query = query.where(Task.task_type == task_type)
    specs = [tasks.describe(ctx.db, t) for t in ctx.db.scalars(query)]
    if capability:
        specs = [s for s in specs if capability in s.required_capabilities]
    return page(
        sorted(specs, key=lambda t: (-t.priority, t.bid_deadline, t.task_id)), limit, offset
    )


@router.get("/{task_id}")
def detail(task_id: Identifier, ctx: Context) -> TaskSpec:
    return tasks.describe(ctx.db, tasks.require_task(ctx.db, task_id))


@router.post("/{task_id}/publish")
def publish(
    task_id: Identifier,
    data: Annotated[Signed[Reference], example("publish_task", REF)],
    ctx: Context,
) -> TaskSpec:
    with ctx.signed(data, "publish_task", task_id) as actor:
        task = tasks.owned(ctx.db, task_id, actor, data.payload.specification_hash)
        if task.task_status != "DRAFT":
            raise Problem(409, "invalid_transition", "Task transition is not allowed")
        tasks.validate_deadlines(tasks.describe(ctx.db, task), ctx.now)
        tasks.transition(ctx.db, task, "OPEN", actor.agent_id, ctx.now, "TASK_PUBLISHED")
        return tasks.describe(ctx.db, task)


@router.post("/{task_id}/cancel")
def cancel(
    task_id: Identifier,
    data: Annotated[Signed[Reference], example("cancel_task", REF)],
    ctx: Context,
) -> TaskSpec:
    with ctx.signed(data, "cancel_task", task_id) as actor:
        task = tasks.owned(ctx.db, task_id, actor, data.payload.specification_hash)
        tasks.transition(ctx.db, task, "CANCELLED", actor.agent_id, ctx.now, "TASK_CANCELLED")
        return tasks.describe(ctx.db, task)


@router.get("/{task_id}/history")
def history(
    task_id: Identifier, ctx: Context, limit: Limit = 25, offset: Offset = 0
) -> Page[Change]:
    tasks.require_task(ctx.db, task_id)
    rows = ctx.db.scalars(
        select(TaskHistory).filter_by(task_id=task_id).order_by(TaskHistory.sequence)
    )
    return page([Change.model_validate(row, from_attributes=True) for row in rows], limit, offset)
