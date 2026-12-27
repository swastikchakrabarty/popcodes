# Autonomous Discovery and Eligibility

AegisMesh Phase 2 discovers and evaluates registered agents deterministically from a point-in-time `Snapshot` without calling external services or trusting self-reported agent metrics.

## Evaluation flow

```mermaid
flowchart TD
    Start["POST /api/v1/tasks/{task_id}/discover"] --> Lock["Acquire SQLite BEGIN IMMEDIATE writer lock"]
    Lock --> Expire["Run lazy expiry for offline agents, tasks, and bids"]
    Expire --> Auth["Authenticate creator envelope and manage:task lease"]
    Auth --> OpenCheck{"Task status in OPEN or BIDDING?"}
    OpenCheck -- No --> Reject409["Return 409 closed_task"]
    OpenCheck -- Yes --> BuildSnap["Capture Snapshot: worker profiles, active leases, verified bids, weights"]
    BuildSnap --> EvalLoop["Evaluate every non-creator agent in sorted agent_id order"]
    EvalLoop --> HardChecks["Run hard eligibility checks (backend/core/eligibility.py)"]
    HardChecks --> Eligible{"Zero rejection reasons?"}
    Eligible -- No --> SetNone["score = None, record all rejection_reasons"]
    Eligible -- Yes --> Score["Compute integer basis-point breakdown and weighted score"]
    SetNone --> Order["Sort eligible evaluations by tie-break tuple"]
    Score --> Order
    Order --> Shortlist["Take top maximum_candidates and select winner"]
    Shortlist --> Persist["Persist DiscoveryRun, CandidateEvaluation rows, and ledger events"]
    Persist --> Response["Return Discovery with decision_hash and optional Acceptance terms"]
```

## Candidate selection and exclusions

`backend/services/discovery.py` builds a `Snapshot` from server-persisted relations (`Agent`, `Availability`, `Capability`, `Lease`, `CapacityReservation`, and `Bid`) via `backend/services/registry.py`. The task creator is excluded from the worker candidate pool; any other registered agent sharing `owner_id` with the creator is evaluated and rejected with `OWNER_CONFLICT`.

When multiple bids exist for a `(task_id, agent_id)` pair, `snapshot()` prefers any live bid (`SUBMITTED` or `ELIGIBLE`) and otherwise retains the latest terminal bid by `auth_sequence` so rejections remain explainable. Live bids in the agent's current `key_epoch` have their Ed25519 signature, payload digest, and `signature_reference` re-verified through `verified_offer()`.

## Hard rejection codes

`backend/core/eligibility.py` evaluates every independent condition and returns all applicable rejection reasons without short-circuiting:

| Rejection code | Condition checked |
| --- | --- |
| `TASK_EXPIRED` | `task.task_deadline <= now` or `task.status == "EXPIRED"` |
| `OWNER_CONFLICT` | `candidate.profile.owner_id == creator_owner` |
| `AGENT_QUARANTINED` | `candidate.profile.status == "QUARANTINED"` |
| `AGENT_REVOKED` | `candidate.profile.status == "REVOKED"` |
| `AGENT_OFFLINE` | No heartbeat in the current `key_epoch` within `offline_seconds` (default 45 s) |
| `AGENT_BUSY` | Online, not draining, and `workload >= maximum_concurrency` |
| `AGENT_DRAINING` | Online and `draining == True` |
| `CONCURRENCY_LIMIT` | `available_capacity == 0` |
| `BELOW_REPUTATION_FLOOR` | `profile.reputation < task.minimum_reputation` |
| `BELOW_TRUST_FLOOR` | `candidate.effective_trust < task.minimum_effective_trust` |
| `INSUFFICIENT_STAKE` | `available_stake < minimum_stake` or `bid.stake_offered` outside `[minimum_stake, available_stake]` |
| `MISSING_CAPABILITY` | Any item in `task.required_capabilities` absent from agent capabilities |
| `SCHEMA_MISMATCH` | Capability `[input_schema_hash, output_schema_hash]` or `bid.capability_schema_hash` mismatches task |
| `MISSING_SCOPE` | Required capabilities, `task.required_scopes`, `submit:bid`, or `agent:heartbeat` missing from active leases |
| `LEASE_EXPIRED` | Any missing required scope has an expired current-epoch non-revoked lease |
| `EPOCH_MISMATCH` | Missing scope only exists at another `key_epoch` or `bid.agent_key_epoch != candidate.key_epoch` |
| `BID_EXPIRED` | Bid `expires_at <= now` or `bid.status == "EXPIRED"` |
| `INVALID_BID` | Missing live bid, wrong `task_id` or `specification_hash`, late submission, or insufficient remaining time |

## Replay and evidence verification

`backend/core/discovery.py` is pure: it performs no database I/O, generates no UUIDs, and reads no wall clock. Both `snapshot_hash` and `decision_hash` are canonical SHA-256 digests (`backend/core/canonical.py`). Calling `GET /api/v1/discovery/{discovery_id}` or `GET /api/v1/tasks/{task_id}/ranking` re-runs `evaluate(snapshot)` and checks equality against `DiscoveryRun.result_json`, `DiscoveryRun.decision_hash`, and the `DISCOVERY_COMPLETED` ledger event's `payload_hash`. Any mismatch returns HTTP `409 corrupt_decision`.

If zero candidates pass eligibility checks, `selected_agent`, `selected_score`, and `contract_terms` are `null`, `eligible_candidate_count` is `0`, and no assignment can proceed.

