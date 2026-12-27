"""Synthetic clients only. Each run starts with new in-memory keys and a temporary database."""

import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import httpx
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from sqlalchemy import Engine

from backend.app import create_app
from backend.config import Settings, now_ms
from backend.core.canonical import digest
from backend.core.crypto import generate_key, public_key, sign
from backend.database.session import migrate, transaction
from backend.schemas.agents import Identity
from backend.services.registration import enroll
from backend.services.revocation import revoke
from scripts.offline import offline_client

SCOPES = {
    "scout_01": ["read:contract", "emit:claims"],
    "verifier_01": ["read:contract", "emit:verdicts"],
    "synthesizer_01": ["read:brief", "emit:memo"],
}


def intent(agent: str, key: Ed25519PrivateKey, scopes: list[str]) -> dict[str, Any]:
    return {
        "agent_id": agent,
        "owner_id": "owner_" + agent,
        "display_name": agent.replace("_", " ").title(),
        "public_key_ed25519": public_key(key),
        "capabilities": [
            {
                "capability_name": scope,
                "input_schema_hash": digest({"type": "object", "title": scope + " input"}),
                "output_schema_hash": digest({"type": "object", "title": scope + " output"}),
            }
            for scope in scopes
        ],
    }


def provision(engine: Engine, data: dict[str, Any], scopes: list[str]) -> None:
    with transaction(engine, write=True) as session:
        identity = Identity.model_validate({field: data[field] for field in Identity.model_fields})
        enroll(session, identity, set(scopes))


async def proof(
    client: httpx.AsyncClient, data: dict[str, Any], key: Ed25519PrivateKey
) -> dict[str, Any]:
    challenge = await client.post("agents/challenge", json=data)
    challenge.raise_for_status()
    statement = challenge.json()
    if (
        statement["purpose"] != "aegismesh.register.v1"
        or any(statement[k] != v for k, v in data.items())
        or statement["expires_at"] <= now_ms()
    ):
        raise RuntimeError("Unexpected challenge statement")
    return {"statement": statement, "signature": sign(key, statement)}


def action(key: Ed25519PrivateKey, nonce: int = 1, **changes: Any) -> dict[str, Any]:
    payload = {"fixture": "synthetic-001"}
    body = {
        "protocol": "aegismesh.action.v1",
        "agent_id": "scout_01",
        "key_epoch": 1,
        "scope": "emit:claims",
        "nonce": nonce,
        "timestamp_ms": now_ms(),
        "task_id": "task_001",
        "payload_hash": digest(payload),
        "action": "submit_claims",
        **changes,
    }
    return {"body": body, "payload": payload, "signature": sign(key, body)}


def expect(response: httpx.Response, status: int, reason: str | None = None) -> None:
    if response.status_code != status or (
        reason and response.json().get("error", {}).get("code") != reason
    ):
        raise RuntimeError(
            f"Unexpected result for {response.request.url.path}: {response.status_code}"
        )
    print(f"  {status}  {reason or 'accepted'}")


async def demo(directory: Path) -> None:
    settings = Settings.model_construct(db_path=directory / "demo.sqlite3")
    app = create_app(settings)
    engine = app.state.engine
    migrate(engine)
    keys = {name: generate_key() for name in SCOPES}
    async with offline_client(app) as client:
        for name, scopes in SCOPES.items():
            data = intent(name, keys[name], scopes)
            provision(engine, data, scopes)
            print(name, ", ".join(scopes))
            signed = await proof(client, data, keys[name])
            expect(await client.post("agents/register", json=signed), 201)

        print("Scout action and rejection checks")
        key = keys["scout_01"]
        valid = action(key)
        expect(await client.post("actions", json=valid), 200)
        expect(await client.post("actions", json=valid), 409, "replay")
        denied = action(key, 2, scope="emit:memo", action="submit_memo")
        expect(await client.post("actions", json=denied), 403, "missing_lease")
        stale = action(key, 2, timestamp_ms=now_ms() - 60000)
        expect(await client.post("actions", json=stale), 401, "stale_timestamp")
        changed = action(key, 2)
        changed["payload"]["fixture"] = "changed"
        expect(await client.post("actions", json=changed), 401, "payload_mismatch")
        with transaction(engine, write=True) as session:
            revoke(session, "scout_01")
        expect(await client.post("actions", json=action(key, 2)), 403, "inactive_agent")
        chain = (await client.get("ledger/verify")).raise_for_status().json()
        head = (await client.get("ledger/head")).raise_for_status().json()
        if not chain["valid"] or chain["verified_count"] != head["sequence_number"]:
            raise RuntimeError("Ledger verification failed")
        print(f"Verified {chain['verified_count']} events from genesis.")


def main() -> None:
    with TemporaryDirectory(prefix="aegismesh-") as folder:
        asyncio.run(demo(Path(folder)))


if __name__ == "__main__":
    main()
