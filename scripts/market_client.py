"""Independent in-memory signing clients for local fixtures. No key leaves the client."""

from dataclasses import dataclass, field
from typing import Any

import httpx
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from sqlalchemy import Engine

from backend.core.canonical import digest
from backend.core.crypto import generate_key, sign
from backend.core.permissions import MARKET_ACTIONS
from backend.database.models import Agent
from backend.database.session import transaction
from scripts.demo_phase1 import intent, proof, provision

SCOUT = ["agent:heartbeat", "submit:bid", "read:contract", "emit:claims"]
INPUT = digest({"type": "object", "title": "emit:claims input"})
OUTPUT = digest({"type": "object", "title": "emit:claims output"})


@dataclass
class Client:
    name: str
    key: Ed25519PrivateKey = field(default_factory=generate_key, repr=False)
    nonce: int = 0

    def signed(
        self, action: str, task: str, payload: dict[str, Any], now: int, **overrides: Any
    ) -> dict[str, Any]:
        self.nonce += 1
        body = {
            "protocol": "aegismesh.action.v1",
            "agent_id": self.name,
            "key_epoch": 1,
            "scope": MARKET_ACTIONS[action],
            "nonce": self.nonce,
            "timestamp_ms": now,
            "task_id": task,
            "payload_hash": digest(payload),
            "action": action,
            **overrides,
        }
        return {"body": body, "payload": payload, "signature": sign(self.key, body)}


@dataclass
class MarketLab:
    http: httpx.AsyncClient
    engine: Engine
    now: int
    clients: dict[str, Client] = field(default_factory=dict)

    async def register(
        self, name: str, scopes: list[str], reputation: float = 0.0, stake: int = 0
    ) -> None:
        agent = Client(name)
        self.clients[name] = agent
        data = intent(name, agent.key, scopes)
        provision(self.engine, data, scopes)
        request = await proof(self.http, data, agent.key)
        (await self.http.post("agents/register", json=request)).raise_for_status()
        # Synthetic operator-owned statistics. No API accepts these fields.
        with transaction(self.engine, write=True) as db:
            row = db.get_one(Agent, name)
            row.reputation = reputation
            row.stake_total = stake

    def envelope(
        self, name: str, action: str, task: str, payload: dict[str, Any], **changes: Any
    ) -> dict[str, Any]:
        return self.clients[name].signed(action, task, payload, self.now, **changes)

    async def send(
        self,
        path: str,
        name: str,
        action: str,
        task: str,
        payload: dict[str, Any],
        expected: int = 200,
    ) -> dict[str, Any]:
        response = await self.http.post(path, json=self.envelope(name, action, task, payload))
        if response.status_code != expected:
            raise RuntimeError(
                f"{name} {path} expected {expected}, got {response.status_code}: {response.text[:200]}"
            )
        result: dict[str, Any] = response.json()
        return result

    async def pulse(self, name: str) -> dict[str, Any]:
        return await self.send("agents/heartbeat", name, "heartbeat", "presence", {})

    def terms(self, **changes: Any) -> dict[str, Any]:
        return {
            "task_type": "EXTRACT_CLAIMS",
            "title": "Extract clause evidence",
            "description": "Synthetic contract fixture",
            "required_capabilities": ["emit:claims"],
            "required_scopes": ["read:contract"],
            "input_schema_hash": INPUT,
            "expected_output_schema_hash": OUTPUT,
            "minimum_reputation": 0,
            "minimum_effective_trust": 0,
            "minimum_stake": 100,
            "maximum_execution_time": 60,
            "bid_deadline": self.now + 90000,
            "task_deadline": self.now + 300000,
            **changes,
        }

    async def publish(self, task: str = "audit", **changes: Any) -> dict[str, Any]:
        draft = await self.send("tasks", "creator", "create_task", task, self.terms(**changes), 201)
        return await self.send(
            f"tasks/{task}/publish", "creator", "publish_task", task, reference(draft)
        )

    async def bid(
        self, name: str, spec: dict[str, Any], expected: int = 201, **changes: Any
    ) -> dict[str, Any]:
        task = spec["task_id"]
        offer = {
            "task_specification_hash": spec["specification_hash"],
            "proposed_execution_time": 20,
            "stake_offered": 200,
            "capability_schema_hash": spec["capability_schema_hash"],
            "expires_at": spec["task_deadline"],
            **changes,
        }
        return await self.send(f"tasks/{task}/bids", name, "submit_bid", task, offer, expected)

    async def discover(self, spec: dict[str, Any]) -> dict[str, Any]:
        task = spec["task_id"]
        return await self.send(
            f"tasks/{task}/discover", "creator", "discover", task, reference(spec), 201
        )

    async def assign(self, result: dict[str, Any], expected: int = 201) -> dict[str, Any]:
        task = result["task_id"]
        return await self.send(
            f"tasks/{task}/assign",
            "creator",
            "assign_task",
            task,
            result["contract_terms"],
            expected,
        )


def reference(spec: dict[str, Any]) -> dict[str, Any]:
    return {"specification_hash": spec["specification_hash"]}
