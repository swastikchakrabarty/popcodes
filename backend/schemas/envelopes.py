from typing import Literal

from pydantic import JsonValue

from backend.schemas.agents import Hash, Identifier, Positive, Scope, Signature, Strict


class Body(Strict):
    protocol: Literal["aegismesh.action.v1"]
    agent_id: Identifier
    key_epoch: Positive
    scope: Scope
    nonce: Positive
    timestamp_ms: Positive
    task_id: Identifier
    payload_hash: Hash
    action: Identifier


class Envelope(Strict):
    body: Body
    payload: dict[str, JsonValue]
    signature: Signature


class Accepted(Strict):
    accepted: Literal[True] = True
    ledger_sequence: int
    event_hash: Hash
    nonce: int
