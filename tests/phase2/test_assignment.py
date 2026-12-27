import asyncio
from contextlib import AsyncExitStack

import pytest
from sqlalchemy import select, text

from backend.app import create_app
from backend.core.canonical import digest
from backend.core.crypto import public_key, verify
from backend.database.models import (
    Agent,
    Assignment,
    Bid,
    CapacityReservation,
    Lease,
    StakeReservation,
    Task,
)
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.services.registry import configure
from backend.services.revocation import revoke
from scripts.market_client import SCOUT, reference
from scripts.offline import offline_client


async def test_signed_contract_restart_and_cancel(app, client, lab, auction, decision, engine):
    contract = await lab.assign(decision)
    assert digest(contract["contract"]) == contract["contract_hash"]
    for role, name in [("offer", "scout"), ("acceptance", "creator")]:
        proof = contract["contract"][role]
        assert verify(public_key(lab.clients[name].key), proof["body"], proof["signature"])
        assert proof["body"]["payload_hash"] == digest(proof["payload"])
    assert (
        digest(contract["contract"]["offer"])
        == contract["contract"]["acceptance"]["payload"]["signature_reference"]
    )
    with pytest.raises(Problem), transaction(engine, write=True) as db:
        configure(db, "scout", 1, False, 10)
    async with offline_client(create_app(app.state.settings, clock=lambda: lab.now)) as fresh:
        assert (await fresh.get("tasks/audit/assignment")).json() == contract
        assert (await fresh.get("agents/scout/assignments")).json()["items"] == [contract]
        assert (await fresh.get("agents/scout")).json()["stake_locked"] == 200
        assert (await fresh.get("agents/scout/workload")).json()["active_tasks"] == ["audit"]
        assert (await fresh.get("tasks/audit/ranking")).json() == decision
        assert (await fresh.get("tasks/audit/candidates")).json()["items"] == decision[
            "ranked_candidates"
        ]
    assert (await lab.assign(decision, 409))["error"]["code"] == "not_assignable"
    await lab.send("tasks/audit/cancel", "creator", "cancel_task", "audit", reference(auction))
    await lab.send("tasks/audit/cancel", "creator", "cancel_task", "audit", reference(auction), 409)
    assert (await client.get("agents/scout")).json()["stake_locked"] == 0
    assert (await client.get("agents/scout/workload")).json()["active_tasks"] == []
    assert (await client.get("tasks/audit/assignment")).json()["released_at"] == lab.now
    assert [x["status"] for x in (await client.get("tasks/audit/history")).json()["items"]] == [
        "DRAFT",
        "OPEN",
        "BIDDING",
        "ASSIGNED",
        "CANCELLED",
    ]
    trace = await client.get("trace/audit?limit=100")
    assert trace.text.count("RESERVATION_RELEASED") == 1
    assert "Synthetic contract fixture" not in trace.text
    assert proof["signature"] not in trace.text
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_expiration_releases_at_exact_deadline(lab, auction, decision, engine, client):
    await lab.assign(decision)
    lab.now = auction["task_deadline"] - 1
    assert (await client.get("tasks/audit")).json()["status"] == "ASSIGNED"
    lab.now += 1
    assert (await client.get("tasks/audit")).json()["status"] == "EXPIRED"
    with transaction(engine) as db:
        assert db.get_one(Agent, "scout").stake_locked == 0
        for model in (Assignment, StakeReservation, CapacityReservation):
            assert db.get_one(model, "audit").released_at == lab.now
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_modified_acceptance_superseded_and_timed_out(lab, auction, decision, client):
    wrong = {**decision["contract_terms"], "stake_offered": 0}
    response = await lab.send("tasks/audit/assign", "creator", "assign_task", "audit", wrong, 409)
    assert response["error"]["code"] == "contract_mismatch"
    latest = await lab.discover(auction)
    assert latest["decision_hash"] == decision["decision_hash"]
    assert (await lab.assign(decision, 409))["error"]["code"] == "stale_discovery"
    lab.now += 30000
    assert (await lab.assign(latest, 409))["error"]["code"] == "stale_discovery"
    lab.now = auction["task_deadline"]
    assert (await lab.assign(latest, 409))["error"]["code"] == "not_assignable"
    assert (await client.get("tasks/audit")).json()["status"] == "EXPIRED"


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ("lease", "LEASE_EXPIRED"),
        ("epoch", "EPOCH_MISMATCH"),
        ("revoked", "AGENT_REVOKED"),
        ("quarantine", "AGENT_QUARANTINED"),
        ("draining", "AGENT_DRAINING"),
        ("balance", "INSUFFICIENT_STAKE"),
        ("busy", "CONCURRENCY_LIMIT"),
        ("offline", "AGENT_OFFLINE"),
        ("owner", "OWNER_CONFLICT"),
    ],
)
async def test_revalidation(app, lab, engine, auction, decision, change, reason):
    with transaction(engine, write=True) as db:
        agent = db.get_one(Agent, "scout")
        if change == "lease":
            db.scalars(
                select(Lease).filter_by(agent_id="scout", allowed_scope="read:contract")
            ).one().expires_at = lab.now
        elif change == "epoch":
            agent.key_epoch += 1
        elif change == "revoked":
            revoke(db, "scout")
        elif change == "quarantine":
            agent.status = "QUARANTINED"
        elif change == "draining":
            configure(db, "scout", 1, True)
        elif change == "balance":
            agent.stake_locked = 200
        elif change == "busy":
            configure(db, "scout", 0, False)
        elif change == "owner":
            agent.owner_id = "owner_creator"
        else:
            app.state.settings.discovery_ttl_seconds = 60
            lab.now += 45000
    assert (await lab.assign(decision, 409))["error"]["code"] == "stale_discovery"
    fresh = await lab.discover(auction)
    assert reason in fresh["rejection_reasons"]["scout"]
    assert fresh["selected_agent"] is None
    with transaction(engine) as db:
        assert db.get(Assignment, "audit") is None


