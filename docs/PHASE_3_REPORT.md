# Phase 3 verification report

**Status** Complete and verified on branch `phase-3`. Local migrations, Ruff lint and
formatting, strict Mypy, **202** automated tests (**99.14%** official backend
coverage), all three offline demonstrations, OpenAPI documentation parity, live
loopback HTTP verification, remote push, and GitHub Actions (`Python 3.12` and `3.14`)
all passed with zero local warnings.

Verification environment: Kali Linux (`Python 3.14.10`, SQLite WAL), `.venv` isolated
environment, plus GitHub Actions `ubuntu-latest` (`Python 3.12` and `3.14`).

## Architecture summary

- **Typed Audit Schemas** ([`backend/schemas/audit.py`](../backend/schemas/audit.py)):
  `Claim`, `ClaimSet`, `Verdict`, `VerdictSet`, `RiskMemo`, `TaskReceiptPayload`,
  `TaskReceiptView`, `SignedExecutionHandoffs`, `ExecuteRequest`, `ExecutionStepView`,
  `ExecutionArtifactView`, and `ExecutionView`. Enforces `end_offset > start_offset`,
  unique `claim_id`s, distinct `from_agent != to_agent` handoffs, and
  `INSUFFICIENT_EVIDENCE` verified-claim invariants.
- **Pure Core Verification & DAG Rules**:
  - [`backend/core/offsets.py`](../backend/core/offsets.py): unnormalized UTF-8/CRLF
    `source_digest()`, `0 <= start < end <= len(text)` bounds, exact slice equality,
    and overlapping/duplicate claim detection (`OVERLAPPING_CLAIM`).
  - [`backend/core/policy.py`](../backend/core/policy.py): deterministic contract risk
    rules (`UNCAPPED_LIABILITY` with cap-exclusion checks, `UNILATERAL_IP_ASSIGNMENT`,
    `MISSING_CURE_PERIOD`) and `evaluate_claim_set()`.
  - [`backend/core/dag.py`](../backend/core/dag.py): typed DAG execution sequence
    (`SCOUT -> VERIFIER -> SYNTHESIZER`), `MAX_CONTRADICTION_RETRIES = 1`, backup-agent
    escalation (`select_attempt_worker`), and verified-only `RiskMemo` synthesis.
- **Pluggable Model Adapters**:
  - [`backend/adapters/deterministic.py`](../backend/adapters/deterministic.py): offline
    default clause-scanning adapter supporting `auto`, `clean`, `shifted_offset`,
    `contradiction_retry`, `backup_failover`, and `insufficient_evidence` scenarios.
  - [`backend/adapters/ollama_adapter.py`](../backend/adapters/ollama_adapter.py):
    optional local `llama3.2` and `nomic-embed-text` client (`httpx` with bounded
    timeouts) failing closed on timeout, HTTP errors, malformed JSON, schema violations,
    prompt-injected forged spans, and non-finite embedding vectors.
- **Services, Migration `0003`, & REST API**:
  - [`migrations/versions/0003_audit_executions.py`](../migrations/versions/0003_audit_executions.py):
    adds `audit_executions`, `audit_steps`, `audit_artifacts`, and `receipt_proofs`
    while preserving all Phase 1–2 tables and the `0001` `receipts` schema.
  - [`backend/services/execution.py`](../backend/services/execution.py),
    [`backend/services/audit_pipeline.py`](../backend/services/audit_pipeline.py),
    [`backend/services/receipts.py`](../backend/services/receipts.py), and
    [`backend/api/executions.py`](../backend/api/executions.py): atomic
    `ASSIGNED -> IN_PROGRESS -> COMPLETED/FAILED` lifecycle transitions, reservation
    release hooks, Phase 1/2 signed envelope verification for `scout_01`,
    `backup_scout`, `verifier_01`, and `synthesizer_01`, deterministic co-task receipt
    verification (`409 forged_receipt`), and 4 REST endpoints
    (`POST /api/v1/tasks/{task_id}/execute`, `GET /api/v1/executions/{execution_id}`,
    `GET /api/v1/tasks/{task_id}/executions`, `GET /api/v1/receipts/{receipt_id}`).

## Behavioral guarantees verified

- **Bounded Retry & Backup Failover**: On attempt 1 contradictions (`has_contradiction=True`),
  `audit_pipeline.execute()` emits `CONTRADICTION_RETRY_TRIGGERED`, escalates to the
  highest-ranked eligible backup scout (`BACKUP_AGENT_ESCALATED`), executes at most
  one retry (`retry_count <= 1`), and never loops regardless of attempt 2 outcome.
