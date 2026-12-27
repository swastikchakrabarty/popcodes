import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from backend.database.models import Agent, Bid, Task
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.services.revocation import revoke
from backend.services.tasks import TRANSITIONS, transition
from scripts.market_client import SCOUT, reference


async def test_task_spec_and_history(lab, client, engine, auction):
    spec = auction
    assert spec["status"] == "OPEN" and spec["created_at"] == lab.now
    assert (await client.get("tasks/audit")).json() == spec
    assert (
        await client.get("tasks?task_type=EXTRACT_CLAIMS&status=OPEN&capability=emit:claims")
    ).json()["items"] == [spec]
    await lab.send("tasks", "creator", "create_task", "audit", lab.terms(), 409)
    await lab.send("tasks/audit/publish", "creator", "publish_task", "audit", reference(spec), 409)
    await lab.send("tasks/audit/publish", "creator", "cancel_task", "audit", reference(spec), 403)
    await lab.send(
        "tasks/audit/cancel", "creator", "cancel_task", "different", reference(spec), 403
    )
    await lab.send(
        "tasks/audit/cancel",
        "creator",
        "cancel_task",
        "audit",
        {"specification_hash": "0" * 64},
        409,
    )
    await lab.register("impostor", ["manage:task"])
    await lab.send("tasks/audit/cancel", "impostor", "cancel_task", "audit", reference(spec), 403)
    for stmt in [
        "UPDATE tasks SET specification_hash='x'",
        "UPDATE task_requirements SET terms_json='{}'",
    ]:
        with pytest.raises(IntegrityError), transaction(engine, write=True) as db:
            db.execute(text(stmt))
    await lab.send("tasks/audit/cancel", "creator", "cancel_task", "audit", reference(spec))
    changes = (await client.get("tasks/audit/history")).json()["items"]
    assert [x["status"] for x in changes] == ["DRAFT", "OPEN", "CANCELLED"]
    await lab.bid("scout", spec, 409)
    assert (await client.get("tasks/audit")).json()["specification_hash"] == spec[
        "specification_hash"
    ]


async def test_strict_terms(lab):
    for changes in [
        {"required_capabilities": []},
        {"required_scopes": ["admin:register"]},
        {"required_scopes": ["emit:claims"] * 2},
        {"task_type": "EXECUTE"},
        {"task_deadline": 1},
        {"status": "OPEN"},
        {"creator_agent_id": "scout"},
        {"priority": 101},
        {"maximum_execution_time": 0},
        {"minimum_reputation": 10001},
        {"maximum_candidates": 0},
        {"input_schema_hash": "bad"},
    ]:
        await lab.send("tasks", "creator", "create_task", "bad", lab.terms(**changes), 422)
    for changes in [{"bid_deadline": lab.now}, {"maximum_execution_time": 600}]:
        await lab.send("tasks", "creator", "create_task", "bad", lab.terms(**changes), 400)
    await lab.send("tasks", "scout", "create_task", "bad", lab.terms(), 403)


async def test_bid_lifecycle(lab, client, auction):
    bid = await lab.bid("scout", auction)
    assert bid["status"] == "ELIGIBLE" and bid["submitted_at"] == lab.now
    assert (await lab.bid("scout", auction, 409))["error"]["code"] == "duplicate_bid"
    url = "bids/" + bid["bid_id"]
    assert (await client.get(url)).json() == bid
    assert (await client.get("tasks/audit/bids")).json()["items"] == [bid]
    await lab.register("other", SCOUT, 0.9, 500)
    payload = {"bid_id": bid["bid_id"]}
    await lab.send(url + "/withdraw", "other", "withdraw_bid", "audit", payload, 403)
    await lab.send(
        url + "/withdraw", "scout", "withdraw_bid", "audit", {"bid_id": "substitute"}, 403
    )
    result = await lab.send(url + "/withdraw", "scout", "withdraw_bid", "audit", payload)
    assert result["status"] == "WITHDRAWN"
    await lab.send(url + "/withdraw", "scout", "withdraw_bid", "audit", payload, 409)
    assert (await lab.discover(auction))["selected_agent"] is None
    second = await lab.bid("scout", auction, expires_at=lab.now + 100)
    lab.now += 100
    assert (await client.get("bids/" + second["bid_id"])).json()["status"] == "EXPIRED"
    assert "BID_EXPIRED" in (await lab.discover(auction))["rejection_reasons"]["scout"]
    lab.now = auction["bid_deadline"]
    assert (await lab.bid("scout", auction, 409))["error"]["code"] == "bidding_closed"


