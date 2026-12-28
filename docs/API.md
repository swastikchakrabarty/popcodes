# AegisMesh v1 HTTP contract

Local base URL `http://127.0.0.1:8000`. Swagger UI is at `/docs` and OpenAPI JSON is at
`/openapi.json`. Use UTF-8 and `Content-Type: application/json` for POST requests.
Every response includes a server-generated `X-Request-ID` header.

## Routes

### Health and identity

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| GET | `/health` | 200 | Process and migrated `agents` table reachable |
| GET | `/api/v1/health` | 200 | Same database reachability check |
| POST | `/api/v1/agents/challenge` | 201 | Issue expiring single-use registration statement |
| POST | `/api/v1/agents/register` | 201 | Verify signed proof and enroll agent and leases |
| GET | `/api/v1/agents` | 200 | Paginated agents ordered by `agent_id` |
| GET | `/api/v1/agents/{agent_id}` | 200 | Public identity, lifecycle status, epoch, stake, reputation, nonce |
| GET | `/api/v1/agents/{agent_id}/capabilities` | 200 | Paginated capability schema declarations |
| GET | `/api/v1/agents/{agent_id}/leases` | 200 | Paginated scope leases including revocations |

### Availability and registry search (Phase 2)

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| POST | `/api/v1/agents/heartbeat` | 200 | Signed heartbeat (`action="heartbeat"`, `task_id="presence"`) |
| GET | `/api/v1/agents/search` | 200 | Filter by capability, scope, schemas, owner, lifecycle, presence, min reputation/stake, valid lease; sort & paginate |
| GET | `/api/v1/agents/{agent_id}/availability` | 200 | Server-derived presence, heartbeat age, concurrency, active tasks |
| GET | `/api/v1/agents/{agent_id}/workload` | 200 | Alias of availability/workload summary |
| GET | `/api/v1/agents/{agent_id}/assignments` | 200 | Paginated assignments awarded to agent |

`GET /api/v1/agents/search` supports `capability`, `scope`, `availability` (`ONLINE`,
`BUSY`, `OFFLINE`, `DRAINING`), `status` (`ACTIVE`, `PROBATION`, `QUARANTINED`,
`REVOKED`), `owner_id`, `input_schema_hash`, `output_schema_hash`,
`minimum_reputation` (`0..10000` bp), `minimum_stake`, `valid_lease` (`true`/`false`),
`sort` (`agent_id`, `reputation`, `available_stake`, `workload`, `available_capacity`),
`direction` (`asc`/`desc`), `limit`, and `offset`.

### Tasks, bidding, discovery, and assignment (Phase 2)

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| POST | `/api/v1/tasks` | 201 | Create immutable `DRAFT` task (`action="create_task"`) |
| GET | `/api/v1/tasks` | 200 | Filter by `status`, `task_type`, `capability`; ordered by priority, `bid_deadline`, `task_id` |
| GET | `/api/v1/tasks/{task_id}` | 200 | Read `TaskSpec` |
| POST | `/api/v1/tasks/{task_id}/publish` | 200 | Signed `DRAFT -> OPEN` transition (`action="publish_task"`) |
| POST | `/api/v1/tasks/{task_id}/cancel` | 200 | Signed transition to `CANCELLED` + reservation release (`action="cancel_task"`) |
| GET | `/api/v1/tasks/{task_id}/history` | 200 | Paginated task state transitions |
| POST | `/api/v1/tasks/{task_id}/bids` | 201 | Submit signed `Offer` (`action="submit_bid"`) |
| GET | `/api/v1/tasks/{task_id}/bids` | 200 | Paginated bids for task ordered by `auth_sequence` |
| GET | `/api/v1/bids/{bid_id}` | 200 | Inspect single bid |
| POST | `/api/v1/bids/{bid_id}/withdraw` | 200 | Signed bidder withdrawal (`action="withdraw_bid"`) |
| POST | `/api/v1/tasks/{task_id}/discover` | 201 | Run deterministic discovery & ranking (`action="discover"`) |
| GET | `/api/v1/discovery/{discovery_id}` | 200 | Replay-verified `Evidence` (`decision` + `snapshot`) |
| GET | `/api/v1/tasks/{task_id}/candidates` | 200 | Paginated `Evaluation` items from latest discovery run |
| GET | `/api/v1/tasks/{task_id}/ranking` | 200 | Replay-verified `Discovery` decision for latest run |
| POST | `/api/v1/tasks/{task_id}/assign` | 201 | Atomic assignment with signed `Acceptance` (`action="assign_task"`) |
| GET | `/api/v1/tasks/{task_id}/assignment` | 200 | Verify & return persisted assignment and signed `Contract` |