- **`INSUFFICIENT_EVIDENCE` Refusal**: When zero claims survive deterministic span and
  policy checks, `synthesize_memo()` emits `memo_status="INSUFFICIENT_EVIDENCE"` with
  `verified_claims=[]`, lists every excluded ID in `omitted_claim_ids`, and records
  both signed receipts while releasing stake and capacity locks cleanly. Tampered memos
  containing unverified claims are rejected with `409 unverified_claim_in_memo`.
- **Ollama Fail-Closed Safety**: Timeouts (`adapter_timeout`), HTTP 500s
  (`adapter_unavailable`), invalid JSON (`adapter_invalid_json`), schema mismatches
  (`adapter_schema_mismatch`), and prompt-injected bad offsets (`adapter_span_invalid`)
  fail closed inside `OllamaAdapter`; inside execution, `AdapterError` commits
  `EXECUTION_FAILED`, transitions `IN_PROGRESS -> FAILED`, and releases reservations.

## Verification evidence

| Gate | Observed result |
| --- | --- |
| Dependency check | `pip check` passed (`httpx==0.29.0`, `httpcore==1.0.9`, `certifi==2026.11.20` in `requirements.txt`) |
| Migration `0003` | `0001 -> 0002 -> 0003` upgrade, `alembic check` (zero drift), active-execution downgrade guard, and `0003 -> 0002 -> 0003` round-trip preserving Phase 1–2 data and events passed |
| Ruff lint & format | `ruff check .` passed; `ruff format --check .` passed across **89** Python files |
| Strict Mypy | `mypy` (**66** source files) and `mypy backend` (**58** source files) passed with **0** issues |
| Automated tests | **202 passed**, **0 failed**, **0 skipped** under `-W error::ResourceWarning -W error::pytest.PytestUnraisableExceptionWarning` (covering Phase 1 regressions, Phase 2 discovery/assignment, and Phase 3 DAG/adapters/receipts) |
| Official coverage | **99.14%** backend statement coverage (`2,091` statements, `18` missed; minimum gate `95%`) |
| Offline demos | `demo_phase1` (**23** events), `demo_phase2` (**14** agents, **231** events), `demo_phase3` (**177** events across `audit_clean`, `audit_retry`, and `audit_refusal`; writes gitignored `artifacts/phase3_demo.json` and `artifacts/phase3_demo.md`) |
| OpenAPI parity | **38** HTTP routes across **36** paths match [`docs/API.md`](API.md) with zero missing/extra endpoints |
| Live HTTP loopback | Uvicorn (`127.0.0.1:8766`) returned `200` on `/health` and exposed `/api/v1/tasks/{task_id}/execute` in `/openapi.json` |
| Warnings | **0** warnings locally (`ResourceWarning`, `DeprecationWarning`, `PytestUnraisableExceptionWarning`) |

## Phase 3 demo outcomes

From `artifacts/phase3_demo.md`:

| Task ID | Status | Memo Status | Primary -> Final Scout | Retries | Verified Claims | Omitted | Policy Flags | Receipts |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `audit_clean` | `COMPLETED` | `COMPLETE` | `scout_01 -> scout_01` | 0 | 3 | 0 | `MISSING_CURE_PERIOD`, `UNCAPPED_LIABILITY`, `UNILATERAL_IP_ASSIGNMENT` | 2 |
| `audit_retry` | `COMPLETED` | `COMPLETE` | `scout_01 -> backup_scout` | 1 | 2 | 0 | `UNCAPPED_LIABILITY` | 2 |
| `audit_refusal` | `COMPLETED` | `INSUFFICIENT_EVIDENCE` | `scout_01 -> backup_scout` | 1 | 0 | 1 | `NONE` | 2 |

## Remaining limitations and Phase 4 prerequisites

- **Scope boundary**: EigenTrust-lite review-graph propagation, stake slashing,
  probation/quarantine/revocation state transitions, operator kill-switch / network
  freeze controls, and historical rule replay are reserved for Phase 4.
- **Trust assumptions**: Single-node SQLite WAL without an external ledger witness;
  unauthenticated public read routes on loopback; live Ollama requires an external local
  `ollama serve` daemon (`llama3.2` / `nomic-embed-text`), while all automated tests use
  `httpx.MockTransport` and `DeterministicAdapter`.
- **Phase 4 prerequisites**: Verified `receipts` and `receipt_proofs` co-task links
  (`from_agent -> to_agent`), independent `owner_id` diversity policies, atomic
  `stake_locked` / `stake_total` slashing rules building on `0 <= stake_locked <= stake_total`,
  and operator authentication for freeze/kill governance routes.
