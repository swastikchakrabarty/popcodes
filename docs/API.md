# AegisMesh v1 HTTP contract

Local base URL `http://127.0.0.1:8000`. Swagger UI is at `/docs` and JSON OpenAPI
at `/openapi.json`. Use UTF-8 and `Content-Type: application/json` for POST.
Every HTTP response has a server-generated `X-Request-ID`.

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| GET | `/health` | 200 | Process and migrated agent table reachable |
| GET | `/api/v1/health` | 200 | Same database check |
| POST | `/api/v1/agents/challenge` | 201 | Return complete statement to sign |
| POST | `/api/v1/agents/register` | 201 | Consume proof and return public identity |
| GET | `/api/v1/agents` | 200 | Page by agent ID |
| GET | `/api/v1/agents/{agent_id}` | 200 | Public identity, lifecycle, epoch and nonce |
| GET | `/api/v1/agents/{agent_id}/capabilities` | 200 | Page of declarations by scope |
| GET | `/api/v1/agents/{agent_id}/leases` | 200 | Page by scope and epoch including revocations |
| POST | `/api/v1/actions` | 200 | Admit the signed action and commit its event |
| GET | `/api/v1/ledger/events` | 200 | Events in increasing sequence order |
| GET | `/api/v1/ledger/verify` | 200 | Inspect `valid`, `verified_count` and `first_invalid` |
| GET | `/api/v1/ledger/head` | 200 | Last sequence and hash, or zero and genesis |
| GET | `/api/v1/trace/{task_id}` | 200 | Filtered event page, possibly empty |

Reads are open to local callers. A challenge is public. Only a key with matching
local operator approval can complete registration. Actions always require a signature.
There is no administrative HTTP endpoint.

Collection queries accept `?limit=25&offset=0`. Limits are 1–100. Offsets are
nonnegative. Pages contain `items`, `limit`, `offset`, `has_more`. Read the next page by
advancing offset by limit. Agent IDs, task IDs and owner IDs use 1–64 ASCII letters,
digits, hyphens or underscores. Use opaque IDs without personal or contract data.

## Registration

1. The operator follows [the enrollment instructions](SECURITY.md) using the agent's
   authenticated public key and allowed scopes.
2. The caller sends an intent with `agent_id`, `owner_id`, `display_name`,
   `public_key_ed25519` and a list of 1–16 unique `capabilities`. Each declaration
   contains `capability_name`, `input_schema_hash` and `output_schema_hash`. Use the
   scope itself as the capability name and SHA-256 of each canonical schema as its hash.
3. Check that all returned intent fields match. Check the additional
   `purpose = aegismesh.register.v1`, random 64-hex `challenge` and unexpired
   `expires_at` in UTC milliseconds. Sign the entire returned statement.
4. Send `{"statement": ..., "signature": ...}` to the register route. The response
   includes the public key, owner, status, key epoch and last accepted nonce.
   Read the leases endpoint to inspect the exact grants.

## Actions

The following Python function builds a complete envelope from a registered key. Pass
a fresh increasing nonce and submit the result as JSON. See
[`scripts/demo_phase1.py`](../scripts/demo_phase1.py) for executable clients.

```python
from backend.config import now_ms
from backend.core.canonical import digest
from backend.core.crypto import sign


def scout_submission(private_key, nonce):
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
    }
    return {"body": body, "payload": payload, "signature": sign(private_key, body)}
```

The response contains `accepted`, `nonce`, `ledger_sequence` and `event_hash`.
Acceptance records an authenticated intent. It does not read a contract, validate
a claim, mint a receipt or execute a bid.

| Action | Required scope |
| --- | --- |
| `read_contract` | `read:contract` |
| `read_brief` | `read:brief` |
| `submit_claims` | `emit:claims` |
| `submit_verdicts` | `emit:verdicts` |
| `submit_memo` | `emit:memo` |
| `submit_bid` | `submit:bid` |
| `read_task` | `read:task` |

## Errors

```json
{
  "error": {"code": "replay", "message": "Nonce must strictly increase"},
  "request_id": "b052fc831c40479ab9c8f2de70b983ff"
}
```

| HTTP | Interpretation |
| --- | --- |
| 400 | Invalid JSON, duplicate member, unsupported JSON value or wrong content type |
| 401 | Unknown identity, invalid proof, stale epoch or time, wrong signature or digest |
| 403 | Inactive agent, missing owner approval, prohibited scope or inactive lease |
| 404 | Unknown agent or route |
| 409 | Used challenge, duplicate registration or nonce replay |
| 413 | Incoming POST body exceeds 128 KiB |
| 422 | Invalid schema, field, protocol literal or pagination |
| 500 | Unexpected failure, including storage failures. Use the request ID to investigate. |

Errors do not echo submitted data. Invalid wire or schema requests are rejected before
authentication. A well-formed envelope with a bad signature produces a ledger rejection.
