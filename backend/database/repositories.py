from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.database.models import Agent, Lease
from backend.exceptions import Problem


def require_agent(session: Session, agent_id: str) -> Agent:
    agent = session.get(Agent, agent_id)
    if agent is None:
        raise Problem(404, "agent_not_found", "Agent does not exist")
    return agent


def find_lease(session: Session, agent: Agent, scope: str) -> Lease | None:
    return session.scalar(
        select(Lease).filter_by(
            agent_id=agent.agent_id, allowed_scope=scope, key_epoch=agent.key_epoch
        )
    )