async def test_signed_bid_expiry_before_assignment(lab, auction):
    await lab.bid("scout", auction, expires_at=lab.now + 3000)
    run = await lab.discover(auction)
    lab.now += 3000
    assert (await lab.assign(run, 409))["error"]["code"] == "stale_discovery"


async def test_bid_corruption_is_not_signed(lab, decision, engine):
    with transaction(engine, write=True) as db:
        db.get_one(Bid, decision["contract_terms"]["bid_id"]).stake_offered = 201
    assert (await lab.assign(decision, 409))["error"]["code"] == "invalid_bid_proof"


async def test_storage_error_rolls_back_and_nonce_can_retry(lab, decision, engine, client):
    with transaction(engine, write=True) as db:
        db.execute(
            text(
                "CREATE TRIGGER fail_capacity BEFORE INSERT ON capacity_reservations BEGIN SELECT RAISE(ABORT,'test failure'); END"
            )
        )
        before = db.get_one(Agent, "creator").last_accepted_nonce
    request = lab.envelope("creator", "assign_task", "audit", decision["contract_terms"])
    assert (await client.post("tasks/audit/assign", json=request)).status_code == 500
    with transaction(engine, write=True) as db:
        assert db.get_one(Agent, "creator").last_accepted_nonce == before
        assert db.get_one(Agent, "scout").stake_locked == 0
        assert db.get_one(Task, "audit").task_status == "BIDDING"
        for model in (Assignment, StakeReservation, CapacityReservation):
            assert db.get(model, "audit") is None
        db.execute(text("DROP TRIGGER fail_capacity"))
    assert "STAKE_RESERVED" not in (await client.get("trace/audit?limit=100")).text
    assert (await client.post("tasks/audit/assign", json=request)).status_code == 201


async def test_duplicate_race(app, lab, decision, client):
    request = lab.envelope("creator", "assign_task", "audit", decision["contract_terms"])
    async with AsyncExitStack() as stack:
        clients = [
            await stack.enter_async_context(
                offline_client(create_app(app.state.settings, clock=lambda: lab.now))
            )
            for _ in range(8)
        ]
        results = await asyncio.gather(
            *(c.post("tasks/audit/assign", json=request) for c in clients)
        )
    assert sorted(r.status_code for r in results) == [201] + [409] * 7
    assert (await client.get("agents/scout")).json()["stake_locked"] == 200
    assert (await client.get("agents/scout/workload")).json()["workload"] == 1
    assert (await client.get("ledger/verify")).json()["valid"]


