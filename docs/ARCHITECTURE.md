# AegisMesh architecture

A single local FastAPI process admits signed identity registrations, marketplace
operations, and scoped actions backed by SQLite WAL. Every caller owns an independent
Ed25519 private key; no private key ever enters the server.

## Component architecture

```mermaid
flowchart LR
    subgraph Untrusted
        A[Agent signing clients]
        R[Metadata & verification readers]
    end
    subgraph Host["Trusted local host"]
        O["Operator CLI (scripts/bootstrap.py)"] --> S[Registration, limits & revocation]
        B["JSON boundary (backend/boundary.py)"] --> API[FastAPI v1]
        API --> Auth[Envelope Auth & Lease Policy]
        API --> Market["Market Context (lazy expire + BEGIN IMMEDIATE)"]
        Market --> Tasks[TaskSpec & State Machine]
        Market --> Bids[Signed Bidding]
        Market --> Disc["Pure Discovery & Ranking (core/)"]
        Market --> Assign[Atomic Assignment & Reservations]
        Market --> Audit["Phase 3 Audit Pipeline & Receipts (services/audit_pipeline.py)"]
        Audit --> Adapters["Pluggable Adapters (Deterministic / Ollama)"]
        API --> Reg[Registry Search & Heartbeats]
        Auth --> Ledger[Append-only Hash Chain]
        Tasks --> Ledger
        Bids --> Ledger
        Disc --> Ledger
        Assign --> Ledger
        Audit --> Ledger
        Reg --> Ledger
        S --> DB[(SQLite WAL)]
        Ledger --> DB
        M[Alembic 0001-0003] --> DB
    end
    A --> B
    R --> B
```

| Layer | Modules | Responsibility |
| --- | --- | --- |
| HTTP & Boundary | `backend/app.py`, `boundary.py`, `dependencies.py`, `api/` | App factory with clock injection, 128 KiB strict JSON guard, request IDs, OpenAPI |
| Schemas | `backend/schemas/` | Strict Pydantic v2 wire types (`Signed[T]`, `TaskSpec`, `ClaimSet`, `VerdictSet`, `RiskMemo`, `TaskReceiptPayload`) |
| Pure Core | `backend/core/` | Canonical JSON & SHA-256, Ed25519 crypto, auth/leases, liveness, eligibility, basis-point ranking, UTF-8 span offsets, deterministic policies, DAG rules, ledger verification |
| Adapters | `backend/adapters/` | Pluggable `DeterministicAdapter` and fail-closed local `OllamaAdapter` (`llama3.2` / `nomic-embed-text`) |
| Services | `backend/services/` | Transactional workflows: enrollment/registration, revocation, heartbeat/registry, task lifecycle, bidding, discovery evidence, atomic assignment, execution DAG & receipt minting |
| Persistence | `backend/database/`, `migrations/` | SQLAlchemy 2.x models, `NullPool` SQLite WAL engine with `BEGIN IMMEDIATE`, Alembic `0001`–`0003` with immutability & append-only triggers |
| CLI & Harness | `scripts/` | Local operator CLI (`bootstrap.py`), isolated Phase 1–3 demos, verification runner (`verify_phase1.py`) |

## Phase 1 identity and action flows

1. **Registration**: Operator approves `(owner_id, agent_id, public_key_ed25519, scopes)`
   in SQLite via `scripts.bootstrap enroll`. Agent requests a single-use challenge from
   `POST /api/v1/agents/challenge`, verifies all fields, signs the canonical digest, and
   submits to `POST /api/v1/agents/register`.
2. **Action admission**: `POST /api/v1/actions` validates the canonical JSON boundary,
   takes a `BEGIN IMMEDIATE` lock, verifies signature, payload hash, epoch, timestamp
   skew, `ACTIVE` status, strictly increasing nonce, and matching lease, then advances the
   nonce and appends `ACTION_ACCEPTED`.

## Phase 2 marketplace flows

The Phase 2 lifecycle builds directly atop Phase 1 envelopes (`aegismesh.action.v1`) and
savepoint rollback semantics (`backend/services/authentication.py:signed_action`):

- **Signed heartbeats & lazy liveness**: Agents with `agent:heartbeat` leases (including
  `PROBATION`) post signed `Empty` payloads to `POST /api/v1/agents/heartbeat`.
  Availability (`ONLINE`, `BUSY`, `DRAINING`, `OFFLINE`) is derived from server
  timestamps, active `CapacityReservation` count, and effective concurrency limits without
  background polling loops.
- **Task publication & bidding**: Creators with `manage:task` create immutable `DRAFT`
  specifications (`POST /tasks`), publish them to `OPEN` (`POST /tasks/{id}/publish`),
  and accept signed `Offer` bids from workers with `submit:bid` (`POST /tasks/{id}/bids`).
  See [Task lifecycle and diagrams](TASK_LIFECYCLE.md).
- **Pure discovery & deterministic ranking**: `POST /tasks/{id}/discover` snapshots
  eligible and ineligible worker profiles, verified bids, and ranking weights into an
  immutable `Snapshot`, executes pure basis-point evaluation (`backend/core/discovery.py`),
  and stores full replay evidence. See [Discovery](DISCOVERY.md) and [Ranking](RANKING.md).
- **Atomic assignment & release**: `POST /tasks/{id}/assign` revalidates the winning
  offer and fresh snapshot inside the writer lock, locks `stake_locked`, creates
  `StakeReservation` and `CapacityReservation`, persists a dual-signed `Contract`, and
  transitions the task to `ASSIGNED`. Task cancellation or deadline expiry atomically
  releases reservations via `RESERVATION_RELEASED`.

## Phase 3 multi-agent contract auditing

Assigned tasks (`ASSIGNED`) transition `ASSIGNED -> IN_PROGRESS -> COMPLETED` (or
`FAILED` on adapter fail-closed abort) via `POST /api/v1/tasks/{task_id}/execute`.
Three independent agents (`scout_01 -> verifier_01 -> synthesizer_01`, plus optional
ranked `backup_scout` escalation on attempt 2) execute the typed DAG with exact
character-offset verification, deterministic risk policy checks, at most 1 bounded
contradiction retry, `INSUFFICIENT_EVIDENCE` refusal when no claims pass, and signed
co-task receipts linked to `RECEIPT_MINTED` ledger events. See [Audit DAG](AUDIT_DAG.md).

## Ledger flow and Phase 4 boundaries

Every state transition, discovery run, execution step, and receipt appends to the
hash-chained `events` table inside the same SQLite transaction, starting from SHA-256
of `aegismesh.ledger.v1.genesis`. Phase 3 leaves EigenTrust-lite propagation
(`TrustPolicy`), stake slashing, operator network-freeze governance, and the Next.js
control room to Phases 4 and 5.
