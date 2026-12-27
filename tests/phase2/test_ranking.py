from itertools import permutations

import pytest
from pydantic import ValidationError
from sqlalchemy import text

from backend.config import Weights
from backend.core.discovery import evaluate
from backend.core.eligibility import reasons
from backend.core.ranking import components, order, reputation_points, score
from backend.database.session import transaction
from backend.schemas.discovery import Breakdown, Candidate, Evaluation, Snapshot
from backend.schemas.market import Listing, TaskSpec
from scripts.market_client import SCOUT


def test_weight_validation_and_boundaries():
    with pytest.raises(ValidationError):
        Weights(effective_trust=26)
    with pytest.raises(ValidationError):
        Weights(available_capacity=-1)
    with pytest.raises(ValidationError):
        Weights.model_validate({"historical_reliability": 10.0})
    for value in [0, 1, 9999, 10000]:
        assert score(Breakdown(**dict.fromkeys(Breakdown.model_fields, value)), Weights()) == value
    assert reputation_points(0.12349) == 1234
    assert reputation_points(0.29) == 2900


def test_tie_order():
    def row(name, trust=5000, fit=10000, load=2, points=7500):
        parts = Breakdown(
            capability_fit=fit,
            effective_trust=trust,
            available_capacity=5000,
            stake_sufficiency=5000,
            historical_reliability=5000,
        )
        return Evaluation(
            agent_id=name,
            bid_id=None,
            workload=load,
            score=points,
            components=parts,
            rejection_reasons=[],
        )

    rows = [
        row("b"),
        row("a"),
        row("trust", trust=5500),
        row("less_work", load=1),
        row("weaker", fit=9000),
        row("first", points=7501),
    ]
    assert [x.agent_id for x in sorted(rows, key=order)] == [
        "first",
        "trust",
        "less_work",
        "a",
        "b",
        "weaker",
    ]


async def test_replay_shuffled_input_and_shortlist(lab, client, engine):
    await lab.register("alpha", SCOUT, 0.75, 900)
    await lab.register("new", SCOUT, 0.0, 100)
    spec = await lab.publish(maximum_candidates=2)
    for name in ["scout", "new", "alpha"]:
        await lab.pulse(name)
        await lab.bid(name, spec, stake_offered={"alpha": 900, "new": 100, "scout": 200}[name])
    outcome = await lab.discover(spec)
    assert outcome["selected_agent"] == "alpha" and outcome["selected_score"] == 8875
    assert outcome["eligible_candidate_count"] == 3
    assert [r["agent_id"] for r in outcome["ranked_alternates"]] == ["scout"]
    assert outcome["score_breakdowns"]["new"]["historical_reliability"] == 5000
    assert outcome["score_breakdowns"]["new"]["stake_sufficiency"] == 5000
    assert outcome["score_breakdowns"]["alpha"]["stake_sufficiency"] == 10000
    url = "discovery/" + outcome["discovery_id"]
    data = (await client.get(url)).json()
    inputs = Snapshot.model_validate(data["snapshot"])
    for perm in permutations(inputs.candidates):
        replay, _ = evaluate(inputs.model_copy(update={"candidates": list(perm)}))
        assert replay.decision_hash == outcome["decision_hash"]
        assert replay.selected_agent == "alpha"
    inputs.evaluation_timestamp = spec["task_deadline"]
    expired, _ = evaluate(inputs)
    assert "TASK_EXPIRED" in expired.rejection_reasons["alpha"]
    await lab.assign(outcome)
    assert (await client.get(url)).json() == data
    assert len((await client.get("tasks/audit/candidates?limit=1&offset=2")).json()["items"]) == 1
    with transaction(engine, write=True) as db:
        db.execute(text("UPDATE discovery_runs SET decision_hash='corrupt'"))
    assert (await client.get(url)).status_code == 409


