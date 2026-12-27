# Phase 1 verification report

**Status** Local implementation and tests passed. Full acceptance remains open.
Verification date was 27 December 2026 on Kali Linux x86-64 with CPython 3.14.10
and SQLite 3.54.1. No Phase 2 execution was authorized.

## Evidence

| Gate | Observed result |
| --- | --- |
| Project isolation | Project-local `.venv` without system site packages. A second temporary venv installed the pinned runtime plus the HTTPX and Pytest test stack from local packages. PyNaCl 1.6.2 was copied from the installed distribution into both environments. No system packages changed. |
| Dependencies | `pip check` passed in both environments. The full development install failed at coverage because the package index and uncached packages were unavailable. |
| SQLite | Alembic upgrade to `0001`, drift check and disposable downgrade/upgrade passed. Normal database integrity check returned ok. Foreign key check returned no violations. |
| Automated tests | `make test` passed 114, failed 0, skipped 0. One third-party FastAPI OpenTelemetry deprecation warning. |
| Concurrency | Ten clients with independent engines submitted one signed request. One returned 200 and nine returned 409. Six simultaneous registrations consumed one challenge once. Thirty-two concurrent ledger appends yielded one continuous chain. |
| Persistence and rollback | Reopening the same file rejected a previously accepted nonce. Injected storage errors rolled back registration, challenge use, nonce updates and event appends. |
| Coverage | Supplemental CPython line measurement reached 883 of 892 executable backend lines, 98.99%. The required pytest-cov result is pending. |
| Types and formatting | Pyright on backend and scripts reported zero errors and warnings. Mypy, Ruff lint and Ruff format checks could not run because their distributions were unavailable. |
| HTTP | All 13 documented routes exercised with HTTPX ASGI transport. Uvicorn's HTTP/1.1 protocol returned 200 for health, Swagger and OpenAPI on a memory transport. Live loopback binding was denied during `make dev`. No listening server remains. |
| Offline demo | Repeated runs provisioned three independent clients, accepted one action and verified 23 events from genesis. The normal ledger remained empty. |
| Publication | GitHub identified the intended account. The repository returned 404 through the connector. Shell DNS and network access were unavailable. The default branch, remote commit and CI could not be verified. |

The supplemental measurement used CPython `sys.monitoring` line events on all threads
during the complete suite and the standard library trace module's executable line
map for all backend Python files. It measures interpreter line events, which can
differ from coverage.py statement counts. Local diagnostic files, including
`artifacts/trace_tests.py`, `artifacts/cpython-lines.txt`, `artifacts/pytest.log`,
`artifacts/demo.log` and `artifacts/verify.log`, are intentionally ignored by Git.
The release gate remains `make verify` with pytest-cov and a 90% minimum.

## Demo decisions

| Input | Response |
| --- | --- |
| Each valid proof of possession | 201 |
| Signed Scout action | 200 |
| Replay | 409 replay |
| Correct action and scope without a lease | 403 missing_lease |
| Old timestamp | 401 stale_timestamp |
| Payload changed after signing | 401 payload_mismatch |
| Revoked identity | 403 inactive_agent |

## Acceptance checklist

- [x] Runtime environment, schema migrations and database constraints verified.
- [x] Test suite, rollback, persistence, concurrency, chain verification and offline demo passed.
- [x] API and Swagger responses verified in process.
- [x] Source, documentation, ignore patterns, local commits and secret checks reviewed.
- [ ] Install all development tools and pass `make verify` with Ruff, Mypy and pytest-cov.
- [ ] Confirm a live loopback listener, health response and Swagger UI.
- [ ] Fetch existing remote history, integrate the local commits safely, push and verify CI.

The repository URL is `https://github.com/swastikchakrabarty/popcodes`. Local work is
on `phase-1` with that origin. Since it was prepared independently of the remote,
inspect the remote default branch before publishing. If it contains history, replay
the reviewed local changes onto a branch based on that history, resolving conflicts
without discarding existing files. Preserve repository visibility and never force-push.

## Before Phase 2

Finish the outstanding Phase 1 gates, establish stable task and bid schemas, specify
availability, trust and free-stake thresholds, agree on deterministic ranking and tie
breaks, and obtain explicit authorization. [PHASES.md](../PHASES.md) lists future work.
