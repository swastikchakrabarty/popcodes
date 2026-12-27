# AegisMesh roadmap

Check a box only after inspecting the corresponding evidence. Each phase depends on the
preceding gates and explicit authorization to start.

## Phase 1 — Foundation and cryptographic identity

**Dependencies** Python 3.12+, SQLite, an isolated environment, the existing `popcodes`
remote, and permission to run its CI. No model or paid service is required.

- [x] Establish the Python package layout, configuration, pinned dependencies and local commands.
- [x] Migrate SQLite, enable WAL and foreign keys, constrain stake and reputation, and test rollback.
- [x] Bind a local operator approval to an owner, key, identity and scope ceiling.
- [x] Issue expiring single-use challenges, verify Ed25519 proofs and grant only approved leases.
- [x] Implement versioned canonical envelopes, time bounds and transactional persistent nonces.
- [x] Deny unknown actions, privileged scopes, stale epochs, inactive identities and invalid leases.
- [x] Append hash-linked events, enforce append-only writes, paginate and verify traces.
- [x] Implement both health routes, all v1 endpoints, request IDs and OpenAPI.
- [x] Test independent concurrent submissions, database restarts, tampering and failure rollback.
- [x] Demonstrate three isolated client keys, one accepted submission and five rejection cases.
- [x] Define the CI matrix, migration checks, quality gates and server smoke tests.
- [x] Confirm the full development install, Ruff, Mypy and at least 90% backend pytest-cov coverage.
- [x] Verify a live loopback server and confirm the pushed commit and green GitHub Actions run.

**Acceptance** All boxes above must be checked. Ten identical submissions must produce one
acceptance. Rejections preserve the legitimate nonce. Verification must locate a corrupted
sequence. See [the Phase 1 report](docs/PHASE_1_REPORT.md).

## Phase 2 — Agent registry and autonomous discovery

**Dependencies** Accepted Phase 1, agreed `TaskSpec` and `Offer` schemas, server-clock
liveness bounds, and deterministic integer basis-point ranking weights.

- [x] Specify versioned task specifications with schema hashes, owner policies and deadlines.
- [x] Index agent search by capability, schema compatibility, lifecycle and availability.
- [x] Authenticate heartbeats, expire stale availability and track assigned load.
- [x] Validate signed bids against task IDs, lease scope and submission deadlines.
- [x] Filter by trust thresholds, minimum free stake and owner constraints.
- [x] Rank eligible bids with documented integer weights, load balancing and stable tie breaks.
- [x] Return ranked alternatives and machine-readable rejection reasons for every filtered bid.

**Acceptance** Reordering the same bids yields the same ranking. Stale heartbeats and expired
bids never win. A fixture with no eligible agent explains every exclusion and selects nobody.
See [the Phase 2 report](docs/PHASE_2_REPORT.md).

## Phase 3 — Multi-agent contract auditing

**Dependencies** Phase 2 selection, typed artifact schemas, source-text encoding rules and
deterministic risk policies agreed before running an audit.

- [x] Run independent Scout, Verifier and Synthesizer participants with separate credentials.
- [x] Have Scout extract obligations, indemnity language and termination triggers with verbatim
      evidence and exact character start and end offsets.
- [x] Have Verifier check schemas, quotes, offsets, source equality and policy outcomes.
      Challenge every unsupported assertion.
- [x] Have Synthesizer consume verified material only, cite signed receipts in a structured
      memorandum and emit `INSUFFICIENT_EVIDENCE` when required.
- [x] Execute a typed DAG, sign every handoff and record co-task receipts.
- [x] Bound contradiction retries to one and select a ranked backup when necessary.
- [x] Provide a deterministic offline adapter and optional Ollama integration.

**Acceptance** A synthetic fixture reproduces the expected memorandum offline. A changed
quote fails verification, no unverified claim enters a memo and the retry limit is observable.
See [the Phase 3 report](docs/PHASE_3_REPORT.md).

## Phase 4 — Trust, reputation and governance

**Dependencies** Verified co-task receipts, signed traces and a reviewed local operator model.

- [x] Require receipts for the review graph, propagate EigenTrust-lite scores and retain history.
- [x] Enforce independent owner diversity checks and exclude self-reviews.
- [x] Lock and release stake atomically with configurable penalties and defect tracking.
- [x] Define accountable transitions for probation, quarantine and agent revocation.
- [x] Authenticate human operators and implement a kill switch plus network freeze and unfreeze.
- [x] Replay historical traces against the rules in force at execution time.

**Acceptance** Unbacked reviews have zero effect. Accounting reconciles under concurrency.
An operator can freeze new work, inspect the trace and resume safely. Replay explains each change.
See [the Phase 4 report](docs/PHASE_4_REPORT.md).

## Phase 5 — Interactive control room

**Dependencies** Phase 4 governance, bounded event streams and stable, authorized read models.

- [x] Build a responsive Next.js and TypeScript application with Tailwind CSS.
- [x] Show network overview, registry, identity cards and a capability explorer.
- [x] Visualize discovery auctions, the live execution DAG and the trust graph using React Flow.
- [x] Connect contract submission, the risk memorandum, stake ledger and historical task replay.
- [x] Use Recharts for measured quantities and SSE or WebSockets for the security event feed.
- [x] Protect human governance controls and display failures, loading and empty states.
- [x] Review the high-contrast dark theme, typography, keyboard support and purposeful motion.

**Acceptance** Every data point traces to a backend response. The interface survives dropped
connections, supports narrow screens and respects authorization and reduced-motion preferences.
See [the Phase 5 report](docs/PHASE_5_REPORT.md).

## Phase 6 — Validation and hackathon submission

**Dependencies** An integrated offline build, reviewed synthetic fixtures and an isolated test network.

- [x] Exercise invalid identities, replay, unauthorized permissions, unverified reviews,
      fabricated evidence and canary validation in defensive scenarios.
- [x] Publish measured performance benchmarks and JSON and Markdown reports with limitations.
- [x] Finalize architecture, API and Docker deployment documentation.
- [x] Rehearse the offline demonstration with a reset restricted to demo data.
- [x] Prepare the final presentation and a timed judge demonstration script.

**Acceptance** A fresh isolated installation completes the documented scenario twice,
produces consistent verdicts, preserves ordinary data and links every claim to evidence.
See [the Phase 6 report](docs/PHASE_6_REPORT.md).
