import asyncio
from contextlib import AsyncExitStack

import pytest
from sqlalchemy import select

from backend.app import create_app
from backend.config import now_ms
from backend.core.crypto import generate_key, sign
from backend.database.models import Agent, Lease
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.services.revocation import revoke
from scripts.demo_phase1 import action
from scripts.offline import offline_client


@pytest.mark.parametrize(
    ("changes", "status", "reason"),
    [
        ({"agent_id": "missing"}, 401, "unknown_agent"),
        ({"key_epoch": 2}, 401, "stale_epoch"),
        ({"timestamp_ms": 1}, 401, "stale_timestamp"),
        ({"timestamp_ms": 2**53 - 1}, 401, "stale_timestamp"),
        ({"payload_hash": "0" * 64}, 401, "payload_mismatch"),
        ({"scope": "emit:memo"}, 403, "scope_mismatch"),
        ({"scope": "foo:bar"}, 403, "scope_mismatch"),
        ({"action": "unknown"}, 403, "scope_mismatch"),
        ({"action": "read_contract"}, 403, "scope_mismatch"),
        ({"action": "submit_memo", "scope": "emit:memo"}, 403, "missing_lease"),
        ({"action": "freeze", "scope": "admin:freeze"}, 403, "scope_mismatch"),
        ({"action": "revoke", "scope": "admin:revoke"}, 403, "scope_mismatch"),
        ({"action": "mint", "scope": "mint:receipt"}, 403, "scope_mismatch"),
    ],
)
async def test_rejections_do_not_consume_nonce(client, registered, changes, status, reason):
    bad = action(registered, 99, **changes)
    response = await client.post("actions", json=bad)
    assert response.status_code == status
    assert response.json()["error"]["code"] == reason
    result = (await client.get("agents/scout_01")).json()
    assert result["last_accepted_nonce"] == result["stake_total"] == result["reputation"] == 0
    assert result["status"] == "ACTIVE"
    assert (await client.post("actions", json=action(registered))).status_code == 200


@pytest.mark.parametrize("tamper", ["signature", "payload", "task_id", "action", "nonce"])
async def test_unauthenticated_event_has_no_actor(client, registered, tamper):
    data = action(registered)
    if tamper == "signature":
        data["signature"] = sign(generate_key(), data["body"])
    elif tamper == "payload":
        data["payload"]["fixture"] = "sensitive"
    else:
        data["body"][tamper] = 12 if tamper == "nonce" else "sensitive"
    assert (await client.post("actions", json=data)).status_code == 401
    history = await client.get("ledger/events")
    event = history.json()["items"][-1]
    assert event["event_type"] == "AUTH_REJECTED"
    assert event["actor_id"] is None and event["task_id"] is None
    assert "sensitive" not in history.text and data["signature"] not in history.text
    assert (await client.post("actions", json=action(registered))).status_code == 200


async def test_skew_boundary(client, registered, app, monkeypatch):
    fixed = now_ms()
    app.state.settings.max_skew_seconds = 2
    monkeypatch.setattr("backend.services.authentication.now_ms", lambda: fixed)
    for delta, status in [(-2001, 401), (2001, 401), (-2000, 200)]:
        data = action(registered, timestamp_ms=fixed + delta)
        assert (await client.post("actions", json=data)).status_code == status
    assert (
        await client.post("actions", json=action(registered, nonce=2, timestamp_ms=fixed + 2000))
    ).status_code == 200
    assert (await client.get("agents/scout_01")).json()["last_accepted_nonce"] == 2


@pytest.mark.parametrize("state", ["QUARANTINED", "PROBATION", "REVOKED"])
async def test_inactive(client, registered, engine, state):
    with transaction(engine, write=True) as session:
        if state == "REVOKED":
            revoke(session, "scout_01")
        else:
            session.get(Agent, "scout_01").status = state
    response = await client.post("actions", json=action(registered))
    assert response.status_code == 403 and response.json()["error"]["code"] == "inactive_agent"
    if state == "REVOKED":
        events = (await client.get("ledger/events")).json()["items"]
        assert [e["event_type"] for e in events[-4:-1]] == ["LEASE_REVOKED"] * 2 + ["KEY_REVOKED"]
        with pytest.raises(Problem), transaction(engine, write=True) as session:
            revoke(session, "scout_01")


