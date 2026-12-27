# SQLite storage and migrations

Run `make migrate` from the repository root to apply Alembic revisions `0001`
(foundation), `0002` (marketplace), `0003` (audit executions), and `0004` (trust &
governance). Inspect schema state with
`.venv/bin/python -m alembic current` and `.venv/bin/python -m alembic check`.
Downgrading to `0001` drops Phase 2 tables and is blocked if any `stake_reservations`
remain unreleased (`released_at IS NULL`).

## Tables and invariants

### Phase 1 (`0001_foundation.py`)

| Table | Key and invariants |
| --- | --- |
| `enrollments` | `agent_id` PK, indexed `owner_id`, unique `public_key_ed25519`, canonical `scopes_json` |
| `registration_challenges` | 64-hex `challenge` PK, `statement_hash`, indexed `expires_at`, optional `consumed_at` |
| `agents` | `agent_id` FK/PK, `status IN ('ACTIVE','PROBATION','QUARANTINED','REVOKED')`, `reputation BETWEEN 0 AND 1`, integer `stake_total >= 0`, `0 <= stake_locked <= stake_total`, `last_accepted_nonce >= 0`, `key_epoch > 0` |
| `capabilities` | `capability_id` PK, `agent_id` FK, unique `(agent_id, capability_name)`, input/output schema hashes |
| `capability_leases` | `lease_id` PK, `agent_id` FK, unique `(agent_id, allowed_scope, key_epoch)`, `expires_at > issued_at` |
| `tasks` | `task_id` PK, `task_type`, indexed `task_status`, `creator_agent_id` FK, `specification_hash`, timestamps |
| `receipts` | Reserved Phase 3 receipt table linked to `tasks`, `agents`, and unique `events.sequence_number` |
| `events` | `sequence_number` PK (`autoincrement=False`), `event_type`, nullable `actor_id`/`task_id`, `previous_hash`, `payload_hash`, unique `event_hash`, canonical `metadata`, `timestamp` |

### Phase 2 (`0002_marketplace.py`)

| Table | Key and invariants |
| --- | --- |
| `agent_availability` | `agent_id` FK/PK, `maximum_concurrency >= 0`, `draining`, indexed `last_heartbeat`, `heartbeat_epoch`, `offline_recorded` |
| `heartbeats` | Composite PK `(agent_id, nonce)`, `key_epoch`, indexed `received_at`, `signature_reference` |
| `task_requirements` | `task_id` FK/PK, `terms_json`, indexed `bid_deadline < task_deadline` constraint |
| `task_history` | `sequence` FK (`events.sequence_number`) PK, indexed `task_id` FK, `status`, `changed_at`, nullable `actor_id` FK |
| `bids` | `bid_id` PK, `task_id` & `agent_id` FKs, partial unique index `uq_live_bid` on `(task_id, agent_id)` where `status IN ('SUBMITTED','ELIGIBLE','SELECTED')`, unique `auth_sequence` & `signature_reference`, `stake_offered >= 0`, `proposed_execution_time > 0`, `status` domain check |
| `discovery_runs` | `run_number` PK (monotonic order), unique `discovery_id`, indexed `task_id` FK, `evaluation_timestamp`, `snapshot_json`, `result_json`, `decision_hash`, unique `ledger_sequence` FK |
| `discovery_candidate_evaluations` | Composite PK `(discovery_id, agent_id)`, indexed `score`, `evaluation_json` |
| `task_assignments` | `task_id` FK/PK, unique `assignment_id`, `bid_id`, `discovery_id`, `contract_hash`, indexed `agent_id` FK, `contract_json`, `assigned_at`, `released_at` |
| `stake_reservations` | `task_id` FK (`task_assignments.task_id`) PK, integer `amount >= 0`, `released_at` |
| `capacity_reservations` | `task_id` FK (`task_assignments.task_id`) PK, indexed `agent_id` FK, indexed `released_at` |

### Phase 3 (`0003_audit_executions.py`)

