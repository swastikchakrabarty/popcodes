# Security and operating assumptions

The trusted computing base is the local OS account, system clock, local operator,
application process, and SQLite database directory. Untrusted clients may read public
metadata and submit arbitrary HTTP requests. Bind Uvicorn to loopback and use synthetic
data only.

## Operator enrollment, limits, and key custody

Each agent generates an Ed25519 key pair locally via `backend.core.crypto.generate_key()`
and never sends its private key to the server. The operator approves `(owner_id,
agent_id, public_key_ed25519, scopes)` through `scripts/bootstrap.py`:

```bash
.venv/bin/python -m scripts.bootstrap enroll \
  --owner owner_scout_01 --agent scout_01 --public-key "$PUBLIC_KEY" \
  --scope agent:heartbeat --scope submit:bid --scope read:contract --scope emit:claims
```

Server-controlled operational limits (`maximum_concurrency`, `draining`, `stake_total`)
are set exclusively via the trusted local CLI:

```bash
.venv/bin/python -m scripts.bootstrap limits \
  --agent scout_01 --maximum 2 --stake 500 --no-draining
```

Trusted operator governance principals for Phase 4 (`kill`, `freeze-network`,
`unfreeze-network`, `slash`, `recompute-trust`) are enrolled separately in
`operator_principals` and must authenticate with dedicated `aegismesh.operator.v1`
Ed25519 envelopes:

```bash
.venv/bin/python -m scripts.bootstrap operator \
  --operator operator_01 --public-key "$OPERATOR_PUBLIC_KEY"
```

`configure()` refuses to lower `stake_total` below `stake_locked`, guaranteeing active
collateral reservations cannot be withdrawn while assigned. To revoke a single scope
lease or permanently disable an agent key:

```bash
.venv/bin/python -m scripts.bootstrap revoke --agent scout_01 --scope emit:claims
.venv/bin/python -m scripts.bootstrap revoke --agent scout_01 --key
```

No HTTP endpoint accepts client-supplied reputation, stake totals, effective trust,
lifecycle status, maximum concurrency, or lease lifetimes.

## Signature and JSON contract

- **Keys and signatures**: Canonical standard padded Base64 for 32-byte raw Ed25519
  public keys and 64-byte signatures. PyNaCl validates curve point validity before
  cryptography loads a key.
- **Canonical JSON**: UTF-8 JSON with sorted keys, minimal separators, integers in
  `[-(2^53-1), 2^53-1]`, nesting depth `<= 32`, rejecting floats, NaN/Infinity,
  duplicate object keys, and invalid Unicode surrogates.
- **Signed digests**: SHA-256 over canonical JSON bytes, signing the 32 raw digest bytes.
  Every signed `TaskSpec` binds `task_id`, `creator_agent_id`, and canonical `Terms` into
  `specification_hash`; every signed `Offer` binds `task_specification_hash` and
  `capability_schema_hash`; every signed `Acceptance` binds `specification_hash`,
  `discovery_id`, `decision_hash`, `bid_id`, `signature_reference`, `selected_agent`,
  and `stake_offered`.

## Authorization, replay, and marketplace invariants

- **Lifecycle vs availability**: Lifecycle (`ACTIVE`, `PROBATION`, `QUARANTINED`,
  `REVOKED`) is orthogonal to presence (`ONLINE`, `BUSY`, `OFFLINE`, `DRAINING`).
  - `ACTIVE` agents may execute any leased action.
  - `PROBATION` agents may authenticate only for `heartbeat`, `submit_bid`, and
    `withdraw_bid`, with concurrency capped at `probation_concurrency` (default `1`),
    and remain blocked from `/api/v1/actions`.
  - `QUARANTINED` and `REVOKED` agents fail closed (`403 inactive_agent`) and are
    excluded in discovery (`AGENT_QUARANTINED`, `AGENT_REVOKED`).
- **Server-controlled timestamps**: Heartbeat `received_at`, task timestamps,
  discovery `evaluation_timestamp`, and lazy expirations always use the server clock
  (`app.state.clock`), never client `body.timestamp_ms`.
- **Savepoint isolation**: Inside `signed_action()`, authenticated business rejections
  (such as `RejectedOffer` on a bid) roll back tentative state mutations via savepoint,
  optionally persist `Bid(status="REJECTED")` and `BID_REJECTED`, and leave
  `last_accepted_nonce` untouched.
- **Owner diversity**: A task creator cannot bid on its own task (`OWNER_CONFLICT`),
  and any other agent sharing `owner_id` with the creator is rejected from both bidding
  and discovery.
- **Atomic reservations & revalidation**: Assignment re-verifies the discovery evidence,
  fresh worker snapshot, offer signature, stake balance, and concurrency inside a single
  `BEGIN IMMEDIATE` transaction before locking stake and capacity.

## Audit trail and limitations

All Phase 2–4 events (`EXECUTION_STARTED`, `CLAIM_SET_RECORDED`, `VERDICT_SET_RECORDED`,
`CONTRADICTION_RETRY_TRIGGERED`, `BACKUP_AGENT_ESCALATED`, `RECEIPT_MINTED`,
`EXECUTION_COMPLETED`, `EXECUTION_FAILED`, `TRUST_RECOMPUTED`, `STAKE_SLASHED`,
`STAKE_RELEASED`, `AGENT_PROBATED`, `AGENT_QUARANTINED`, `AGENT_KILLED`,
`NETWORK_FROZEN`, `NETWORK_UNFROZEN`) share the Phase 1 hash-chained `events` table.
Private keys, raw signatures, task descriptions, and raw contract texts are excluded
from ledger metadata.

During an active governance incident freeze (`NETWORK_FROZEN`), mutation endpoints fail
closed with `423 network_frozen`, whereas `/health`, `/api/v1/ledger/verify`,
`/api/v1/governance/status`, `/api/v1/trace/{task_id}`, and
`/api/v1/trace/{task_id}/replay` remain readable for forensic audit and replay.

Because SQLite has no external witness, host filesystem compromise could roll back or
rewrite the local file; external checkpointing of `ledger/head` remains an operational
responsibility. Metadata reads on loopback are unauthenticated in this prototype.

## Phase 6 adversarial validation, canary quarantine & demo reset hygiene

- **Isolated Attack Suite**: `scripts/run_attacks.py` (`make security-suite`) verifies
  invalid Ed25519 keys/epochs (`401`), concurrent nonce replay (`[200, 409...]`),
  privilege/scope mismatches (`403`), expired leases (`403`), `PROBATION` concurrency
  limit (`1`), unverified Sybil reviews (`UNVERIFIED_PAIR = 0 bp`), fabricated span /
  verdict rejections (`409`), canary trap quarantines (`QUARANTINED` + backup failover),
  and the documented distinct-owner micro-task honest bypass (`artifacts/report.md`).
- **Guarded Demo Reset**: `scripts/reset_demo.py` refuses any database path that does not
  contain `demo` in its filename or reside in a `demo/` directory, preventing accidental
  loss of user databases.
- **Container & Credential Hygiene**: `Dockerfile` and `Dockerfile.frontend` run as
  unprivileged `aegismesh` and `nextjs` users with loopback host bindings (`127.0.0.1`)
  in `docker-compose.yml` and zero baked keys, `.env`, or `.db` assets.
