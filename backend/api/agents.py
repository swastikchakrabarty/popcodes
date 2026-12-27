from fastapi import APIRouter
from sqlalchemy import select

from backend.database.models import Agent, Capability, Lease
from backend.database.repositories import require_agent
from backend.database.session import transaction
from backend.dependencies import Config, Database, Limit, Offset, Reader
from backend.schemas.agents import (
    AgentView,
    CapabilityView,
    Identifier,
    Intent,
    LeaseView,
    Registration,
    Statement,
)
from backend.schemas.responses import Page
from backend.services import governance, registration

router = APIRouter(prefix="/agents", tags=["agents"])


@router.post("/challenge", status_code=201)
def challenge(data: Intent, db: Database, config: Config) -> Statement:
    with transaction(db, write=True) as session:
        governance.require_unfrozen(session)
        return registration.issue(session, data, config)


@router.post("/register", status_code=201)
def register(data: Registration, db: Database, config: Config) -> AgentView:
    with transaction(db, write=True) as session:
        governance.require_unfrozen(session)
        agent = registration.register(session, data, config)
        return AgentView.model_validate(agent, from_attributes=True)


@router.get("")
def agents(session: Reader, limit: Limit = 25, offset: Offset = 0) -> Page[AgentView]:
    query = select(Agent).order_by(Agent.agent_id).offset(offset).limit(limit + 1)
    rows = session.scalars(query).all()
    return Page(
        items=[AgentView.model_validate(row, from_attributes=True) for row in rows[:limit]],
        offset=offset,
        limit=limit,
        has_more=len(rows) > limit,
    )


@router.get("/{agent_id}")
def detail(agent_id: Identifier, session: Reader) -> AgentView:
    return AgentView.model_validate(require_agent(session, agent_id), from_attributes=True)


@router.get("/{agent_id}/capabilities")
def capabilities(
    agent_id: Identifier, session: Reader, limit: Limit = 25, offset: Offset = 0
) -> Page[CapabilityView]:
    require_agent(session, agent_id)
    query = select(Capability).filter_by(agent_id=agent_id).order_by(Capability.capability_name)
    rows = session.scalars(query.offset(offset).limit(limit + 1)).all()
    return Page(
        items=[CapabilityView.model_validate(row, from_attributes=True) for row in rows[:limit]],
        offset=offset,
        limit=limit,
        has_more=len(rows) > limit,
    )


@router.get("/{agent_id}/leases")
def leases(
    agent_id: Identifier, session: Reader, limit: Limit = 25, offset: Offset = 0
) -> Page[LeaseView]:
    require_agent(session, agent_id)
    query = (
        select(Lease).filter_by(agent_id=agent_id).order_by(Lease.allowed_scope, Lease.key_epoch)
    )
    rows = session.scalars(query.offset(offset).limit(limit + 1)).all()
    return Page(
        items=[LeaseView.model_validate(row, from_attributes=True) for row in rows[:limit]],
        offset=offset,
        limit=limit,
        has_more=len(rows) > limit,
    )
