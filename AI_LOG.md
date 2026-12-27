# AI-assisted engineering decisions

This log records architectural choices, alternatives considered, and verification
evidence across Phases 1–5.

## Phase 1 decisions (Identity, Admission, Ledger)

| Decision | Alternative considered | Rationale and verification |
| --- | --- | --- |
| Pin local approval to owner, agent, key, and scope ceiling | Approve any key claiming an owner ID | Prevents impersonation by guessing a public identifier. Verified by `test_ownership_required` and `test_operator_cli_and_partial_grant`. |
| Sign canonical SHA-256 digest bytes with a mandatory purpose or protocol | Sign framework JSON or hex text | Stable across key ordering and binds message purpose. Verified by `test_wire_signature_uses_digest_bytes` and `test_statement_binding`. |
| Validate Ed25519 public points via PyNaCl before loading in cryptography | Accept any 32-byte Base64 value | Rejects invalid curve points at enrollment and use. Verified by `test_invalid_public_keys`. |
| Reject duplicate JSON keys, floats, and oversized payloads | Accept standard JSON coercion | Keeps payload digests deterministic across clients. Verified by `test_json_boundaries`, `test_strict_schema`, and `test_nested_payload_hash`. |
| Acquire SQLite `BEGIN IMMEDIATE` before reading mutable state | In-process mutex or deferred read-then-write | Serializes independent processes/engines on SQLite WAL. Verified by `test_concurrent_independent_engines` and `test_concurrent_append`. |
| Use `NullPool` and explicit `engine.dispose()` plus `fastapi==0.168.0` | Keep default pooling and suppress warnings | Eliminates unclosed SQLite `ResourceWarning`s and third-party OpenTelemetry deprecation warnings cleanly. Verified with `-W error::ResourceWarning`. |
| Keep events and state in one transaction with append-only triggers | Separate audit log file | Guarantees atomicity between state transitions and ledger writes. Verified by `test_atomic_admission_failure`, `test_registration_atomicity`, and `test_append_only`. |

## Phase 2 decisions (Marketplace, Discovery, Ranking, Assignment)

| Decision | Alternative considered | Rationale and verification |
| --- | --- | --- |
| Keep lifecycle (`ACTIVE`, `PROBATION`, `QUARANTINED`, `REVOKED`) separate from presence (`ONLINE`, `BUSY`, `OFFLINE`, `DRAINING`) | Single combined agent status column | Preserves security revocation/probation semantics independent of transient heartbeat timeouts and active workload. Verified by `test_search_filters_paging_and_admin` and `test_probation_concurrency_limit_and_actions_boundary`. |
| Derive liveness and expirations lazily from server timestamps inside `market()` | Background polling timer loop | Avoids nondeterministic background threads and works cleanly with injected test clocks (`app.state.clock`) across restarts. Verified by `test_presence_server_time_restart_replay` and `test_expiration_releases_at_exact_deadline`. |
| Enforce immutable task specs in `task_requirements` + SQLite triggers (`0002`) | Mutable task rows or separate JSON log | Preserves Phase 1 `tasks` and `receipts` compatibility while making published terms tamper-evident. Verified by `test_task_spec_and_history` and `test_upgrade_existing_identity_and_task`. |
| Persist authenticated eligibility-rejected bids (`RejectedOffer`) via savepoint rollback without advancing nonce | Discard rejected bids silently or consume caller nonce | Keeps full auditability (`BID_REJECTED`) and prevents replay of exact rejected offers without letting rejections desynchronize client nonces. Verified by `test_bid_authentication_terms_and_deadlines` and `test_no_cross_route_replay_or_duplicate_decline`. |
| Use pure integer basis-point arithmetic (`0..10000`) and sorted snapshots in `backend/core/discovery.py` and `ranking.py` | Floating-point scores or DB-coupled ranking | Guarantees bit-exact deterministic ordering, input-permutation invariance, and replay verification (`GET /discovery/{id}`). Verified by `test_weight_validation_and_boundaries`, `test_tie_order`, and `test_replay_shuffled_input_and_shortlist`. |
| Expose `TrustPolicy` protocol (`ProvisionalTrust` in Phase 2) | Hardcode `reputation` and `5000` inside scoring | Allows Phase 4 EigenTrust-lite scores and verified co-task reliability to drop in cleanly without altering ranking math. |
| Re-verify `Snapshot`, `Acceptance`, `Offer` signature, stake, and capacity inside `BEGIN IMMEDIATE` in `assign()` | Trust prior discovery output on `discovery_id` alone | Prevents stale-discovery assignments, double assignment, and concurrent stake/capacity overcommitment. Verified by `test_revalidation`, `test_duplicate_race`, and `test_overlapping_auctions_cannot_overcommit`. |
| Route static `/agents/search` and `/agents/heartbeat` before `/agents/{agent_id}` | Prefix marketplace routes under `/market` | Preserves REST resource hierarchy requested for `/api/v1/agents/*` without path parameter collisions. Verified via OpenAPI and HTTP integration tests. |

## Phase 3 decisions (Multi-Agent Contract Auditing & Receipts)

