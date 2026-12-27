import pytest

from backend.app import create_app
from backend.config import Settings
from backend.core.liveness import presence
from backend.database.models import Agent, Heartbeat
from backend.database.session import transaction
from backend.services.registry import configure
from scripts.market_client import INPUT, OUTPUT
from scripts.offline import offline_client


@pytest.mark.parametrize(
    ("age", "status"),
    [(0, "ONLINE"), (44999, "ONLINE"), (45000, "OFFLINE"), (45001, "OFFLINE"), (-1, "OFFLINE")],
)
def test_exact_boundary(age, status):
    assert presence(100000, 100000 + age, 45, False, 0, 1) == status


def test_liveness_config():
    with pytest.raises(ValueError):
        Settings(_env_file=None, heartbeat_interval_seconds=45, offline_seconds=45)
    assert (
        Settings(_env_file=None, heartbeat_interval_seconds=1, offline_seconds=2).offline_seconds
        == 2
    )


async def test_presence_server_time_restart_replay(app, lab, client, engine):
    url = "agents/scout/availability"
    assert (await client.get(url)).json()["availability"] == "OFFLINE"
    request = lab.envelope("scout", "heartbeat", "presence", {}, timestamp_ms=lab.now - 3000)
    reply = await client.post("agents/heartbeat", json=request)
    assert reply.json()["last_heartbeat"] == lab.now
    with transaction(engine) as db:
        assert db.get_one(Heartbeat, ("scout", 1)).received_at == lab.now
    async with offline_client(create_app(app.state.settings, clock=lambda: lab.now)) as fresh:
        assert (await fresh.post("agents/heartbeat", json=request)).status_code == 409
        lab.now += 44999
        assert (await fresh.get(url)).json()["availability"] == "ONLINE"
        lab.now += 1
        for _ in range(2):
            assert (await fresh.get(url)).json()["availability"] == "OFFLINE"
        events = (await fresh.get("ledger/events?limit=100")).json()["items"]
        assert [e["actor_id"] for e in events if e["event_type"] == "AGENT_OFFLINE"] == ["scout"]


async def test_signed_presence_and_lease(lab, client):
    for change, expected in [
        ({"timestamp_ms": 1}, 401),
        ({"key_epoch": 2}, 401),
        ({"scope": "submit:bid"}, 403),
    ]:
        req = lab.envelope("scout", "heartbeat", "presence", {}, **change)
        assert (await client.post("agents/heartbeat", json=req)).status_code == expected
    for name, task, payload, expected in [
        ("creator", "presence", {}, 403),
        ("scout", "wrong", {}, 403),
        ("scout", "presence", {"maximum_concurrency": 5}, 422),
        ("scout", "presence", {"reputation": 8000}, 422),
    ]:
        await lab.send("agents/heartbeat", name, "heartbeat", task, payload, expected)
    assert (await client.get("agents/scout")).json()["last_accepted_nonce"] == 0
    await lab.pulse("scout")


async def test_search_filters_paging_and_admin(lab, client, engine):
    await lab.pulse("scout")
    match = {
        "capability": "emit:claims",
        "scope": "read:contract",
        "owner_id": "owner_scout",
        "input_schema_hash": INPUT,
        "output_schema_hash": OUTPUT,
        "minimum_reputation": 7500,
        "minimum_stake": 300,
        "availability": "ONLINE",
        "valid_lease": True,
        "status": "ACTIVE",
    }

    async def search(params):
        result = await client.get("agents/search", params=params)
        assert result.status_code == 200, result.text
        return result.json()

    assert [i["agent_id"] for i in (await search(match))["items"]] == ["scout"]
    for field, value in [
        ("scope", "read:task"),
        ("owner_id", "owner_creator"),
        ("valid_lease", False),
        ("minimum_stake", 301),
        ("minimum_reputation", 7501),
        ("input_schema_hash", "a" * 64),
        ("output_schema_hash", "b" * 64),
        ("status", "PROBATION"),
        ("availability", "BUSY"),
    ]:
        assert (await search({**match, field: value}))["items"] == []
    first = await search({"limit": 1, "sort": "reputation", "direction": "desc"})
    assert first["has_more"] and first["items"][0]["agent_id"] == "scout"
    assert (await search({"limit": 1, "offset": 1}))["items"][0]["agent_id"] == "scout"
    with transaction(engine, write=True) as db:
        configure(db, "scout", 4, True, 400)
        configure(db, "creator", 0, False)
        db.get_one(Agent, "scout").status = "PROBATION"
    result = (await search({"availability": "DRAINING"}))["items"][0]
    assert result["maximum_concurrency"] == 1 and result["available_stake"] == 400
    with transaction(engine, write=True) as db:
        configure(db, "scout", 0, False)
    assert (await lab.pulse("scout"))["availability"] == "BUSY"
    assert (await client.get("agents/search?sort=secret")).status_code == 422
