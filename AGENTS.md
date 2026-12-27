# AegisMesh contributor instructions

Current scope covers **Phase 1 (Identity, Admission, Ledger)**, **Phase 2
(Agent Registry, Liveness, Tasks, Bidding, Discovery, Ranking, Atomic Assignment)**,
**Phase 3 (Multi-Agent Contract Auditing, Offsets, Policies, Retries, Receipts)**,
**Phase 4 (Trust, Reputation, Slashing, Governance, Kill Switch, Replay)**,
**Phase 5 (Next.js Interactive Control Room, SSE Telemetry, Visual Graphs)**, and
**Phase 6 (Adversarial Security Suite, Guarded Reset, Benchmarks, Docker, Submission)**.
Read `PHASES.md`, `docs/PHASE_1_REPORT.md` through `docs/PHASE_6_REPORT.md`,
`docs/CONTROL_ROOM.md`, and `docs/BENCHMARKS.md` before editing. Keep the project
offline-first and respect the documented prototype cut list (no on-chain gas/wallets,
no multi-node BFT consensus, no mandatory paid external LLM APIs).

## Workflow

1. Inspect `git status --short --branch`, remotes, and local commits. Preserve user work.
   The expected GitHub repository is `swastikchakrabarty/popcodes`. Never force-push,
   reset away work, or create another GitHub repository.
2. Work from the repository root in `.venv` with Python 3.12+. Run `make install` and
   `make migrate` as needed. Keep dependency pins compatible with Python 3.12 and 3.14.
3. Run `make test`, `make demo-phase1` through `make demo-phase4`, `make security-suite`,
   `make bench-phase6`, `make format`, and `make verify-phase6` (covering Python gates,
   Next.js `typecheck`/`lint`/`vitest`/`next build`, and Phase 6 validation).
   Use `make reset-demo` only for synthetic demo data (`data/demo_aegismesh.sqlite3`).
4. Keep roadmaps, API docs, schema docs, and threat models aligned with code changes.

## Code and security

- Keep API routes thin in `backend/api/`. Define strict wire schemas in
  `backend/schemas/`, pure rules in `backend/core/`, pluggable model adapters in
  `backend/adapters/`, transactional services in `backend/services/`, and ORM models
  in `backend/database/`.
- Use strict type annotations, explicit imports, Ruff at 100 columns, and strict Mypy
  across `backend/` and `scripts/`. Keep a >= 95% backend coverage gate in `pyproject.toml`.
- Keep private keys client-side and never log signatures, private keys, or raw contract
  text in the audit ledger or error payloads.
- Model adapters (`DeterministicAdapter`, `OllamaAdapter`) must fail closed on timeouts,
  malformed JSON, schema mismatches, or forged character spans; verification always runs
  deterministically via `backend/core/offsets.py` and `backend/core/policy.py`.
- Contradiction retries are strictly bounded to `MAX_CONTRADICTION_RETRIES = 1`, and
  unverified claims must never enter `RiskMemo.verified_claims`.
- Operator governance (`aegismesh.operator.v1`) must stay segregated from agent
  action keys in `operator_principals`; review edges carry zero weight without a
  verified co-task receipt (`UNVERIFIED_PAIR`), and `0 <= stake_locked <= stake_total`
  must hold across all slashing paths.
- Keep all Control Room (`frontend/`) telemetry strictly backed by `/api/v1` and
  `/api/v1/ledger/stream`; render `Disconnected / No Data` on offline backends and
  never store or send private seeds to FastAPI.