async def test_zero_stake_and_custom_policy(lab, app):
    app.state.settings.ranking_weights = Weights(
        capability_fit=0,
        effective_trust=100,
        available_capacity=0,
        stake_sufficiency=0,
        historical_reliability=0,
    )
    await lab.pulse("scout")
    spec = await lab.publish(minimum_stake=0)
    await lab.bid("scout", spec, stake_offered=0)
    run = await lab.discover(spec)
    assert run["selected_score"] == 7500
    assert run["score_breakdowns"]["scout"]["stake_sufficiency"] == 10000


async def test_incompatible_schema_and_no_leased_scope(lab):
    await lab.pulse("scout")
    spec = await lab.publish(expected_output_schema_hash="f" * 64, required_scopes=["read:brief"])
    outcome = await lab.discover(spec)
    assert {"MISSING_SCOPE", "SCHEMA_MISMATCH"} <= set(outcome["rejection_reasons"]["scout"])
    assert outcome["rejected_candidates"][0]["score"] is None


async def test_malformed_discovery_snapshot_returns_409(lab, client, engine):
    await lab.pulse("scout")
    spec = await lab.publish()
    await lab.bid("scout", spec)
    outcome = await lab.discover(spec)
    with transaction(engine, write=True) as db:
        db.execute(text("UPDATE discovery_runs SET snapshot_json='{'"))
    res = await client.get("discovery/" + outcome["discovery_id"])
    assert res.status_code == 409 and res.json()["error"]["code"] == "corrupt_decision"


async def test_historical_replay_independent_of_weight_changes_and_empty_pool(lab, client, app):
    await lab.pulse("scout")
    spec = await lab.publish()
    await lab.bid("scout", spec)
    outcome = await lab.discover(spec)
    app.state.settings.ranking_weights = Weights(
        capability_fit=100,
        effective_trust=0,
        available_capacity=0,
        stake_sufficiency=0,
        historical_reliability=0,
    )
    replayed = (await client.get("discovery/" + outcome["discovery_id"])).json()["decision"]
    assert replayed == outcome

    empty_snap = Snapshot(
        task=TaskSpec.model_validate(spec),
        creator_owner="owner_creator",
        candidates=[],
        weights=Weights(),
        evaluation_timestamp=lab.now,
    )
    empty_rank_1, _ = evaluate(empty_snap)
    empty_rank_2, _ = evaluate(empty_snap)
    assert empty_rank_1.selected_agent is None
    assert empty_rank_1.evaluated_candidate_count == 0
    assert empty_rank_1.decision_hash == empty_rank_2.decision_hash

    zero_cap = Candidate(
        profile=Listing(
            agent_id="zero_cap",
            availability="BUSY",
            last_heartbeat=lab.now,
            maximum_concurrency=0,
            active_tasks=[],
            workload=0,
            available_capacity=0,
            heartbeat_interval_seconds=15,
            offline_seconds=45,
            owner_id="owner_other",
            status="ACTIVE",
            reputation=5000,
            available_stake=5,
            capabilities=["emit:claims"],
            active_scopes=["agent:heartbeat", "submit:bid", "read:contract", "emit:claims"],
        ),
        key_epoch=1,
        schemas={"emit:claims": [spec["input_schema_hash"], spec["expected_output_schema_hash"]]},
        expired_scopes=[],
        stale_scopes=[],
        bid=None,
        effective_trust=5000,
        historical_reliability=5000,
    )
    zero_task = TaskSpec.model_validate({**spec, "minimum_stake": 0})
    parts = components(zero_task, zero_cap)
    assert parts.available_capacity == 0 and parts.stake_sufficiency == 10000
    assert "AGENT_BUSY" in reasons(zero_task, "owner_creator", zero_cap, lab.now)
    # Offering more stake than available on a zero-minimum-stake task fails eligibility.
    await lab.register("low_bal", SCOUT, 0.5, 5)
    await lab.pulse("low_bal")
    zero_min_spec = await lab.publish("zero_min", minimum_stake=0)
    assert (await lab.bid("low_bal", zero_min_spec, 403, stake_offered=10))["error"][
        "code"
    ] == "INSUFFICIENT_STAKE"