@pytest.mark.parametrize("reason", ["expired_lease", "revoked_lease", "missing_lease"])
async def test_lease_enforcement(client, registered, engine, reason):
    with transaction(engine, write=True) as session:
        lease = session.scalar(select(Lease).filter_by(allowed_scope="emit:claims"))
        if reason == "revoked_lease":
            revoke(session, "scout_01", "emit:claims")
        elif reason == "missing_lease":
            lease.key_epoch += 1
        else:
            lease.issued_at = 1
            lease.expires_at = 2
    response = await client.post("actions", json=action(registered))
    assert response.status_code == 403 and response.json()["error"]["code"] == reason
    trace = (await client.get("trace/task_001")).json()["items"]
    assert [e["event_type"] for e in trace] == ["AUTH_ACCEPTED", "ACTION_REJECTED"]
    other = action(registered, scope="read:contract", action="read_contract")
    assert (await client.post("actions", json=other)).status_code == 200


async def test_lease_boundaries_and_revoked_precedence(client, registered, engine, monkeypatch):
    fixed = now_ms()
    monkeypatch.setattr("backend.services.authentication.now_ms", lambda: fixed)
    with transaction(engine, write=True) as session:
        lease = session.scalar(select(Lease).filter_by(allowed_scope="emit:claims"))
        lease.issued_at = fixed
        lease.expires_at = fixed + 100
    assert (
        await client.post("actions", json=action(registered, 1, timestamp_ms=fixed))
    ).status_code == 200
    monkeypatch.setattr("backend.services.authentication.now_ms", lambda: fixed - 1)
    before = await client.post("actions", json=action(registered, 2, timestamp_ms=fixed - 1))
    assert before.status_code == 403 and before.json()["error"]["code"] == "expired_lease"
    monkeypatch.setattr("backend.services.authentication.now_ms", lambda: fixed + 100)
    at_exp = await client.post("actions", json=action(registered, 2, timestamp_ms=fixed + 100))
    assert at_exp.status_code == 403 and at_exp.json()["error"]["code"] == "expired_lease"
    with transaction(engine, write=True) as session:
        revoke(session, "scout_01", "emit:claims")
    revoked_and_expired = await client.post(
        "actions", json=action(registered, 2, timestamp_ms=fixed + 100)
    )
    assert (
        revoked_and_expired.status_code == 403
        and revoked_and_expired.json()["error"]["code"] == "revoked_lease"
    )


async def test_restart_and_lower_nonce(client, registered, app):
    signed = action(registered, 5)
    receipt = await client.post("actions", json=signed)
    assert receipt.status_code == 200
    app.state.engine.dispose()
    async with offline_client(create_app(app.state.settings)) as fresh:
        assert (await fresh.post("actions", json=signed)).status_code == 409
        assert (await fresh.post("actions", json=action(registered, 4))).status_code == 409
        assert (await fresh.get("agents/scout_01")).json()["last_accepted_nonce"] == 5
        assert (await fresh.post("actions", json=action(registered, 6))).status_code == 200
        assert (await fresh.get("ledger/verify")).json()["valid"]


async def test_concurrent_independent_engines(app, registered, client, monkeypatch):
    async with AsyncExitStack() as stack:
        clients = [
            await stack.enter_async_context(offline_client(create_app(app.state.settings)))
            for _ in range(10)
        ]
        # Isolate nonce contention from clock skew, which has separate boundary tests.
        instant = now_ms()
        monkeypatch.setattr("backend.services.authentication.now_ms", lambda: instant)
        signed = action(registered, timestamp_ms=instant)
        results = await asyncio.gather(*(c.post("actions", json=signed) for c in clients))
    assert sorted(r.status_code for r in results) == [200] + [409] * 9
    assert all(r.json()["error"]["code"] == "replay" for r in results if r.status_code != 200)
    events = (await client.get("ledger/events")).json()["items"]
    assert sum(row["event_type"] == "ACTION_ACCEPTED" for row in events) == 1
    assert (await client.get("ledger/verify")).json()["valid"]


async def test_distinct_keys_have_independent_nonces_and_scopes(client, engine, registered):
    from scripts.demo_phase1 import SCOPES, intent, proof, provision

    key = generate_key()
    data = intent("verifier_01", key, SCOPES["verifier_01"])
    provision(engine, data, SCOPES["verifier_01"])
    signed = await proof(client, data, key)
    assert (await client.post("agents/register", json=signed)).status_code == 201
    assert (await client.post("actions", json=action(registered, 7))).status_code == 200
    assert (await client.post("actions", json=action(key, 8))).status_code == 401
    claims = action(key, agent_id="verifier_01")
    assert (await client.post("actions", json=claims)).status_code == 403
    verdict = action(key, agent_id="verifier_01", scope="emit:verdicts", action="submit_verdicts")
    assert (await client.post("actions", json=verdict)).status_code == 200
    assert (await client.get("agents/scout_01")).json()["last_accepted_nonce"] == 7
    assert (await client.get("agents/verifier_01")).json()["last_accepted_nonce"] == 1
