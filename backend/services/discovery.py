from uuid import uuid4

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import Settings
from backend.core.canonical import canonical, digest
from backend.core.discovery import evaluate
from backend.core.ledger import append
from backend.database.models import Bid, CandidateEvaluation, DiscoveryRun, Event, Task
from backend.database.repositories import require_agent
from backend.exceptions import Problem
from backend.schemas.discovery import Discovery, Evidence, Snapshot
from backend.schemas.market import Acceptance
from backend.services.bidding import open_task, verified_offer, view
from backend.services.registry import profiles
from backend.services.tasks import LIVE_BIDS, describe


def snapshot(db: Session, task: Task, config: Settings, now: int) -> Snapshot:
    creator = require_agent(db, task.creator_agent_id)
    candidates = [c for c in profiles(db, config, now) if c.profile.agent_id != creator.agent_id]
    # Prefer the live offer. Include the latest terminal offer to explain exclusion.
    offers = {
        b.agent_id: b
        for b in db.scalars(
            select(Bid)
            .filter_by(task_id=task.task_id)
            .order_by(Bid.status.in_(LIVE_BIDS), Bid.auth_sequence)
        )
    }
    for candidate in candidates:
        bid = offers.get(candidate.profile.agent_id)
        if bid:
            candidate.bid = view(bid)
            if bid.status in LIVE_BIDS and bid.agent_key_epoch == candidate.key_epoch:
                verified_offer(db, bid)
    return Snapshot(
        task=describe(db, task),
        creator_owner=creator.owner_id,
        candidates=candidates,
        weights=config.ranking_weights,
        evaluation_timestamp=now,
    )


def latest(db: Session, task_id: str) -> DiscoveryRun:
    run = db.scalar(
        select(DiscoveryRun)
        .filter_by(task_id=task_id)
        .order_by(DiscoveryRun.run_number.desc())
        .limit(1)
    )
    if run is None:
        raise Problem(404, "no_discovery", "No discovery run for task")
    return run


def evidence(db: Session, discovery_id: str) -> Evidence:
    run = db.scalar(select(DiscoveryRun).filter_by(discovery_id=discovery_id))
    if run is None:
        raise Problem(404, "unknown_discovery", "Discovery run not found")
    try:
        decision = Discovery.model_validate_json(run.result_json)
        inputs = Snapshot.model_validate_json(run.snapshot_json)
    except ValidationError as exc:
        raise Problem(409, "corrupt_decision", "Discovery evidence failed replay") from exc
    replay, _ = evaluate(inputs)
    event = db.get_one(Event, run.ledger_sequence)
    if (
        decision.discovery_id != discovery_id
        or decision.task_id != run.task_id
        or replay.model_dump() != decision.model_dump(exclude={"discovery_id", "contract_terms"})
        or event.payload_hash != digest(decision.model_dump())
        or run.decision_hash != replay.decision_hash
    ):
        raise Problem(409, "corrupt_decision", "Discovery evidence failed replay")
    return Evidence(decision=decision, snapshot=inputs)


def discover(db: Session, task: Task, config: Settings, now: int) -> Discovery:
    open_task(db, task.task_id)
    run_id = uuid4().hex
    inputs = snapshot(db, task, config, now)
    ranking, evaluations = evaluate(inputs)
    append(
        db,
        "DISCOVERY_STARTED",
        ranking.snapshot_hash,
        task=task.task_id,
        actor=task.creator_agent_id,
        metadata={"discovery_id": run_id},
    )
    terms = None
    for item in evaluations:
        append(
            db,
            "CANDIDATE_REJECTED" if item.rejection_reasons else "CANDIDATE_EVALUATED",
            digest(item.model_dump()),
            task=task.task_id,
            metadata={
                "agent_id": item.agent_id,
                "discovery_id": run_id,
                "reasons": ",".join(item.rejection_reasons),
            },
        )
    if ranking.selected_agent:
        winner = next(c for c in inputs.candidates if c.profile.agent_id == ranking.selected_agent)
        assert winner.bid
        terms = Acceptance(
            specification_hash=task.specification_hash,
            discovery_id=run_id,
            decision_hash=ranking.decision_hash,
            bid_id=winner.bid.bid_id,
            signature_reference=winner.bid.signature_reference,
            selected_agent=ranking.selected_agent,
            stake_offered=winner.bid.stake_offered,
        )
        append(
            db,
            "AGENT_SELECTED",
            ranking.decision_hash,
            task=task.task_id,
            metadata={"agent_id": ranking.selected_agent, "discovery_id": run_id},
        )
    result = Discovery(**ranking.model_dump(), discovery_id=run_id, contract_terms=terms)
    event = append(
        db,
        "DISCOVERY_COMPLETED",
        digest(result.model_dump()),
        actor=task.creator_agent_id,
        task=task.task_id,
        metadata={"discovery_id": run_id, "decision_hash": ranking.decision_hash},
    )
    db.add(
        DiscoveryRun(
            discovery_id=run_id,
            task_id=task.task_id,
            evaluation_timestamp=now,
            snapshot_json=canonical(inputs.model_dump()).decode(),
            result_json=canonical(result.model_dump()).decode(),
            decision_hash=ranking.decision_hash,
            ledger_sequence=event.sequence_number,
        )
    )
    db.flush()
    db.add_all(
        CandidateEvaluation(
            discovery_id=run_id,
            agent_id=e.agent_id,
            score=e.score,
            evaluation_json=canonical(e.model_dump()).decode(),
        )
        for e in evaluations
    )
    return result
