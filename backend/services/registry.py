from collections import defaultdict
from typing import cast

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import digest
from backend.core.ledger import append
from backend.core.liveness import concurrency, presence
from backend.core.ranking import ProvisionalTrust, TrustPolicy, reputation_points
from backend.database.models import (
    Agent,
    Availability,
    Capability,
    CapacityReservation,
    Heartbeat,
    Lease,
)
from backend.database.repositories import require_agent
from backend.schemas.discovery import Candidate
from backend.schemas.envelopes import Envelope
from backend.schemas.market import Lifecycle, Listing, Workload


def workload(
    state: Availability | None, agent: Agent, config: Settings, now: int, tasks: list[str]
) -> Workload:
    last = state.last_heartbeat if state and state.heartbeat_epoch == agent.key_epoch else None
    maximum = concurrency(
        agent.status, state.maximum_concurrency if state else config.maximum_concurrency, config
    )
    return Workload(
        agent_id=agent.agent_id,
        availability=presence(
            last, now, config.offline_seconds, bool(state and state.draining), len(tasks), maximum
        ),
        last_heartbeat=last,
        maximum_concurrency=maximum,
        active_tasks=sorted(tasks),
        workload=len(tasks),
        available_capacity=max(0, maximum - len(tasks)),
        heartbeat_interval_seconds=config.heartbeat_interval_seconds,
        offline_seconds=config.offline_seconds,
    )


def current(db: Session, agent_id: str, config: Settings, now: int) -> Workload:
    agent = require_agent(db, agent_id)
    tasks = db.scalars(
        select(CapacityReservation.task_id).filter_by(agent_id=agent_id, released_at=None)
    )
    return workload(db.get(Availability, agent_id), agent, config, now, list(tasks))


def heartbeat(db: Session, agent: Agent, env: Envelope, config: Settings, now: int) -> Workload:
    state = db.get(Availability, agent.agent_id)
    if state is None:
        state = Availability(
            agent_id=agent.agent_id, maximum_concurrency=config.maximum_concurrency
        )
        db.add(state)
    state.last_heartbeat = now
    state.heartbeat_epoch = agent.key_epoch
    state.offline_recorded = False
    ref = digest(env.model_dump())
    db.add(
        Heartbeat(
            agent_id=agent.agent_id,
            nonce=env.body.nonce,
            key_epoch=agent.key_epoch,
            received_at=now,
            signature_reference=ref,
        )
    )
    append(db, "AGENT_HEARTBEAT", ref, actor=agent.agent_id, metadata={"received_at": now})
    return current(db, agent.agent_id, config, now)


def profiles(
    db: Session,
    config: Settings,
    now: int,
    agent_id: str | None = None,
    trust: TrustPolicy = ProvisionalTrust(),
) -> list[Candidate]:
    """Bulk read each relation once for discovery. Narrow to a single principal for bids."""
    agents = select(Agent, Availability).outerjoin(Availability).order_by(Agent.agent_id)
    leases = select(Lease).order_by(Lease.allowed_scope, Lease.key_epoch)
    caps = select(Capability).order_by(Capability.capability_name)
    slots = select(CapacityReservation).filter_by(released_at=None)
    if agent_id:
        agents = agents.where(Agent.agent_id == agent_id)
        leases = leases.filter_by(agent_id=agent_id)
        caps = caps.filter_by(agent_id=agent_id)
        slots = slots.filter_by(agent_id=agent_id)
    schemas: dict[str, dict[str, list[str]]] = defaultdict(dict)
    tasks: dict[str, list[str]] = defaultdict(list)
    grants: dict[str, list[Lease]] = defaultdict(list)
    for cap in db.scalars(caps):
        schemas[cap.agent_id][cap.capability_name] = [cap.input_schema_hash, cap.output_schema_hash]
    for slot in db.scalars(slots):
        tasks[slot.agent_id].append(slot.task_id)
    for lease in db.scalars(leases):
        grants[lease.agent_id].append(lease)
    results = []
    for agent, state in db.execute(agents):
        aid = agent.agent_id
        live, expired, stale = [], [], []
        for lease in grants[aid]:
            if lease.key_epoch != agent.key_epoch:
                stale.append(lease.allowed_scope)
            elif lease.revoked_at is not None:
                continue
            elif lease.expires_at <= now:
                expired.append(lease.allowed_scope)
            elif lease.issued_at <= now:
                live.append(lease.allowed_scope)
        points = reputation_points(agent.reputation)
        effective, reliability = trust.scores(aid, points)
        load = workload(state, agent, config, now, tasks[aid])
        listing = Listing(
            **load.model_dump(),
            owner_id=agent.owner_id,
            status="REVOKED" if agent.revoked_at is not None else cast(Lifecycle, agent.status),
            reputation=points,
            available_stake=agent.stake_total - agent.stake_locked,
            capabilities=list(schemas[aid]),
            active_scopes=live,
        )
        results.append(
            Candidate(
                profile=listing,
                key_epoch=agent.key_epoch,
                schemas=schemas[aid],
                expired_scopes=expired,
                stale_scopes=stale,
                bid=None,
                effective_trust=effective,
                historical_reliability=reliability,
            )
        )
    return results


def configure(
    db: Session, agent_id: str, maximum: int, draining: bool, stake: int | None = None
) -> None:
    """Operator-only limits. Locked collateral cannot be withdrawn."""
    from backend.exceptions import Problem

    agent = require_agent(db, agent_id)
    if stake is not None:
        if not agent.stake_locked <= stake <= 2**53 - 1:
            raise Problem(409, "invalid_balance", "Stake must cover all active reservations")
        agent.stake_total = stake
    state = db.get(Availability, agent_id)
    if state is None:
        state = Availability(agent_id=agent_id)
        db.add(state)
    state.maximum_concurrency = maximum
    state.draining = draining
    limits = {
        "agent_id": agent_id,
        "maximum": maximum,
        "draining": int(draining),
        "stake_total": agent.stake_total,
    }
    append(
        db,
        "AGENT_LIMITS_CHANGED",
        digest(limits),
        metadata={"agent_id": agent_id, "operator": "local"},
    )