### Contract execution and co-task receipts (Phase 3)

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| POST | `/api/v1/tasks/{task_id}/execute` | 201 | Execute 3-agent contract audit DAG (`action="execute_task"`) |
| GET | `/api/v1/executions/{execution_id}` | 200 | Inspect persisted execution, steps, artifacts, memo, and verified receipts |
| GET | `/api/v1/executions/{execution_id}/artifacts` | 200 | Decode structured `ClaimSet`, `VerdictSet`, and `RiskMemo` payloads in step order |
| GET | `/api/v1/tasks/{task_id}/team` | 200 | Rank eligible independent `Verifier` and `Synthesizer` roles (`TeamPlan`) |
| GET | `/api/v1/tasks/{task_id}/executions` | 200 | Paginated audit executions for `task_id` |
| GET | `/api/v1/receipts/{receipt_id}` | 200 | Cryptographically verify & return signed co-task `TaskReceiptView` |

### Actions and audit ledger

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| POST | `/api/v1/actions` | 200 | Admit Phase 1 signed action envelope |
| GET | `/api/v1/ledger/events` | 200 | Paginated events in ascending `sequence_number` |
| GET | `/api/v1/ledger/verify` | 200 | Verify chain from genesis (`valid`, `verified_count`, `first_invalid`) |
| GET | `/api/v1/ledger/head` | 200 | Latest `sequence_number` and `event_hash` |
| GET | `/api/v1/ledger/stream` | 200 | SSE (`text/event-stream`) ledger feed (`after_sequence`, `Last-Event-ID`, `once`) |
| GET | `/api/v1/trace/{task_id}` | 200 | Paginated events correlated to `task_id` |
| GET | `/api/v1/trace/{task_id}/replay` | 200 | Deterministic historical state, discovery, receipt, and ledger replay |

### Trust, slashing, and operator governance (Phase 4)

| Method | Path | Success | Meaning |
| --- | --- | --- | --- |
| POST | `/api/v1/governance/reviews` | 201 | Signed peer review (`action="submit_review"`, requires verified co-task receipt for non-zero weight) |
| GET | `/api/v1/governance/reviews` | 200 | Paginated review edges (`task_id`, `agent_id` filters) |
| POST | `/api/v1/governance/recompute-trust` | 200 | Signed operator EigenTrust-lite recomputation (`action="recompute_trust"`) |
| POST | `/api/v1/governance/slash/{agent_id}` | 200 | Signed operator collateral slash & lifecycle transition (`action="slash_agent"`) |
| GET | `/api/v1/governance/slashes` | 200 | Paginated slash penalty events (`agent_id` filter) |
| POST | `/api/v1/governance/kill/{agent_id}` | 200 | Signed operator kill switch (`action="kill_agent"`) |
| POST | `/api/v1/governance/freeze-network` | 200 | Signed operator network freeze blocking non-governance mutations (`action="freeze_network"`) |
| POST | `/api/v1/governance/unfreeze-network` | 200 | Signed operator network unfreeze (`action="unfreeze_network"`) |
| GET | `/api/v1/governance/status` | 200 | Read network freeze status |
| GET | `/api/v1/governance/trust/{agent_id}` | 200 | Read agent trust, defect count, stake, and edge summary |
| GET | `/api/v1/governance/trust-history/{agent_id}` | 200 | Paginated historical `ReputationHistory` snapshots |

Static agent paths (`/agents/challenge`, `/agents/register`, `/agents/heartbeat`,
`/agents/search`) are mounted before `/agents/{agent_id}` in `backend/app.py` so they
never collide with dynamic `agent_id` routes.

