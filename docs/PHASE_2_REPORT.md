# Phase 2 verification report

**Status** Complete and verified. Local implementation, migrations, quality gates,
test suite, offline demos, live loopback HTTP checks, remote push, and GitHub Actions
matrix (`Python 3.12` and `3.14`) all passed on branch `phase-2`.

Verification environment: Linux (`Python 3.14.10`, SQLite WAL), `.venv` isolated
environment, plus GitHub Actions `ubuntu-latest` (`Python 3.12` and `3.14`).

## Summary of changes

- **Registry & Liveness**: Added server-derived presence (`ONLINE`, `BUSY`, `OFFLINE`,
  `DRAINING`) separate from lifecycle (`ACTIVE`, `PROBATION`, `QUARANTINED`, `REVOKED`),
  configurable heartbeat cadence (`15s`) and offline expiry (`45s`), `PROBATION`
  concurrency capping (`1`), signed heartbeats (`POST /api/v1/agents/heartbeat`), and
  filtered/sorted search (`GET /api/v1/agents/search`).
- **Task Specification Engine**: Added strongly typed `TaskSpec` / `Terms` with 5 task
  types, 9 lifecycle states, explicit transition rules (`TRANSITIONS`), SQLite
  immutability triggers on published terms, lazy deadline expiry, and `TaskHistory`.
- **Signed Bidding**: Added Ed25519-signed `Offer` submissions (`POST /tasks/{id}/bids`),
  duplicate-live-bid prevention (`uq_live_bid`), savepoint-backed persistence of
  eligibility-rejected bids (`BID_REJECTED`), and authenticated withdrawal
  (`POST /bids/{id}/withdraw`).
- **Pure Discovery & Deterministic Ranking**: Implemented `backend/core/eligibility.py`,
  `backend/core/ranking.py`, and `backend/core/discovery.py` using integer basis-point
  arithmetic (`0..10000`), configurable weights (`35/25/15/15/10`), 5-level tie-breaking,
  `TrustPolicy` (`ProvisionalTrust` prior), and replayable `Snapshot`/`Discovery` evidence.
- **Atomic Assignment & Release**: Revalidates fresh snapshot, bid signature, lifecycle,
  liveness, leases, stake, and concurrency under `BEGIN IMMEDIATE` before persisting a
  dual-signed `Contract`, locking stake and capacity, and supporting atomic reservation
  release on cancellation or deadline expiration.

## Verification evidence

