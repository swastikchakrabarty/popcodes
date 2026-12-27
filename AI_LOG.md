# AI-assisted engineering decisions

This log records design choices, alternatives and evidence for the Phase 1 implementation.
The scope was limited to identity, action admission and auditability.

| Decision | Alternative considered | Rationale and verification |
| --- | --- | --- |
| Pin local approval to owner, agent, key and scope ceiling | Approve any key claiming an owner ID | Prevents impersonation by guessing a public identifier. Covered by `test_ownership_required` and `test_operator_cli_and_partial_grant`. |
| Sign canonical SHA-256 digest bytes with a mandatory purpose or protocol | Sign a framework-generated JSON response or hexadecimal text | Stable across object ordering and binds message purpose. Checked independently in `test_wire_signature_uses_digest_bytes` and `test_statement_binding`. |
| Validate the public point with PyNaCl before cryptography verification | Accept any correctly sized Base64 value | Rejects invalid points at enrollment and on use. See `test_invalid_public_keys`. |
| Reject duplicate JSON keys, floats and oversized values | Accept implementation-dependent JSON coercion | Keeps payload hashes reproducible. See `test_json_boundaries`, `test_strict_schema` and `test_nested_payload_hash`. |
| Take the SQLite writer lock before reading mutable state | In-process lock or read then write | Supports independent clients and connections to the same file. See `test_concurrent_independent_engines` and `test_concurrent_append`. |
| Commit rejection events without advancing the nonce | Roll back every rejected event or penalize a claimed ID | Keeps an audit trail without allowing impersonated penalties. See `test_rejections_do_not_consume_nonce` and `test_unauthenticated_event_has_no_actor`. |
| Keep events and state in one transaction with append-only triggers | Separate log file | Prevents a partial commit if event persistence fails. See `test_atomic_admission_failure`, `test_registration_atomicity` and `test_append_only`. |
| Use temporary databases and fresh agent keys | Shared seeded database or checked-in test keys | Avoids resetting local data. Verified through repeated demo runs and `test_distinct_keys_have_independent_nonces_and_scopes`. |
| Use HTTPX ASGI transport and a Uvicorn HTTP/1.1 memory transport in tests | Require a listening socket for every test | Enables deterministic offline checks. See `test_uvicorn_http11`. CI also attempts loopback HTTP. |

## Execution constraints

No remote checkout was accessible. A local branch was initialized with the requested
origin and no changes to GitHub. The backend ran with cached dependencies. A separate
local line measurement and Pyright check provided additional evidence while the
Ruff, Mypy, pytest-cov, live loopback and remote CI gates remained open. See
[Phase 1 verification](docs/PHASE_1_REPORT.md) for details before publishing.
