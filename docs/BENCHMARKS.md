# AegisMesh Performance Benchmarks & Known Limitations

Measured locally via `make bench-phase6` (`scripts/bench_phase6.py` writing
`artifacts/benchmarks.json`) with zero fabricated estimates.

## Hardware & Software Envelope

- **OS / Architecture**: `Linux-7.2.15+kali-amd64-x86_64` (`x86_64`)
- **CPU / Memory**: AMD Ryzen 5 3500U class (`8` logical threads), `5.7 GiB` RAM
- **Runtime**: Python `3.14.10`, SQLite WAL (`PRAGMA synchronous=FULL`, `NullPool`, `BEGIN IMMEDIATE`)

## Measured Benchmarks

| Benchmark | Iterations | p50 (ms) | p95 (ms) | Mean (ms) | Throughput | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `ed25519_sign_and_verify` | 200 | 0.428 | 0.725 | 0.477 | 2095.7 ops/s | Canonical SHA-256 + Ed25519 sign & verify |
| `discovery_rank_20_candidates` | 25 | 2.153 | 2.970 | 2.324 | 430.3 ops/s | Pure `evaluate()` over 20-candidate pool |
| `authenticated_action_sqlite_wal` | 30 | 11.693 | 19.992 | 13.122 | 76.2 ops/s | Full HTTP Boundary + nonce + ledger commit |
| `audit_dag_3agent_e2e` | 5 | 262.450 | 327.229 | 276.301 | 3.6 ops/s | Full task publish->bid->discover->assign->DAG->2 receipts |
| `ledger_verify_full_chain` | 10 | 29.297 | 35.636 | 30.400 | 32.9 ops/s | Full chain re-verification across 313 events |
| `concurrent_wal_begin_immediate_append` | 8 | 18.016 | 66.654 | 22.963 | 43.5 ops/s | 8 workers (4 threads) on SQLite WAL writer lock |

## Architectural Limits & Assumptions

1. **Single-node SQLite WAL**: `BEGIN IMMEDIATE` serializes concurrent writes cleanly on
   one machine (~76 authenticated HTTP mutations/s with `synchronous=FULL`), limiting
   horizontal multi-region write scaling by design.
2. **External Ledger Witness**: SQLite append-only triggers protect against bugs and SQL
   mutations inside the DB, but host OS root compromise could still rewrite the file unless
   `GET /api/v1/ledger/head` is checkpointed externally.
3. **Unauthenticated Metadata Read Routes**: Loopback GET telemetry routes (`/agents/search`,
   `/tasks`, `/governance/status`, `/trace/*`) omit bearer tokens in this prototype and are
   intended strictly for loopback/Control Room visibility.
4. **Honest Bypass Residual Risk**: Distinct colluding `owner_id` identities can trade
   low-stake micro-tasks with genuine receipts; mitigated in v2 via `log(1 + stake_risked)`
   trust weights, repeat-pair decay, and blind canary holdback windows.
5. **Optional Ollama Execution**: Deterministic offline mode is sub-second; invoking local
   `llama3.2` / `nomic-embed-text` adds hardware LLM latency and fails closed cleanly if
   spans or schemas drift.

