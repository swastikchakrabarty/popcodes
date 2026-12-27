# SQLite storage

Run `make migrate` from the repository root. Alembic revision `0001` defines the schema
independently of the ORM. Use `.venv/bin/python -m alembic current` and
`.venv/bin/python -m alembic check` to inspect it. Tests upgrade, downgrade to the empty
schema and upgrade a disposable file again. Downgrading to base destroys data.

| Table | Key and invariants |
| --- | --- |
| enrollments | Agent ID and unique public key. Owner ID is indexed. Approved scopes are canonical JSON. |
| registration_challenges | Random 32-byte challenge in hex, signed statement digest, indexed expiry and optional consumption time. |
| agents | Enrolled agent ID, owner ID, name, unique key, positive epoch, lifecycle state, creation, update and revocation times. Nonces start at zero. |
| capabilities | Capability ID, agent FK, scope name, input and output schema hashes and creation time. One declaration per agent and scope. |
| capability_leases | Lease ID, agent FK, scope, key epoch, issue, expiry and revocation times. Unique per agent, scope and epoch in v1. |
| tasks | Reserved task ID, type, indexed status, creator FK, specification digest and timestamps. |
| receipts | Reserved receipt ID, task FK, both participant FKs, artifact and verdict hashes, unique ledger sequence FK and creation time. |
| events | Sequence PK, type, nullable actor and task, previous and payload hashes, unique event hash, canonical metadata and time. |

Timestamps use integer UTC Unix milliseconds. Stake is integral and respects
`0 <= stake_locked <= stake_total`. Reputation is in [0, 1]. Both start at zero.
Tasks and receipts have schema only. Event task IDs are correlation values so an admitted
action does not require an invented task row. Null actors identify local enrollment or
unattributed authentication failures. Type, actor and task indexes support inspection.

## Transactions and operation

The connection hook enables foreign keys, recursive triggers, WAL and FULL synchronization.
Explicit read transactions see a snapshot. Every mutating service takes a SQLite
`BEGIN IMMEDIATE` writer lock before reading mutable state. Concurrent clients wait up
to the configured timeout. A storage failure aborts the transaction, including any
pending nonce update. A lost response can still mean a committed action. Check the trace
and current nonce before deciding whether to submit new work.

Registration commits challenge use, identity, capabilities, leases and events together.
Action rejection commits audit records only. Triggers reject UPDATE, DELETE, sequence
gaps and replacement collisions on events. Verification recomputes each link in order
and reports the first missing or malformed sequence.

The default file is `data/aegismesh.sqlite3`. New files use owner-only permissions on
POSIX. Secure the directory, WAL and shared-memory files together. Use SQLite's online
backup interface or stop writers and checkpoint before copying. Restoring an older
database also restores older nonces and requires operator reconciliation. Never put
the database on a shared network filesystem. There is no automatic event retention
or challenge cleanup in this phase.