async def test_bid_authentication_terms_and_deadlines(lab, auction, engine, client):
    for changes, status, code in [
        ({"stake_offered": 301}, 403, "INSUFFICIENT_STAKE"),
        ({"stake_offered": 99}, 403, "INSUFFICIENT_STAKE"),
        ({"task_specification_hash": "0" * 64}, 409, "INVALID_BID"),
        ({"capability_schema_hash": "0" * 64}, 403, "SCHEMA_MISMATCH"),
        ({"expires_at": lab.now}, 403, "BID_EXPIRED"),
        ({"expires_at": auction["task_deadline"] + 1}, 409, "INVALID_BID"),
        ({"proposed_execution_time": 61}, 409, "INVALID_BID"),
    ]:
        assert (await lab.bid("scout", auction, status, **changes))["error"]["code"] == code
    await lab.bid("creator", auction, 403)
    with transaction(engine, write=True) as db:
        revoke(db, "scout")
    assert (await lab.bid("scout", auction, 403))["error"]["code"] == "inactive_agent"
    rejected = (await client.get("tasks/audit/bids")).json()["items"]
    assert len(rejected) == 7 and all(bid["status"] == "REJECTED" for bid in rejected)
    events = (await client.get("trace/audit?limit=100")).json()["items"]
    assert sum(e["event_type"] == "BID_REJECTED" for e in events) == 8


async def test_no_match_multiple_failures(lab, client):
    spec = await lab.publish(
        minimum_reputation=8000, minimum_effective_trust=8000, minimum_stake=400
    )
    await lab.register("verifier", ["agent:heartbeat", "emit:verdicts"])
    result = await lab.discover(spec)
    assert result["eligible_candidate_count"] == 0 and result["evaluated_candidate_count"] == 2
    assert result["selected_agent"] is result["contract_terms"] is result["selected_score"] is None
    reasons = set(result["rejection_reasons"]["verifier"])
    assert reasons == {
        "MISSING_CAPABILITY",
        "MISSING_SCOPE",
        "AGENT_OFFLINE",
        "INVALID_BID",
        "INSUFFICIENT_STAKE",
        "BELOW_REPUTATION_FLOOR",
        "BELOW_TRUST_FLOOR",
    }
    assert (await client.get("tasks/audit/assignment")).status_code == 404


async def test_unknown_resources(lab, client):
    for path in [
        "tasks/missing",
        "bids/unknown",
        "discovery/missing",
        "tasks/none/ranking",
        "tasks/none/assignment",
        "agents/nobody/availability",
        "agents/unknown/assignments",
    ]:
        response = await client.get(path)
        assert response.status_code == 404
        assert response.headers["x-request-id"] == response.json()["request_id"]


async def test_swagger_signed_examples(client):
    docs = (await client.get("http://offline/openapi.json")).json()
    posts = [
        op["post"]
        for path, op in docs["paths"].items()
        if "post" in op
        and any(tag in {"tasks", "auctions", "availability"} for tag in op["post"]["tags"])
    ]
    assert len(posts) == 8
    for route in posts:
        example = route["requestBody"]["content"]["application/json"]["examples"]["signed"]["value"]
        assert example["body"]["protocol"] == "aegismesh.action.v1"


async def test_no_cross_route_replay_or_duplicate_decline(lab, client, auction):
    payload = {
        "task_specification_hash": auction["specification_hash"],
        "proposed_execution_time": 10,
        "stake_offered": 301,
        "expires_at": auction["task_deadline"],
        "capability_schema_hash": auction["capability_schema_hash"],
    }
    req = lab.envelope("scout", "submit_bid", "audit", payload)
    assert (await client.post("actions", json=req)).status_code == 403
    assert (await client.post("tasks/audit/bids", json=req)).status_code == 403
    assert (await client.post("tasks/audit/bids", json=req)).status_code == 409
    assert len((await client.get("tasks/audit/bids")).json()["items"]) == 1
    assert (await client.get("agents/scout")).json()["last_accepted_nonce"] == 1
    valid = lab.envelope("scout", "submit_bid", "audit", {**payload, "stake_offered": 150}, nonce=2)
    assert (await client.post("tasks/audit/bids", json=valid)).status_code == 201