| Table | Key and invariants |
| --- | --- |
| `audit_executions` | `execution_id` PK, indexed `task_id` FK, unique `assignment_id` FK, `status IN ('IN_PROGRESS','COMPLETED','FAILED')`, `retry_count BETWEEN 0 AND 1`, `memo_status IN ('COMPLETE','INSUFFICIENT_EVIDENCE')` or NULL, scout/verifier/synthesizer FKs |
| `audit_steps` | `step_id` PK, `execution_id` FK, unique `(execution_id, attempt, stage)`, `attempt BETWEEN 1 AND 2`, `stage IN ('SCOUT','VERIFIER','SYNTHESIZER')`, `ledger_sequence` FK |
| `audit_artifacts` | `artifact_id` PK, `execution_id` FK, unique `step_id` FK, `artifact_type IN ('CLAIM_SET','VERDICT_SET','RISK_MEMO')`, `artifact_hash`, `payload_json`, optional `signature_reference` |
| `receipt_proofs` | `receipt_id` FK (`receipts.receipt_id`) PK, `execution_id` FK, unique `receipt_hash`, canonical `payload_json`, optional source/verdict signature references |

Downgrading from `0003` to `0002` is blocked if any `audit_executions` row remains `IN_PROGRESS`.

### Phase 4 (`0004_trust_governance.py`)

| Table | Key and invariants |
| --- | --- |
| `operator_principals` | `operator_id` PK, unique `public_key_ed25519`, `last_accepted_nonce >= 0`, `revoked_at` |
| `network_governance` | `singleton_id = 1` PK constraint, `frozen`, `reason`, `updated_by`, `updated_at` |
| `agent_governance_state` | `agent_id` FK (`agents.agent_id`) PK, `defect_count >= 0`, `last_slashed_at`, `updated_at` |
| `review_edges` | `edge_id` PK, `task_id`/`reviewer_id`/`subject_id` FKs, `rating_bp` & `effective_weight_bp` in `[0, 10000]`, `verified`, `self_cluster_penalized`, `rejection_reason`, `ledger_sequence` FK |
| `reputation_history` | `history_id` PK, indexed `run_id`, `agent_id` FK, `previous_reputation`/`new_reputation` in `[0, 1]`, `score_bp` in `[0, 10000]`, `ledger_sequence` FK |
| `slash_events` | `slash_id` PK, `agent_id` FK, `severity IN ('MINOR','MAJOR','CRITICAL')`, non-negative `amount`/`released_locked_amount`/`defect_count`, `operator_id` FK, unique `ledger_sequence` FK |
| `operator_audit_actions` | `action_id` PK, `operator_id` FK, `action_type`, `target_id`, `payload_hash`, unique `ledger_sequence` FK |

## Immutability triggers and transactions

- **Connection configuration**: `backend/database/session.py:make_engine` uses `NullPool`
  so SQLite connections close cleanly on check-in without leaving open file handles.
  Each connection enforces `PRAGMA foreign_keys=ON`, `PRAGMA recursive_triggers=ON`,
  `PRAGMA journal_mode=WAL`, and `PRAGMA synchronous=FULL`.
- **Append-only ledger**: `events_no_update`, `events_no_delete`, and `events_sequence`
  triggers enforce continuous sequence numbers from `1`, unique event hashes, and
  append-only history.
- **Immutable task specifications**: `immutable_terms_update` and
  `immutable_terms_delete` block edits/deletes on `task_requirements`.
  `immutable_task` blocks updates to `task_id`, `task_type`, `creator_agent_id`,
  `specification_hash`, and `created_at` on `tasks` once `task_requirements` exists,
  while allowing `task_status` and `updated_at` state transitions.
- **Writer lock ordering**: Every mutation and every `Context`-backed marketplace
  request executes `BEGIN IMMEDIATE` before reading mutable state (`transaction(engine, write=True)`),
  preventing SQLite read-to-write upgrade deadlocks and serializing concurrent bids,
  lazy expiries, nonces, and assignments.
