from typing import Annotated, Literal

from fastapi import APIRouter
from sqlalchemy import select

from backend.api.market import Context, example, page
from backend.database.models import Assignment
from backend.database.repositories import require_agent
from backend.dependencies import Limit, Offset
from backend.schemas.agents import Hash, Identifier, Scope
from backend.schemas.market import (
    AssignmentView,
    BasisPoints,
    Empty,
    Lifecycle,
    Listing,
    Presence,
    Signed,
    Stake,
    Workload,
)
from backend.schemas.responses import Page
from backend.services import assignment, registry

router = APIRouter(prefix="/agents", tags=["availability"])


@router.post("/heartbeat")
def heartbeat(data: Annotated[Signed[Empty], example("heartbeat", {})], ctx: Context) -> Workload:
    with ctx.signed(data, "heartbeat", "presence") as actor:
        return registry.heartbeat(ctx.db, actor, data.wire(), ctx.config, ctx.now)


@router.get("/search")
def search(
    ctx: Context,
    capability: Scope | None = None,
    scope: Scope | None = None,
    availability: Presence | None = None,
    status: Lifecycle | None = None,
    owner_id: Identifier | None = None,
    input_schema_hash: Hash | None = None,
    output_schema_hash: Hash | None = None,
    minimum_reputation: BasisPoints = 0,
    minimum_stake: Stake = 0,
    valid_lease: bool | None = None,
    sort: Literal[
        "agent_id", "reputation", "available_stake", "workload", "available_capacity"
    ] = "agent_id",
    direction: Literal["asc", "desc"] = "asc",
    limit: Limit = 25,
    offset: Offset = 0,
) -> Page[Listing]:
    items = []
    for candidate in registry.profiles(ctx.db, ctx.config, ctx.now):
        p = candidate.profile
        if (
            availability
            and p.availability != availability
            or status
            and p.status != status
            or owner_id
            and p.owner_id != owner_id
            or p.reputation < minimum_reputation
            or p.available_stake < minimum_stake
        ):
            continue
        if scope and scope not in p.active_scopes:
            continue
        if valid_lease is not None and valid_lease != (
            capability in p.active_scopes if capability else bool(p.active_scopes)
        ):
            continue
        if not any(
            (not capability or name == capability)
            and (not input_schema_hash or hashes[0] == input_schema_hash)
            and (not output_schema_hash or hashes[1] == output_schema_hash)
            for name, hashes in candidate.schemas.items()
        ):
            continue
        items.append(p)
    items.sort(key=lambda item: getattr(item, sort), reverse=direction == "desc")
    return page(items, limit, offset)


@router.get("/{agent_id}/workload")
@router.get("/{agent_id}/availability")
def load(agent_id: Identifier, ctx: Context) -> Workload:
    return registry.current(ctx.db, agent_id, ctx.config, ctx.now)


@router.get("/{agent_id}/assignments")
def assignments(
    agent_id: Identifier, ctx: Context, limit: Limit = 25, offset: Offset = 0
) -> Page[AssignmentView]:
    require_agent(ctx.db, agent_id)
    rows = ctx.db.scalars(
        select(Assignment)
        .filter_by(agent_id=agent_id)
        .order_by(Assignment.assigned_at, Assignment.task_id)
    )
    return page([assignment.view(row) for row in rows], limit, offset)
