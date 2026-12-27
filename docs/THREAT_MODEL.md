# Threat model (Phases 1–6)

Protects owner-to-key binding, scope grants, replay protection, server-owned
reputation/stake/availability state, task specification immutability, deterministic
discovery/ranking integrity, atomic reservation accounting, receipt-backed trust
propagation, and operator governance controls against malicious or racy local clients.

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
| Sybil review spam or same-owner collusion rings | Reviews without verified co-task receipts are forced to `0.0` weight (`UNVERIFIED_PAIR`); same-owner pairs incur `SELF_CLUSTER_PENALTY` (`same_owner_trust_penalty_bp`) | Independent human operators colluding on real low-stake micro-tasks (**documented honest bypass** in `artifacts/report.md`; v2 mitigation: stake-weighted edges, repeat-pair decay, blind canary audit holdbacks) |
| Poisoned/honeypot contract execution (Canary trap) | Canary traps catch fabricated evidence and trigger `MAJOR` slash -> `QUARANTINED`, lease invalidation, and deterministic `backup_scout` failover | Undetected semantic errors outside deterministic span/policy checks |
| Compromised agent abusing governance kill/freeze/slash endpoints | Governance mutations require dedicated `aegismesh.operator.v1` envelopes signed by keys enrolled in `operator_principals` with monotonic operator nonces | Local host operator key compromise |
| Collateral underflow or double-spending during slashing | `services/slashing.py` auto-releases excess locked collateral before decrementing `stake_total`, enforcing `0 <= stake_locked <= stake_total` at both service and SQLite CHECK levels | None |
| Ongoing Byzantine activity during active security incident | `POST /api/v1/governance/freeze-network` blocks all write paths (`423 network_frozen`) while preserving read access to `/health`, `/api/v1/ledger/verify`, and `/api/v1/trace/{task_id}/replay` | Manual operator unfreeze required to resume |
| Sensitive payload leakage in ledger/errors | Sanitized static `Problem` responses; ledger stores hashes, IDs, and rejection codes only | Public read endpoints expose opaque IDs, bids, and timing on loopback |

## Operational response

1. Freeze write traffic immediately via signed `POST /api/v1/governance/freeze-network`,
   quarantine/kill compromised keys via `POST /api/v1/governance/kill/{agent_id}` or
   `scripts/bootstrap.py revoke --key`.
2. Inspect `GET /api/v1/ledger/verify`, `GET /api/v1/trace/{task_id}/replay`,
   `GET /api/v1/discovery/{discovery_id}`, and `GET /api/v1/tasks/{task_id}/assignment`.
3. Reconcile active `stake_reservations` and `capacity_reservations` before taking
   database backups or applying schema downgrades.