@pytest.mark.parametrize(
    ("slots", "stake", "reason"), [(1, 500, "CONCURRENCY_LIMIT"), (2, 300, "INSUFFICIENT_STAKE")]
)
async def test_overlapping_auctions_cannot_overcommit(lab, engine, client, slots, stake, reason):
    with transaction(engine, write=True) as db:
        configure(db, "scout", slots, False, stake)
    await lab.pulse("scout")
    # Separate principals ensure neither side can lose the race due to nonce ordering.
    await lab.register("other", ["manage:task"])
    draft = await lab.send("tasks", "other", "create_task", "two", lab.terms(), 201)
    second = await lab.send("tasks/two/publish", "other", "publish_task", "two", reference(draft))
    specs = [await lab.publish("one"), second]
    for spec in specs:
        await lab.bid("scout", spec)

    async def discover(spec):
        return await lab.send(
            "tasks/" + spec["task_id"] + "/discover",
            spec["creator_agent_id"],
            "discover",
            spec["task_id"],
            reference(spec),
            201,
        )

    runs = [await discover(spec) for spec in specs]
    requests = [
        lab.envelope(spec["creator_agent_id"], "assign_task", run["task_id"], run["contract_terms"])
        for spec, run in zip(specs, runs, strict=True)
    ]
    results = await asyncio.gather(
        *(
            client.post("tasks/" + run["task_id"] + "/assign", json=req)
            for run, req in zip(runs, requests, strict=True)
        )
    )
    assert sorted(r.status_code for r in results) == [201, 409]
    loser = next(spec for spec, r in zip(specs, results, strict=True) if r.status_code == 409)
    failure = next(response for response in results if response.status_code == 409)
    assert failure.json()["error"]["code"] == "stale_discovery"
    assert reason in (await discover(loser))["rejection_reasons"]["scout"]
    assert (await client.get("agents/scout")).json()["stake_locked"] == 200
    assert (await client.get("agents/scout/workload")).json()["workload"] == 1
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_contract_integrity_on_read(lab, decision, engine, client):
    await lab.assign(decision)
    with transaction(engine, write=True) as db:
        db.get_one(Assignment, "audit").contract_hash = "0" * 64
    response = await client.get("tasks/audit/assignment")
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "corrupt_contract"
    with transaction(engine, write=True) as db:
        db.get_one(Assignment, "audit").contract_json = "{"
    malformed = await client.get("tasks/audit/assignment")
    assert malformed.status_code == 409 and malformed.json()["error"]["code"] == "corrupt_contract"


async def test_malformed_bid_proof_returns_409(lab, decision, engine):
    with transaction(engine, write=True) as db:
        db.get_one(Bid, decision["contract_terms"]["bid_id"]).signed_offer = "{"
    assert (await lab.assign(decision, 409))["error"]["code"] == "invalid_bid_proof"


async def test_alternate_no_longer_has_time_to_finish(lab, auction):
    await lab.register("alternate", SCOUT, 0.1, 300)
    await lab.pulse("alternate")
    # Bids admitted just before close can later become impossible even without expiring.
    await lab.bid("scout", auction, proposed_execution_time=10)
    await lab.bid("alternate", auction, proposed_execution_time=60)
    lab.now = auction["task_deadline"] - 60000
    for name in ["scout", "alternate"]:
        await lab.pulse(name)
    result = await lab.discover(auction)
    assert result["eligible_candidate_count"] == 2
    lab.now += 1
    assert (await lab.assign(result, 409))["error"]["code"] == "stale_discovery"
    revised = await lab.discover(auction)
    assert revised["rejection_reasons"]["alternate"] == ["INVALID_BID"]
    assert (await lab.assign(revised))["agent_id"] == "scout"


