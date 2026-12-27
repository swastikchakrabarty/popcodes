"""Phase 2 dependencies. The writer lock covers authentication through response validation."""

from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Body, Depends, Request
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import digest
from backend.core.permissions import MARKET_ACTIONS
from backend.database.models import Agent
from backend.database.session import transaction
from backend.dependencies import Config, Database
from backend.exceptions import Problem
from backend.schemas.market import Signed
from backend.schemas.responses import Page
from backend.services import governance
from backend.services.authentication import signed_action
from backend.services.tasks import expire


@dataclass(frozen=True)
class Market:
    db: Session
    config: Settings
    now: int

    def signed(
        self, data: Signed[Any], route: str, task_id: str | None = None
    ) -> AbstractContextManager[Agent]:
        return signed_action(self.db, self.config, self.now, data.wire(), route, task_id)


def market(request: Request, engine: Database, config: Config) -> Iterator[Market]:
    failure = None
    with transaction(engine, write=True) as db:
        clock: Callable[[], int] = request.app.state.clock
        now = clock()
        frozen = governance.is_frozen(db)
        if frozen and request.method != "GET":
            failure = Problem(423, "network_frozen", "Network is frozen by operator governance")
        else:
            if not frozen:
                expire(db, now, config.offline_seconds)
            try:
                yield Market(db, config, now)
            except Problem as exc:
                # A failed signed action has already rolled back its savepoint.
                failure = exc
    if failure:
        raise failure


Context = Annotated[Market, Depends(market, scope="function")]


def page[T](items: list[T], limit: int, offset: int) -> Page[T]:
    return Page(
        items=items[offset : offset + limit],
        limit=limit,
        offset=offset,
        has_more=len(items) > offset + limit,
    )


def example(action: str, payload: dict[str, Any]) -> Any:
    body = {
        "protocol": "aegismesh.action.v1",
        "agent_id": "scout_01" if MARKET_ACTIONS[action] != "manage:task" else "creator",
        "key_epoch": 1,
        "scope": MARKET_ACTIONS[action],
        "nonce": 1,
        "timestamp_ms": 1800000000000,
        "task_id": "presence" if action == "heartbeat" else "task_001",
        "payload_hash": digest(payload),
        "action": action,
    }
    return Body(
        openapi_examples={
            "signed": {
                "summary": "Replace IDs and time, recompute the payload hash and sign the body",
                "value": {"body": body, "payload": payload, "signature": "BASE64_SIGNATURE"},
            }
        }
    )
