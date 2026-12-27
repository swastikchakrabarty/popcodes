# AegisMesh contributor instructions

Current scope is **Phase 1 only**. Read `PHASES.md` and `docs/PHASE_1_REPORT.md`
before editing. Leave discovery, real tasks, receipts, scoring, agent execution and
UI work for separately authorized phases. Tasks and receipts currently have schema only.

## Workflow

1. Inspect `git status --short --branch`, remotes and local edits. Preserve the user's work.
   The expected GitHub repository is `swastikchakrabarty/popcodes`. Verify access and
   remote history before integration. The initial local branch was prepared without
   an accessible remote. Never force-push, reset away work or create another GitHub repository.
2. Work from the repository root in `.venv` with Python 3.12+. Run `make install`
   and `make migrate` as needed. Keep pins compatible with both CI versions.
3. Use `make test` and `make demo` during changes. Run `make format`, inspect the diff,
   then run `make verify`. Report blocked checks accurately. Review the staged diff,
   secrets and ignored artifacts before a requested commit.
4. Keep design decisions, roadmap checkboxes, HTTP examples and limitations current.

## Code and security

- Keep API routes thin. Define strict wire types in `backend/schemas`, protocol rules
  in `backend/core`, transactions in `backend/services` and storage in `backend/database`.
- Use type annotations, explicit imports, Ruff at 100 columns and strict Mypy for backend
  and scripts. Cover new rejection paths and transactional effects with meaningful tests.
- Use the app factory `backend.app:create_app`. Start it through `make dev`.
  Never initialize a database with ORM create-all. Add a reviewed Alembic revision for
  changes to an existing schema. Run upgrade, downgrade and drift checks on disposable data.
- Preserve the signed wire format and genesis hash. Introduce an explicit new protocol
  version for incompatible changes. Verify exact key epochs and active leases. Every
  state-changing operation needs a writer transaction before reading mutable state.
- Keep private keys client-side. Do not log raw action bodies, secrets or signatures.
  Never infer an authenticated actor from a failed request. Never commit a database,
  environment file, private credential, cache or virtual environment.
- Test and demo databases must be isolated. Maintain concurrency tests with independent
  connections and assert exactly one acceptance per nonce. Keep a 90% backend coverage gate.
- SQLite does not provide independent history attestation. Document any new trust boundary.
  Keep the local operator CLI separate from all public endpoints.