async def test_assignment_guards_and_all_ledger_events(app, lab, auction, decision, client):
    await lab.register("other", ["manage:task"])
    assert (
        await lab.send(
            "tasks/audit/assign", "other", "assign_task", "audit", decision["contract_terms"], 403
        )
    )["error"]["code"] == "not_creator"
    wrong_run = {**decision["contract_terms"], "discovery_id": "missing_run"}
    assert (
        await lab.send("tasks/audit/assign", "creator", "assign_task", "audit", wrong_run, 409)
    )["error"]["code"] == "stale_discovery"
    open_only = await lab.publish("open_only")
    assert (
        await lab.send(
            "tasks/open_only/assign",
            "creator",
            "assign_task",
            "open_only",
            {**decision["contract_terms"], "specification_hash": open_only["specification_hash"]},
            409,
        )
    )["error"]["code"] == "not_assignable"

    # Exercise full Phase 2 ledger event coverage across scenario actions.
    decision = await lab.discover(auction)
    await lab.assign(decision)
    await lab.send("tasks/audit/cancel", "creator", "cancel_task", "audit", reference(auction))
    lab.now = open_only["task_deadline"]
    assert (await client.get("tasks/open_only")).json()["status"] == "EXPIRED"
    await lab.register("rejected_bidder", SCOUT, 0.1, 50)
    await lab.pulse("rejected_bidder")
    await lab.pulse("scout")
    expirable = await lab.publish("expirable")
    await lab.bid("rejected_bidder", expirable, 403)
    withdrawn = await lab.bid("scout", expirable)
    await lab.send(
        f"bids/{withdrawn['bid_id']}/withdraw",
        "scout",
        "withdraw_bid",
        "expirable",
        {"bid_id": withdrawn["bid_id"]},
    )
    await lab.discover(expirable)
    lab.now += app.state.settings.offline_seconds * 1000
    assert (await client.get("agents/scout/availability")).json()["availability"] == "OFFLINE"

    events = (await client.get("ledger/events?limit=100")).json()["items"]
    seen = {e["event_type"] for e in events}
    expected_events = {
        "AGENT_HEARTBEAT",
        "AGENT_OFFLINE",
        "TASK_CREATED",
        "TASK_PUBLISHED",
        "TASK_CANCELLED",
        "BID_SUBMITTED",
        "BID_REJECTED",
        "BID_WITHDRAWN",
        "DISCOVERY_STARTED",
        "CANDIDATE_EVALUATED",
        "CANDIDATE_REJECTED",
        "DISCOVERY_COMPLETED",
        "AGENT_SELECTED",
        "STAKE_RESERVED",
        "CAPACITY_RESERVED",
        "TASK_ASSIGNED",
        "RESERVATION_RELEASED",
        "TASK_EXPIRED",
    }
    assert expected_events <= seen
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_discovery_ttl_exact_boundary_and_revoked_worker_release(
    app, lab, auction, decision, engine, client
):
    lab.now += app.state.settings.discovery_ttl_seconds * 1000 - 1
    assert (await lab.assign(decision))["agent_id"] == "scout"
    with transaction(engine, write=True) as db:
        revoke(db, "scout")
    await lab.send("tasks/audit/cancel", "creator", "cancel_task", "audit", reference(auction))
    assert (await client.get("agents/scout")).json()["stake_locked"] == 0
    assert (await client.get("agents/scout/workload")).json()["active_tasks"] == []


@pytest.mark.parametrize(("slots", "stake"), [(1, 500), (2, 300)])
async def test_overlapping_auctions_independent_engines_cannot_overcommit(
    app, lab, engine, client, slots, stake
):
    with transaction(engine, write=True) as db:
        configure(db, "scout", slots, False, stake)
    await lab.pulse("scout")
    await lab.register("other", ["manage:task"])
    draft = await lab.send("tasks", "other", "create_task", "two", lab.terms(), 201)
    second = await lab.send("tasks/two/publish", "other", "publish_task", "two", reference(draft))
    specs = [await lab.publish("one"), second]
    for spec in specs:
        await lab.bid("scout", spec)
    runs = [
        await lab.send(
            "tasks/" + spec["task_id"] + "/discover",
            spec["creator_agent_id"],
            "discover",
            spec["task_id"],
            reference(spec),
            201,
        )
        for spec in specs
    ]
    requests = [
        lab.envelope(spec["creator_agent_id"], "assign_task", run["task_id"], run["contract_terms"])
        for spec, run in zip(specs, runs, strict=True)
    ]
    async with AsyncExitStack() as stack:
        clients = [
            await stack.enter_async_context(
                offline_client(create_app(app.state.settings, clock=lambda: lab.now))
            )
            for _ in range(2)
        ]
        results = await asyncio.gather(
            *(
                c.post("tasks/" + run["task_id"] + "/assign", json=req)
                for c, run, req in zip(clients, runs, requests, strict=True)
            )
        )
    assert sorted(r.status_code for r in results) == [201, 409]
    assert (await client.get("agents/scout")).json()["stake_locked"] == 200
    assert (await client.get("agents/scout/workload")).json()["workload"] == 1
    assert (await client.get("ledger/verify")).json()["valid"]