| Decision | Alternative considered | Rationale and verification |
| --- | --- | --- |
| Keep private keys strictly client-side via `SignedExecutionHandoffs` + deterministic receipt IDs (`rcpt_<24-hex>`) | Store agent keys on server or mutate signed `RiskMemo` after signing | Enables `synthesizer_01` to cite real persisted `receipt_id`s inside signed memos without ever sending private keys to the server. Verified by `test_signed_3agent_execution_and_receipts`. |
| Re-run `offsets.py` and `policy.py` deterministically server-side regardless of adapter or signed verdicts | Trust `OllamaAdapter` or client `offset_verified` flags | Prevents prompt-injected or forged spans/verdicts from bypassing verification (`409 verdict_mismatch` / `409 unverified_claim_in_memo`). Verified by `test_ollama_adapter_success_and_fail_closed` and `test_forged_handoff_and_forged_receipt_detection`. |
| Preserve Phase 1 `receipts` table untouched and add `receipt_proofs`, `audit_executions`, `audit_steps`, `audit_artifacts` in `0003` | Alter `0001` `receipts` table columns in place | Maintains Phase 1–2 schema compatibility and clean `0003 -> 0002` downgrade. Verified by `test_0003_upgrade_downgrade_preserves_phase1_and_phase2_data`. |
| Catch `AdapterError` cleanly inside `audit_pipeline.execute()` to commit `EXECUTION_FAILED` and release reservations | Raise uncaught exception through `signed_action()` savepoint | Prevents tasks from stalling `IN_PROGRESS` or leaking stake/capacity locks when `OllamaAdapter` fails closed. Verified by `test_ollama_fail_closed_releases_reservations_and_logs_failure`. |

## Phase 4 decisions (Trust, Reputation, Slashing & Governance)

| Decision | Alternative considered | Rationale and verification |
| --- | --- | --- |
| Segregate operator governance into `operator_principals` and `aegismesh.operator.v1` envelopes | Reuse agent action keys with a privileged scope string | Keeps operator kill-switch, slashing, and network freeze controls independent of agent lifecycle revocation or compromised agent scopes. Verified by `test_operator_auth_kill_switch_freeze_and_trace_replay`. |
| Gate all review edges through verified co-task `receipts` (`UNVERIFIED_PAIR`) and owner diversity (`SELF_CLUSTER_PENALTY`) | Accept arbitrary signed peer reviews | Eliminates zero-work Sybil review farming and same-owner cluster inflation (`weight = 0.0`). Verified by `test_eigentrust_zero_receipt_sybil_and_self_cluster_penalty`. |
| Set `eigentrust_max_iterations` default to `200` (`alpha = 0.85`, tolerance `1e-9`) | Keep iteration cap at `50` | Bipartite co-task graphs decay as `0.85^k`; `50` stops at `~2.96e-4`, whereas `200` reaches `~7.7e-15 < 1e-9` reliably. Verified by `test_eigentrust_zero_receipt_sybil_and_self_cluster_penalty` and `demo_phase4`. |
| Clamp `0 <= stake_locked <= stake_total` before deducting stake during slashing and use `sa.Double()` in Alembic `0004` | Fail transactions on locked collateral or use `sa.Float()` in migrations | Guarantees slashing never violates SQLite check constraints when active collateral must forfeit first, and keeps `alembic check` free of type-drift on SQLite. Verified by `test_stake_lock_release_and_slashing_transitions` and `test_0004_upgrade_downgrade_preserves_phase1_to_3_data`. |
| Guard mutation paths with HTTP `423 network_frozen` while keeping `/health`, `/ledger/verify`, and `/trace/*/replay` readable | Shut down FastAPI or return `503` globally | Allows operators and external auditors to verify ledger integrity and replay task timelines during an active incident freeze. Verified by `test_operator_auth_kill_switch_freeze_and_trace_replay`. |

## Phase 5 decisions (Interactive Control Room)

| Decision | Alternative considered | Rationale and verification |
| --- | --- | --- |
| Proxy `/api/*` and `/health` through dynamic App Router route handlers (`src/app/api/[...path]/route.ts`) plus `CORSMiddleware` | Build-time `next.config.ts` `rewrites()` or wildcard `*` CORS | Evaluates `AEGIS_API_ORIGIN` dynamically at runtime (for local ports and Docker Compose) while streaming SSE chunks cleanly without buffering. Verified via live Next-to-FastAPI proxy test and `test_sse_stream_cors_and_telemetry_endpoints`. |
| Sign canonical JSON digests strictly client-side via `@noble/ed25519` + WebCrypto SHA-256 (`src/lib/crypto.ts`) | Server-side key custodial endpoints or unsigned demo bypasses | Preserves Phase 1–4 private-key isolation across both agent task creation/execution and operator kill/freeze controls. Verified by Vitest signature round-trip tests. |
| Poll SQLite inside short-lived per-tick read transactions in `/api/v1/ledger/stream` instead of holding open sessions | Long-lived DB cursor across `asyncio.sleep()` ticks | Prevents connection-pool exhaustion or SQLite `ResourceWarning`s while supporting `Last-Event-ID` resume and `?once=true` tests. Verified by `test_sse_stream_cors_and_telemetry_endpoints`. |
| Expose read-only `GET /executions/{id}/artifacts`, `/governance/reviews`, `/governance/slashes` instead of synthetic mocks | Hardcoded placeholder charts in UI | Ensures all React Flow DAG spans, Trust Graph edges, and Recharts stake/reputation views trace directly to persisted SQLite rows or render `"Disconnected / No Data"`. |