| Gate | Observed result |
| --- | --- |
| Dependency check | `.venv/bin/python -m pip check` passed with no broken requirements |
| Alembic migrations | `0001_foundation` -> `0002_marketplace` upgrade, `alembic check` (zero drift), and Phase 1 data preservation round-trip passed |
| Ruff lint & format | `ruff check .` passed; `ruff format --check .` passed across 71 Python files |
| Strict Mypy | `mypy` passed with zero issues across 54 source files (`backend` and `scripts`) |
| Automated tests | `pytest` with `-W error::ResourceWarning -W error::pytest.PytestUnraisableExceptionWarning` passed **165** tests (`0` failed, `0` skipped) |
| Official coverage | `pytest-cov` measured **99.66%** backend statement coverage (`1450` statements, `5` missed; minimum gate `95%`) |
| Offline demo (Phase 1) | `make demo-phase1` accepted Scout action, enforced 5 rejection cases, and verified **23** ledger events from genesis |
| Offline demo (Phase 2) | `make demo-phase2` registered **14** isolated agents, selected `high_rep_scout` (`9400` bp), broke tie between `experienced_scout` and `twin_scout` (`9050` bp), blocked duplicate assignment (`409 not_assignable`), demonstrated zero-eligible-agent exclusion, verified **231** ledger events, and wrote `artifacts/phase2_demo.json` & `artifacts/phase2_demo.md` |
| Live HTTP loopback | Uvicorn (`127.0.0.1:8765`) returned `200` for `/health`, `/api/v1/health`, `/api/v1/agents/search`, `/api/v1/tasks`, `/api/v1/ledger/head`, `/api/v1/ledger/verify`, `/docs`, `/openapi.json` (`32` paths), and `404` for `/api/v1/tasks/missing` |
| Codebase metrics | **95** tracked files (**7,224** physical lines, **6,191** non-blank lines); **71** Python files (**5,893** physical lines: `backend/` `3,000`, `migrations/` `513`, `scripts/` `595`, `tests/` `1,785`) |
| GitHub & CI | Pushed `phase-2` (`dd44ba8`) and `phase-1` (`dc37b87`) to `swastikchakrabarty/popcodes`; GitHub Actions runs [`52138521238`](https://github.com/swastikchakrabarty/popcodes/actions/runs/52138521238) (`phase-2`) and [`52138521071`](https://github.com/swastikchakrabarty/popcodes/actions/runs/52138521071) (`phase-1`) passed on Python `3.12` and `3.14` |
| Warnings | **0** warnings (`NullPool` + `engine.dispose()` + `fastapi==0.168.0` eliminated Phase 1 `ResourceWarning` and OpenTelemetry deprecation warnings) |

## Phase 2 auction demo table

From `artifacts/phase2_demo.md`:

| Agent ID | Capability Fit | Trust | Capacity | Stake | Reliability | Final Score | Decision | Rejection Reason |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `high_rep_scout` | 10000 | 9600 | 10000 | 10000 | 5000 | 9400 | SELECT | — |
| `experienced_scout` | 10000 | 8200 | 10000 | 10000 | 5000 | 9050 | ALTERNATE | — |
| `twin_scout` | 10000 | 8200 | 10000 | 10000 | 5000 | 9050 | ALTERNATE | — |
| `low_rep_scout` | 10000 | 2000 | 10000 | 10000 | 5000 | 7500 | ALTERNATE | — |
| `new_scout` | 10000 | 0 | 10000 | 10000 | 5000 | 7000 | ALTERNATE | — |
| `busy_scout` | 10000 | 9900 | 0 | 0 | 5000 | — | REJECT | `AGENT_BUSY`, `CONCURRENCY_LIMIT`, `INVALID_BID` |
| `expired_scout` | 10000 | 9000 | 10000 | 0 | 5000 | — | REJECT | `MISSING_SCOPE`, `LEASE_EXPIRED`, `INVALID_BID` |
| `low_stake_scout` | 10000 | 7000 | 10000 | 2500 | 5000 | — | REJECT | `INSUFFICIENT_STAKE`, `INVALID_BID` |
| `offline_scout` | 10000 | 9100 | 10000 | 0 | 5000 | — | REJECT | `AGENT_OFFLINE`, `INVALID_BID` |
| `quarantined` | 10000 | 9900 | 10000 | 0 | 5000 | — | REJECT | `AGENT_QUARANTINED`, `INVALID_BID` |
| `revoked` | 10000 | 10000 | 10000 | 0 | 5000 | — | REJECT | `AGENT_REVOKED`, `MISSING_SCOPE`, `INVALID_BID` |
| `synthesizer` | 0 | 8800 | 10000 | 0 | 5000 | — | REJECT | `MISSING_CAPABILITY`, `MISSING_SCOPE`, `INVALID_BID` |
| `verifier` | 0 | 9000 | 10000 | 0 | 5000 | — | REJECT | `MISSING_CAPABILITY`, `MISSING_SCOPE`, `INVALID_BID` |

## Limitations and Phase 3 prerequisites

- **Scope boundary**: Contract clause extraction, claim verification, memo synthesis,
  co-task receipts, EigenTrust-lite reputation updates, and stake slashing are reserved
  for Phases 3 and 4.
- **Trust assumptions**: Single-node SQLite WAL without an external ledger checkpoint
  witness; metadata read endpoints are unauthenticated on loopback.
- **Phase 3 prerequisites**: Typed artifact schemas for `EXTRACT_CLAIMS`,
  `VERIFY_CLAIMS`, and `SYNTHESIZE_MEMO`; deterministic verbatim quote and offset
  verification policies; signed `receipts` persistence; and bounded contradiction retry
  execution wiring onto Phase 2 `ASSIGNED -> IN_PROGRESS -> COMPLETED/FAILED` transitions.

