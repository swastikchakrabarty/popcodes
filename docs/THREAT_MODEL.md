# Threat model (Phase 1 and Phase 2)

Protects owner-to-key binding, scope grants, replay protection, server-owned
reputation/stake/availability state, task specification immutability, deterministic
discovery/ranking integrity, and atomic reservation accounting against malicious or
racy local clients.

| Threat | Control implemented | Residual exposure |
| --- | --- | --- |
| Identity or owner spoofing | Local CLI enrollment pinning `(agent_id, owner_id, public_key)` + signed challenge | Operator misidentification outside system |
| Self-assigned reputation, stake, or concurrency | Strict wire schemas (`extra="forbid"`), no client-writable trust/balance HTTP endpoints, CLI-only `configure()` | Host OS compromise can edit SQLite directly |
| Clock manipulation via heartbeat or bid | Server `clock` controls `received_at`, `submitted_at`, `evaluation_timestamp`, and expirations; envelope `timestamp_ms` bounded by skew | Relies on local host clock monotonicity |
| Stale or offline worker selected | Lazy `expire()` + `presence()` checks `now - last_heartbeat < offline_seconds * 1000` inside `BEGIN IMMEDIATE` and rechecks during `assign()` | Agent can crash immediately after assignment (handled via Phase 3 timeouts) |
| Self-dealing / Sybil collusion by same owner | `OWNER_CONFLICT` blocks any candidate sharing `owner_id` with task creator during both bidding and discovery | Distinct human operators colluding across separate `owner_id` values (addressed in Phase 4 diversity checks) |
| High stake overriding missing scopes or revocation | Hard eligibility checks execute before scoring; stake component capped at `10000` bp (`2x` minimum stake) | None within eligibility boundary |
| Floating-point ranking drift or input-order bias | Integer basis-point floor arithmetic, `Decimal` reputation conversion, sorted candidate snapshot before evaluation, 5-level deterministic tie-breaker | None |
| Stale discovery or double assignment race | `discovery_ttl_seconds` check, `task_status == "BIDDING"`, `Task.task_id` PK on `task_assignments`, fresh snapshot equality check inside `BEGIN IMMEDIATE` | None for single-node SQLite |
| Stake or capacity overcommitment across concurrent tasks | SQLite `BEGIN IMMEDIATE` serializes writers; `assign()` re-evaluates fresh capacity and `stake_locked <= stake_total` DB check constraint | None |
| Tampered task terms, bids, or discovery logs | SQLite immutability triggers on `tasks`/`task_requirements`, Ed25519 signature re-verification on `Bid` & `Contract`, deterministic replay verification on `GET /discovery/{id}` | Host filesystem owner can drop triggers and rewrite DB (mitigated operationally via external ledger head checkpoints) |
| Duplicate or replayed bids/heartbeats | Strictly increasing per-agent `last_accepted_nonce`, unique `signature_reference`, partial unique index `uq_live_bid` | None |
| Prompt injection or fabricated quotes in model output | Untrusted contract wrapped in delimiters; `offsets.py` + `policy.py` run deterministically server-side; `OllamaAdapter` fails closed on timeout/bad JSON/span mismatch | Subtle semantic misinterpretation of non-rule clauses in LLM mode |
| Unverified claims entering final memorandum | `dag.synthesize_memo()` filters strictly to `PASS` + `offset_verified` claims; emits `INSUFFICIENT_EVIDENCE` when empty; rejects tampered memos (`409 unverified_claim_in_memo`) | None |
| Forged or mismatched co-task handoff receipts | `TaskReceiptPayload` binds receipt ID, task, distinct agents, artifact/verdict hashes, and `RECEIPT_MINTED` sequence; verified on read (`409 forged_receipt`) | Host filesystem compromise (mitigated via external ledger head checkpoints) |
| Sensitive payload leakage in ledger/errors | Sanitized static `Problem` responses; ledger stores hashes, IDs, and rejection codes only | Public read endpoints expose opaque IDs, bids, and timing on loopback |

## Operational response

1. Pause client traffic or revoke compromised keys via `scripts/bootstrap.py revoke --key`.
2. Inspect `GET /api/v1/ledger/verify`, `GET /api/v1/discovery/{discovery_id}`, and
   `GET /api/v1/tasks/{task_id}/assignment` for replay or contract mismatches.
3. Reconcile active `stake_reservations` and `capacity_reservations` before taking
   database backups or applying schema downgrades.
