from typing import Annotated

from fastapi import APIRouter
from sqlalchemy import select

from backend.api.market import Context, example, page
from backend.api.tasks import REF
from backend.database.models import Assignment, Bid, CandidateEvaluation
from backend.dependencies import Limit, Offset
from backend.exceptions import Problem
from backend.schemas.agents import Identifier
from backend.schemas.discovery import Discovery, Evaluation, Evidence
from backend.schemas.market import (
    Acceptance,
    AssignmentView,
    BidView,
    Offer,
    Reference,
    Signed,
    Withdraw,
)
from backend.schemas.responses import Page
from backend.services import assignment, bidding, discovery, tasks

router = APIRouter(tags=["auctions"])
BID = {
    "task_specification_hash": "3" * 64,
    "proposed_execution_time": 15,
    "stake_offered": 30,
    "capability_schema_hash": "4" * 64,
    "expires_at": 1800000300000,
}
ACCEPT = {
    **REF,
    "discovery_id": "run_id",
    "decision_hash": "5" * 64,
    "bid_id": "bid_id",
    "signature_reference": "6" * 64,
    "selected_agent": "scout_01",
    "stake_offered": 30,
}


@router.post("/tasks/{task_id}/bids", status_code=201)
def submit(
    task_id: Identifier, data: Annotated[Signed[Offer], example("submit_bid", BID)], ctx: Context
) -> BidView:
    with ctx.signed(data, "submit_bid", task_id) as actor:
        return bidding.submit(ctx.db, actor, data, ctx.config, ctx.now)


@router.get("/tasks/{task_id}/bids")
def bids(task_id: Identifier, ctx: Context, limit: Limit = 25, offset: Offset = 0) -> Page[BidView]:
    tasks.require_task(ctx.db, task_id)
    rows = ctx.db.scalars(select(Bid).filter_by(task_id=task_id).order_by(Bid.auth_sequence))
    return page([bidding.view(row) for row in rows], limit, offset)


@router.get("/bids/{bid_id}")
def bid(bid_id: Identifier, ctx: Context) -> BidView:
    return bidding.view(bidding.require_bid(ctx.db, bid_id))


@router.post("/bids/{bid_id}/withdraw")
def withdraw(
    bid_id: Identifier,
    data: Annotated[Signed[Withdraw], example("withdraw_bid", {"bid_id": "bid_id"})],
    ctx: Context,
) -> BidView:
    with ctx.signed(data, "withdraw_bid") as actor:
        if bid_id != data.payload.bid_id:
            raise Problem(403, "wrong_target", "Signed bid does not match URL")
        return bidding.withdraw(ctx.db, actor, bid_id, data.body.task_id)


@router.post("/tasks/{task_id}/discover", status_code=201)
def discover(
    task_id: Identifier, data: Annotated[Signed[Reference], example("discover", REF)], ctx: Context
) -> Discovery:
    with ctx.signed(data, "discover", task_id) as actor:
        task = tasks.owned(ctx.db, task_id, actor, data.payload.specification_hash)
        return discovery.discover(ctx.db, task, ctx.config, ctx.now)


@router.get("/discovery/{discovery_id}")
def evidence(discovery_id: Identifier, ctx: Context) -> Evidence:
    return discovery.evidence(ctx.db, discovery_id)


@router.get("/tasks/{task_id}/candidates")
def candidates(
    task_id: Identifier, ctx: Context, limit: Limit = 25, offset: Offset = 0
) -> Page[Evaluation]:
    run = discovery.latest(ctx.db, task_id)
    rows = ctx.db.scalars(
        select(CandidateEvaluation)
        .filter_by(discovery_id=run.discovery_id)
        .order_by(CandidateEvaluation.agent_id)
    )
    return page(
        [Evaluation.model_validate_json(row.evaluation_json) for row in rows], limit, offset
    )


@router.get("/tasks/{task_id}/ranking")
def ranking(task_id: Identifier, ctx: Context) -> Discovery:
    return discovery.evidence(ctx.db, discovery.latest(ctx.db, task_id).discovery_id).decision


@router.post("/tasks/{task_id}/assign", status_code=201)
def assign(
    task_id: Identifier,
    data: Annotated[Signed[Acceptance], example("assign_task", ACCEPT)],
    ctx: Context,
) -> AssignmentView:
    with ctx.signed(data, "assign_task", task_id) as actor:
        return assignment.assign(ctx.db, actor, data, ctx.config, ctx.now)


@router.get("/tasks/{task_id}/assignment")
def assigned(task_id: Identifier, ctx: Context) -> AssignmentView:
    row = ctx.db.get(Assignment, task_id)
    if row is None:
        raise Problem(404, "not_assigned", "Task has no assignment")
    return assignment.view(row)
