# AegisMesh contributor instructions

Current scope covers **Phase 1 (Identity, Admission, Ledger)** and **Phase 2
(Agent Registry, Liveness, Tasks, Bidding, Discovery, Ranking, Atomic Assignment)**.
Read `PHASES.md`, `docs/PHASE_1_REPORT.md`, and `docs/PHASE_2_REPORT.md` before
editing. Leave contract execution (Phase 3), EigenTrust-lite propagation and slashing
(Phase 4), and control-room UI work (Phase 5) for separately authorized phases.

## Workflow

1. Inspect `git status --short --branch`, remotes, and local commits. Preserve user work.
   The expected GitHub repository is `swastikchakrabarty/popcodes`. Never force-push,
   reset away work, or create another GitHub repository.
2. Work from the repository root in `.venv` with Python 3.12+. Run `make install` and
   `make migrate` as needed. Keep dependency pins compatible with Python 3.12 and 3.14.
3. Run `make test`, `make demo-phase1`, and `make demo-phase2` during development.
   Run `make format`, inspect the diff, then run `make verify-phase2`. Report blocked
   checks accurately. Check staged diffs and secrets before committing.
4. Keep roadmaps, API docs, schema docs, and threat models aligned with code changes.

## Code and security

- Keep API routes thin in `backend/api/`. Define strict wire schemas in
  `backend/schemas/`, pure protocol/discovery/ranking rules in `backend/core/`,
  transactional workflows in `backend/services/`, and ORM models in `backend/database/`.
- Use strict type annotations, explicit imports, Ruff at 100 columns, and strict Mypy
  across `backend/` and `scripts/`. Keep a >= 95% backend coverage gate in `pyproject.toml`.
- Use the app factory `backend.app:create_app` with optional `clock` injection for
  deterministic testing. Never initialize tables with ORM `create_all`; add reviewed
  Alembic revisions and run upgrade/downgrade/drift checks on disposable databases.
- Preserve the Phase 1 signed wire format (`aegismesh.action.v1`) and genesis hash
  (`aegismesh.ledger.v1.genesis`). Acquire a SQLite `BEGIN IMMEDIATE` writer lock before
  reading mutable state in state-changing flows (`market()` handles lazy expiry inside the
  same writer transaction).
- Never trust client-supplied reputation, stake balances, availability, or privilege
  fields. Keep private keys client-side and never log signatures, secrets, or sensitive
  task descriptions in the audit ledger or error payloads.
- Keep test and demo databases isolated in temporary directories. Preserve concurrency
  tests with independent connections/engines for nonce replay, duplicate assignment, and
  stake/capacity overcommitment.
- Keep local operator commands (`scripts/bootstrap.py`) separate from public HTTP routes.
