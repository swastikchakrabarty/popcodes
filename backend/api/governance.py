"""Authenticated operator governance, EigenTrust-lite trust, slashing, and review endpoints."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Annotated, Any, cast

from fastapi import APIRouter, Body, Request
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from backend.api.market import Context, page
from backend.config import Settings
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.database.models import OperatorPrincipal
from backend.database.session import transaction
from backend.dependencies import Config, Database, Limit, Offset, Reader
from backend.exceptions import Problem
from backend.schemas.agents import Identifier
from backend.schemas.governance import (
    FreezePayload,
    KillAgentPayload,
    KillResultView,
    NetworkStatusView,
    OperatorAction,
    RecomputeTrustPayload,
    ReputationHistoryView,
    ReviewEdgeView,
    ReviewSubmission,
    SignedOperator,
    SlashEventView,
    SlashPayload,
    SlashResultView,
    TrustAgentView,
    TrustRecomputeView,
)
from backend.schemas.market import Signed
from backend.schemas.responses import Page
from backend.services import governance, slashing, trust
from backend.services.execution_control import ExecutionControl

router = APIRouter(prefix="/governance", tags=["governance"])


def _op_example(action: str, target_id: str, payload: dict[str, Any]) -> Any:
    body = {
        "protocol": "aegismesh.operator.v1",
        "operator_id": "operator_01",
        "nonce": 1,
        "timestamp_ms": 1800000000000,
        "action": action,
        "target_id": target_id,
        "payload_hash": digest(payload),
    }
    return Body(
        openapi_examples={
            "signed_operator": {
                "summary": "Sign the operator body digest using a registered operator Ed25519 key",
                "value": {"body": body, "payload": payload, "signature": "BASE64_SIGNATURE"},
            }
        }
    )


@contextmanager
def _operator_tx(
    request: Request,
    engine: Engine,
    settings: Settings,
    signed: SignedOperator[Any],
    action: OperatorAction,
    target_id: str,
    *,
    accepted_now: int | None = None,
) -> Iterator[tuple[Session, OperatorPrincipal, int]]:
    clock: Callable[[], int] = request.app.state.clock
    failure: Problem | None = None
    control = cast(ExecutionControl, request.app.state.execution_control)
    with control.operator_lock:
        with transaction(engine, write=True) as db:
            now = clock() if accepted_now is None else accepted_now
            try:
                operator = governance.authenticate_operator(
                    db, signed, settings, now, action, target_id
                )
                with db.begin_nested():
                    yield db, operator, now
                    operator.last_accepted_nonce = signed.body.nonce
            except Problem as exc:
                if failure is None:
                    failure = exc
                    if exc.code not in {
                        "unknown_operator",
                        "invalid_signature",
                        "payload_mismatch",
                        "stale_timestamp",
                        "replay",
                        "wrong_target",
                    }:
                        append(
                            db,
                            "ACTION_REJECTED",
                            digest(signed.body.model_dump()),
                            actor=signed.body.operator_id,
                            metadata={"reason": exc.code},
                        )
    if failure is not None:
        raise failure


@router.post("/kill/{agent_id}")
def kill(
    agent_id: Identifier,
    data: Annotated[
        SignedOperator[KillAgentPayload],
        _op_example("kill_agent", "scout_01", {"reason": "compromised key"}),
    ],
    request: Request,
    db: Database,
    config: Config,
) -> KillResultView:
    with _operator_tx(request, db, config, data, "kill_agent", agent_id) as (
        session,
        operator,
        now,
    ):
        return governance.kill_agent(session, operator, agent_id, data.payload.reason, now)


@router.post("/freeze-network")
def freeze_network(
    data: Annotated[
        SignedOperator[FreezePayload],
        _op_example("freeze_network", "network", {"reason": "emergency containment"}),
    ],
    request: Request,
    db: Database,
    config: Config,
) -> NetworkStatusView:
    control = cast(ExecutionControl, request.app.state.execution_control)
    # Verify against committed state before waiting for the execution's writer lock.
    # Failed preflight still uses the usual transaction to preserve rejection audit.
    with control.operator_lock:
        signal = False
        accepted_now = cast(int, request.app.state.clock())
        try:
            with transaction(db) as reader:
                governance.authenticate_operator(
                    reader,
                    data,
                    config,
                    accepted_now,
                    "freeze_network",
                    "network",
                    audit_rejections=False,
                )
                signal = not governance.is_frozen(reader)
        except Problem:
            pass
        if signal:
            with control.completion_lock:
                control.freeze_pending.set()
        try:
            with _operator_tx(
                request,
                db,
                config,
                data,
                "freeze_network",
                "network",
                accepted_now=accepted_now if signal else None,
            ) as (
                session,
                operator,
                now,
            ):
                return governance.freeze_network(session, operator, data.payload.reason, now)
        finally:
            if signal:
                control.freeze_pending.clear()


@router.post("/unfreeze-network")
def unfreeze_network(
    data: Annotated[
        SignedOperator[FreezePayload],
        _op_example("unfreeze_network", "network", {"reason": "verified containment"}),
    ],
    request: Request,
    db: Database,
    config: Config,
) -> NetworkStatusView:
    with _operator_tx(request, db, config, data, "unfreeze_network", "network") as (
        session,
        operator,
        now,
    ):
        return governance.unfreeze_network(session, operator, data.payload.reason, now)


@router.post("/recompute-trust")
def recompute_trust(
    data: Annotated[
        SignedOperator[RecomputeTrustPayload],
        _op_example("recompute_trust", "trust", {"seed_agents": [], "reason": "epoch_sync"}),
    ],
    request: Request,
    db: Database,
    config: Config,
) -> TrustRecomputeView:
    with _operator_tx(request, db, config, data, "recompute_trust", "trust") as (
        session,
        operator,
        now,
    ):
        result = trust.recompute(
            session,
            config,
            now,
            operator_id=operator.operator_id,
            seed_agents=data.payload.seed_agents,
            reason=data.payload.reason,
        )
        governance.record_operator_audit(
            session,
            operator.operator_id,
            "TRUST_RECOMPUTED",
            "trust",
            digest(data.payload.model_dump()),
            result.ledger_sequence,
            now,
        )
        return result


@router.post("/slash/{agent_id}")
def slash_agent(
    agent_id: Identifier,
    data: Annotated[
        SignedOperator[SlashPayload],
        _op_example("slash_agent", "scout_01", {"severity": "MINOR", "reason": "span_defect"}),
    ],
    request: Request,
    db: Database,
    config: Config,
) -> SlashResultView:
    with _operator_tx(request, db, config, data, "slash_agent", agent_id) as (
        session,
        operator,
        now,
    ):
        result = slashing.slash(session, agent_id, data.payload, operator.operator_id, config, now)
        governance.record_operator_audit(
            session,
            operator.operator_id,
            "STAKE_SLASHED",
            agent_id,
            digest(data.payload.model_dump()),
            result.ledger_sequence,
            now,
        )
        return result


@router.post("/reviews", status_code=201)
def submit_review(data: Signed[ReviewSubmission], ctx: Context) -> ReviewEdgeView:
    with ctx.signed(data, "submit_review", data.payload.task_id) as actor:
        return trust.submit_review(ctx.db, actor, data.payload, ctx.now)


@router.get("/status")
def status(request: Request, session: Reader) -> NetworkStatusView:
    clock: Callable[[], int] = request.app.state.clock
    return governance.network_status(session, clock())


@router.get("/trust/{agent_id}")
def trust_profile(agent_id: Identifier, session: Reader) -> TrustAgentView:
    return trust.agent_trust_view(session, agent_id)


@router.get("/trust-history/{agent_id}")
def trust_history(
    agent_id: Identifier, session: Reader, limit: Limit = 25, offset: Offset = 0
) -> Page[ReputationHistoryView]:
    items = trust.trust_history(session, agent_id)
    return page(items, limit, offset)


@router.get("/reviews")
def reviews(
    session: Reader,
    task_id: Identifier | None = None,
    agent_id: Identifier | None = None,
    limit: Limit = 25,
    offset: Offset = 0,
) -> Page[ReviewEdgeView]:
    return page(governance.list_reviews(session, task_id=task_id, agent_id=agent_id), limit, offset)


@router.get("/slashes")
def slashes(
    session: Reader,
    agent_id: Identifier | None = None,
    limit: Limit = 25,
    offset: Offset = 0,
) -> Page[SlashEventView]:
    return page(governance.list_slashes(session, agent_id=agent_id), limit, offset)