Collection queries accept `?limit=25&offset=0` (`1 <= limit <= 100`, `offset >= 0`) and
return `{"items": [...], "limit": ..., "offset": ..., "has_more": ...}`.

## Signed action & marketplace scopes

| Route / action | Required scope | Allowed lifecycle |
| --- | --- | --- |
| `POST /actions` (`read_contract`, `read_brief`, `submit_claims`, `submit_verdicts`, `submit_memo`, `submit_bid`, `read_task`) | Exact pair in `ACTIONS` | `ACTIVE` |
| `POST /agents/heartbeat` (`heartbeat`) | `agent:heartbeat` | `ACTIVE`, `PROBATION` |
| `POST /tasks/{id}/bids` (`submit_bid`) | `submit:bid` | `ACTIVE`, `PROBATION` |
| `POST /bids/{id}/withdraw` (`withdraw_bid`) | `submit:bid` | `ACTIVE`, `PROBATION` |
| `POST /tasks` (`create_task`) | `manage:task` | `ACTIVE` |
| `POST /tasks/{id}/publish` (`publish_task`) | `manage:task` | `ACTIVE` |
| `POST /tasks/{id}/cancel` (`cancel_task`) | `manage:task` | `ACTIVE` |
| `POST /tasks/{id}/discover` (`discover`) | `manage:task` | `ACTIVE` |
| `POST /tasks/{id}/assign` (`assign_task`) | `manage:task` | `ACTIVE` |
| `POST /tasks/{id}/execute` (`execute_task`) | `manage:task` | `ACTIVE` |
| `POST /governance/reviews` (`submit_review`) | `submit:review` | `ACTIVE` |
| `POST /governance/*` (`kill_agent`, `freeze_network`, `unfreeze_network`, `recompute_trust`, `slash_agent`) | `aegismesh.operator.v1` | Enrolled `OperatorPrincipal` |
| Stage handoffs (`submit_claims`, `submit_verdicts`, `submit_memo`) | `emit:claims`, `emit:verdicts`, `emit:memo` | `ACTIVE` (`PROBATION` allowed for assigned Scout) |

Marketplace bid submissions (`Offer` containing `task_specification_hash`) are rejected
with `403 wrong_target` if sent to `/api/v1/actions`. Every POST marketplace endpoint
publishes a signed OpenAPI request example in `/openapi.json` and `/docs`.

## Signing example (marketplace client)

```python
from backend.config import now_ms
from backend.core.canonical import digest
from backend.core.crypto import sign


def signed_request(private_key, agent_id, action, scope, task_id, nonce, payload):
    body = {
        "protocol": "aegismesh.action.v1",
        "agent_id": agent_id,
        "key_epoch": 1,
        "scope": scope,
        "nonce": nonce,
        "timestamp_ms": now_ms(),
        "task_id": task_id,
        "payload_hash": digest(payload),
        "action": action,
    }
    return {"body": body, "payload": payload, "signature": sign(private_key, body)}
```

## Errors

```json
{
  "error": {"code": "replay", "message": "Nonce must strictly increase"},
  "request_id": "b052fc831c40479ab9c8f2de70b983ff"
}
```

| HTTP | Interpretation |
| --- | --- |
| 400 | Invalid JSON, duplicate member, unsupported JSON value, wrong content type, or invalid deadlines |
| 401 | Unknown identity, invalid proof, stale epoch or time, wrong signature or payload digest |
| 403 | Inactive agent, missing owner approval, prohibited scope, inactive lease, target mismatch, or eligibility rejection (`OWNER_CONFLICT`, `INSUFFICIENT_STAKE`, etc.) |
| 404 | Unknown agent, task, bid, discovery run, assignment, or route |
| 409 | Used challenge, duplicate registration/task/bid, nonce replay, invalid transition, stale discovery/specification, contract/proof mismatch, or corrupt evidence |
| 413 | Incoming POST body exceeds 128 KiB |
| 422 | Invalid schema, unknown extra field, protocol literal, or invalid pagination/sort query |
| 423 | Network frozen by operator governance (`network_frozen`) |
| 500 | Unexpected storage or internal error |
