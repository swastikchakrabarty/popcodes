import asyncio

import pytest

from backend.core.crypto import generate_key, public_key, sign
from backend.database.session import transaction
from backend.exceptions import Problem
from backend.schemas.agents import Identity
from backend.services.registration import enroll
from scripts.demo_phase1 import intent, proof


async def test_registration_and_single_use(client, approved, key):
    signed = await proof(client, approved, key)
    response = await client.post("agents/register", json=signed)
    assert response.status_code == 201
    result = response.json()
    assert result["public_key_ed25519"] == public_key(key)
    assert result["status"] == "ACTIVE" and result["key_epoch"] == 1
    assert "private" not in response.text
    again = await client.post("agents/register", json=signed)
    assert again.status_code == 409 and again.json()["error"]["code"] == "challenge_used"
    assert (await client.get("agents/scout_01")).json() == result
    caps = (await client.get("agents/scout_01/capabilities")).json()["items"]
    assert {c["capability_name"] for c in caps} == {"emit:claims", "read:contract"}
    leases = (await client.get("agents/scout_01/leases?limit=1")).json()
    assert leases["has_more"] and leases["items"][0]["allowed_scope"] == "emit:claims"
    assert leases["items"][0]["key_epoch"] == 1
    events = (await client.get("ledger/events")).json()["items"]
    assert [e["event_type"] for e in events] == [
        "OWNER_ENROLLED",
        "AGENT_REGISTERED",
        "LEASE_GRANTED",
        "LEASE_GRANTED",
    ]


@pytest.mark.parametrize("repeat", ["agent", "key"])
async def test_duplicate_registration(client, registered, repeat):
    key = generate_key() if repeat == "agent" else registered
    name = "scout_01" if repeat == "agent" else "other"
    signed = await proof(client, intent(name, key, ["emit:claims"]), key)
    response = await client.post("agents/register", json=signed)
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "duplicate_" + repeat


async def test_invalid_proof_then_retry(client, approved, key):
    signed = await proof(client, approved, key)
    wrong = sign(generate_key(), signed["statement"])
    failed = await client.post("agents/register", json={**signed, "signature": wrong})
    assert failed.status_code == 401
    assert (await client.post("agents/register", json=signed)).status_code == 201


@pytest.mark.parametrize("field", ["display_name", "owner_id", "expires_at", "challenge"])
async def test_statement_binding(client, approved, key, field):
    signed = await proof(client, approved, key)
    statement = signed["statement"]
    if field == "challenge":
        statement[field] = "0" * 64
    elif field == "expires_at":
        statement[field] += 1
    else:
        statement[field] += "x"
    signed["signature"] = sign(key, statement)
    response = await client.post("agents/register", json=signed)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_challenge"


async def test_expired_challenge(client, approved, key, monkeypatch):
    signed = await proof(client, approved, key)
    monkeypatch.setattr(
        "backend.services.registration.now_ms", lambda: signed["statement"]["expires_at"]
    )
    response = await client.post("agents/register", json=signed)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "challenge_expired"


@pytest.mark.parametrize("change", ["wrong_owner", "wrong_key", "no_approval"])
async def test_ownership_required(client, approved, key, change):
    if change == "wrong_owner":
        approved["owner_id"] = "different"
    elif change == "wrong_key":
        key = generate_key()
        approved["public_key_ed25519"] = public_key(key)
    else:
        approved["agent_id"] = "unapproved"
    signed = await proof(client, approved, key)
    response = await client.post("agents/register", json=signed)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "owner_not_approved"


@pytest.mark.parametrize(
    "scope", ["admin:register", "mint:receipt", "net:egress", "emit:memo", "foo:bar"]
)
async def test_no_self_grant(client, approved, key, scope):
    approved["capabilities"][0]["capability_name"] = scope
    signed = await proof(client, approved, key)
    response = await client.post("agents/register", json=signed)
    assert response.status_code == 403
    assert (await client.get("agents")).json()["items"] == []


def test_operator_scopes_and_duplicate_approval(engine, approved):
    identity = Identity.model_validate({name: approved[name] for name in Identity.model_fields})
    for scope, code in [("admin:freeze", 403), ("read:brief", 409)]:
        with pytest.raises(Problem) as exc, transaction(engine, write=True) as session:
            enroll(session, identity, {scope})
        assert exc.value.status == code


async def test_duplicate_declarations(client, approved):
    approved["capabilities"] *= 2
    assert (await client.post("agents/challenge", json=approved)).status_code == 422


async def test_challenge_race(client, approved, key):
    signed = await proof(client, approved, key)
    results = await asyncio.gather(*(client.post("agents/register", json=signed) for _ in range(6)))
    assert sorted(r.status_code for r in results) == [201] + [409] * 5
    assert (await client.get("ledger/verify")).json()["verified_count"] == 4


async def test_operator_cli_and_partial_grant(app, client, key, monkeypatch):
    import sys

    from scripts.bootstrap import main

    data = intent("scout_01", key, ["emit:claims"])
    monkeypatch.setenv("AEGIS_DB_PATH", str(app.state.settings.db_path))
    monkeypatch.setattr(
        sys,
        "argv",
        [
            "bootstrap",
            "enroll",
            "--agent",
            "scout_01",
            "--owner",
            data["owner_id"],
            "--public-key",
            public_key(key),
            "--scope",
            "emit:claims",
            "--scope",
            "read:contract",
        ],
    )
    main()
    signed = await proof(client, data, key)
    assert (await client.post("agents/register", json=signed)).status_code == 201
    leases = (await client.get("agents/scout_01/leases")).json()["items"]
    assert [lease["allowed_scope"] for lease in leases] == ["emit:claims"]
    args = ["bootstrap", "revoke", "--agent", "scout_01", "--scope", "emit:claims"]
    monkeypatch.setattr(sys, "argv", args)
    main()
    leases = (await client.get("agents/scout_01/leases")).json()["items"]
    assert leases[0]["revoked_at"] is not None
    with pytest.raises(SystemExit) as exc:
        main()
    assert exc.value.code == 2