async def test_task_lifecycle_transitions_priority_and_empty_scopes(lab, client, engine):
    await lab.register("other_creator", ["manage:task"])
    draft = await lab.send(
        "tasks",
        "creator",
        "create_task",
        "low_pri",
        lab.terms(priority=1, required_scopes=[]),
        201,
    )
    high = await lab.send(
        "tasks", "creator", "create_task", "high_pri", lab.terms(priority=50), 201
    )
    await lab.send(
        "tasks/low_pri/discover", "creator", "discover", "low_pri", reference(draft), 409
    )
    await lab.bid("scout", draft, 409)
    await lab.send(
        "tasks/low_pri/publish", "other_creator", "publish_task", "low_pri", reference(draft), 403
    )
    await lab.send(
        "tasks/low_pri/publish",
        "creator",
        "publish_task",
        "low_pri",
        {"specification_hash": "0" * 64},
        409,
    )
    await lab.send("tasks/high_pri/publish", "creator", "publish_task", "high_pri", reference(high))
    await lab.send("tasks/low_pri/publish", "creator", "publish_task", "low_pri", reference(draft))
    page1 = (await client.get("tasks?limit=1&offset=0")).json()
    page2 = (await client.get("tasks?limit=1&offset=1")).json()
    assert page1["has_more"] and page1["items"][0]["task_id"] == "high_pri"
    assert not page2["has_more"] and page2["items"][0]["task_id"] == "low_pri"

    lab.now = high["bid_deadline"]
    await lab.send(
        "tasks/high_pri/publish", "creator", "publish_task", "high_pri", reference(high), 409
    )
    late_draft = await lab.send(
        "tasks",
        "creator",
        "create_task",
        "late",
        lab.terms(bid_deadline=lab.now + 1000, task_deadline=lab.now + 100000),
        201,
    )
    lab.now += 1000
    await lab.send(
        "tasks/late/publish", "creator", "publish_task", "late", reference(late_draft), 400
    )
    lab.now = late_draft["task_deadline"]
    assert (await client.get("tasks/late")).json()["status"] == "EXPIRED"
    await lab.send(
        "tasks/late/cancel", "creator", "cancel_task", "late", reference(late_draft), 409
    )

    with transaction(engine, write=True) as db:
        t = db.get_one(Task, "low_pri")
        for invalid in ("DRAFT", "COMPLETED", "FAILED"):
            with pytest.raises(Problem):
                transition(db, t, invalid, "creator", lab.now, "BAD")
        transition(db, t, "BIDDING", "creator", lab.now, "BIDDING_STARTED")
        transition(db, t, "ASSIGNED", "creator", lab.now, "TASK_ASSIGNED")
        transition(db, t, "IN_PROGRESS", "scout", lab.now, "TASK_STARTED")
        transition(db, t, "COMPLETED", "scout", lab.now, "TASK_COMPLETED")
        for terminal_target in TRANSITIONS:
            with pytest.raises(Problem):
                transition(db, t, terminal_target, "creator", lab.now, "BAD")


async def test_rebid_after_withdraw_and_isolated_discovery_rejections(lab, engine, auction):
    first = await lab.bid("scout", auction)
    await lab.send(
        f"bids/{first['bid_id']}/withdraw",
        "scout",
        "withdraw_bid",
        "audit",
        {"bid_id": first["bid_id"]},
    )
    second = await lab.bid("scout", auction)
    assert second["bid_id"] != first["bid_id"] and second["status"] == "ELIGIBLE"

    # Same-owner sibling agent triggers OWNER_CONFLICT on both bid and discovery.
    from scripts.demo_phase1 import intent, proof, provision
    from scripts.market_client import Client

    sibling = Client("sibling")
    lab.clients["sibling"] = sibling
    data = {**intent("sibling", sibling.key, SCOUT), "owner_id": "owner_creator"}
    provision(engine, data, SCOUT)
    signed = await proof(lab.http, data, sibling.key)
    assert (await lab.http.post("agents/register", json=signed)).status_code == 201
    await lab.pulse("sibling")
    assert (await lab.bid("sibling", auction, 403))["error"]["code"] == "OWNER_CONFLICT"

    # Separate discovery exclusions for reputation, trust, and epoch mismatch.
    await lab.register("rep_low", SCOUT, 0.4, 500)
    await lab.pulse("rep_low")
    await lab.register("epoch_bad", SCOUT, 0.9, 500)
    await lab.pulse("epoch_bad")
    rep_task = await lab.publish("rep_task", minimum_reputation=5000, minimum_effective_trust=6000)
    await lab.bid("epoch_bad", rep_task)
    with transaction(engine, write=True) as db:
        db.get_one(Agent, "epoch_bad").key_epoch += 1
    result = await lab.discover(rep_task)
    assert set(result["rejection_reasons"]["rep_low"]) >= {
        "BELOW_REPUTATION_FLOOR",
        "BELOW_TRUST_FLOOR",
    }
    assert "EPOCH_MISMATCH" in result["rejection_reasons"]["epoch_bad"]
    assert "OWNER_CONFLICT" in result["rejection_reasons"]["sibling"]

    # Quarantined and offline agents cannot submit bids.
    await lab.register("q_agent", SCOUT, 0.9, 500)
    await lab.pulse("q_agent")
    with transaction(engine, write=True) as db:
        db.get_one(Agent, "q_agent").status = "QUARANTINED"
    assert (await lab.bid("q_agent", auction, 403))["error"]["code"] == "inactive_agent"
    await lab.register("off_agent", SCOUT, 0.9, 500)
    assert (await lab.bid("off_agent", auction, 403))["error"]["code"] == "AGENT_OFFLINE"
    # Verify rejected bid rows exist in DB.
    with transaction(engine) as db:
        assert db.scalar(select(Bid).filter_by(agent_id="sibling").limit(1)) is not None
