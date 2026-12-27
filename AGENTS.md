# AegisMesh contributor instructions

Current scope covers **Phase 1 (Identity, Admission, Ledger)**, **Phase 2
(Agent Registry, Liveness, Tasks, Bidding, Discovery, Ranking, Atomic Assignment)**,
and **Phase 3 (Multi-Agent Contract Auditing, Offsets, Policies, Retries, Receipts)**.
Read `PHASES.md`, `docs/PHASE_1_REPORT.md`, `docs/PHASE_2_REPORT.md`, and
`docs/PHASE_3_REPORT.md` before editing. Leave EigenTrust-lite propagation, stake
slashing, network freeze governance (Phase 4), and control-room UI work (Phase 5)
for separately authorized phases.

## Workflow

1. Inspect `git status --short --branch`, remotes, and local commits. Preserve user work.
   The expected GitHub repository is `swastikchakrabarty/popcodes`. Never force-push,
   reset away work, or create another GitHub repository.
2. Work from the repository root in `.venv` with Python 3.12+. Run `make install` and
   `make migrate` as needed. Keep dependency pins compatible with Python 3.12 and 3.14.
3. Run `make test`, `make demo-phase1`, `make demo-phase2`, and `make demo-phase3`.
   Run `make format`, inspect the diff, then run `make verify-phase3`.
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
