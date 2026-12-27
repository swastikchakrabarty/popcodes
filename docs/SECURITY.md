# Security and operating assumptions

The trusted base is the local OS account, clock, operator, application code and database
directory. Untrusted clients may read public metadata and send hostile inputs. Bind to
loopback and use only synthetic, non-sensitive data. Separate users on a shared host
may still reach loopback.

## Operator enrollment and key custody

The operator authenticates each owner outside the application and checks the binding
between owner, agent ID and the exact public key via a trusted channel. The agent generates
a fresh key with `backend.core.crypto.generate_key()` and supplies only the result of
`public_key(key)`. The agent alone must protect and persist its private key in its own
secure storage. The server has no private-key recovery path.

After `make migrate`, run this in the trusted checkout with `PUBLIC_KEY` set to the
agent's canonical Base64 **public** key.

```bash
.venv/bin/python -m scripts.bootstrap enroll \
  --owner owner_scout_01 --agent scout_01 --public-key "$PUBLIC_KEY" \
  --scope read:contract --scope emit:claims
```

This grants permission to register that exact tuple. A client may request a subset.
A different owner or substituted key cannot use the approval. Registration never
accepts a caller-supplied lease lifetime, privilege, balance or status. Duplicate
approvals fail without overwriting data.

To revoke one lease or permanently disable a registered key, choose the applicable
command after reviewing its effect.

```bash
.venv/bin/python -m scripts.bootstrap revoke --agent scout_01 --scope emit:claims
.venv/bin/python -m scripts.bootstrap revoke --agent scout_01 --key
```

Key revocation disables the agent and revokes every outstanding lease atomically.
Phase 1 checks epochs and initializes them to one. There is no renewal or key-rotation
API. Expired leases fail closed. Use a newly approved identity and key if replacement
is required. Operator access is enforced through the host filesystem. No default
credentials, demonstration allowlists or admin tokens exist.

## Signature contract

- Use standard padded Base64 for 32-byte raw Ed25519 public keys and 64-byte signatures.
  Decode strictly and require re-encoding equality. PyNaCl validates the public point
  before cryptography loads it. Keys use operating-system randomness.
- Use UTF-8 JSON with object keys sorted recursively in Unicode code point order,
  minimal separators, unescaped non-ASCII and standard Python JSON string escapes.
  Preserve array order and exact Unicode code points. Do not normalize text.
  Values are objects with unique string keys, arrays, strings, booleans, null and
  integers in [−(2⁵³−1), 2⁵³−1]. Reject floating point, invalid Unicode, duplicate keys
  and nesting deeper than 32. This is a versioned application profile.
- The digest is SHA-256 of these canonical bytes, represented in fields as 64 lowercase
  hexadecimal characters. Sign the **32 raw digest bytes** with Ed25519.
  The signature itself is outside the signed object.
- Registration signs the full returned statement, including purpose, identity, owner,
  key, name, capability hashes, expiration and fresh 256-bit challenge. Server storage
  binds each challenge to its original statement digest. A successful commit consumes it.
- An action signs the entire body, including protocol, exact action, scope, task,
  key epoch, nonce, timestamp and digest of the separate payload. The service recomputes
  that digest and verifies using only the registered key. Use different keys for different
  deployments. The protocol version does not identify a particular installation.

## Authorization and replay

Only ACTIVE agents with unrevoked keys can act. PROBATION, QUARANTINED and REVOKED
are blocked in this phase. The [action table](API.md) is exhaustive. The server checks
the declared scope against the required scope and a matching current-epoch lease
with `issued_at <= now < expires_at` and no revocation. All other pairs are denied,
including `admin:register`, `admin:revoke`, `admin:freeze`, `admin:unfreeze`,
`mint:receipt` and `net:egress`.

Each agent has one durable nonce across scopes. Serialize submissions or handle
out-of-order rejection. The timestamp must be within the configured window on either
side of server time, inclusive. Only a permitted action advances the nonce.
An authentication failure records a body hash and reason with no actor or task.
An authenticated permission failure records the actor and reason. Neither deducts
stake or changes reputation. Replay checks run inside the writer transaction.

## Evidence and limitations

Event hashes cover sequence, previous hash, event type, actor, optional task, payload
hash, structured metadata and UTC timestamp. The genesis definition and transaction
model appear in [Architecture](ARCHITECTURE.md). Event hashes commit to data without
storing raw action payloads, private keys or signatures. Keep original signed envelopes
on the client if independent signature evidence is needed later. Low-entropy data
may be recognizable from a digest.

Triggers stop ordinary update and delete operations. A privileged file owner can
replace, truncate, restore or rewrite the database and rebuild its chain. Detecting
those changes requires independently retained, authenticated checkpoints of sequence
and head hash. This implementation has no external witness.

The API governs admission only. Filesystem, process, model and network isolation,
operator web authentication, rate limiting, challenge retention policy, TLS and
encrypted backups require separate operational controls. Public metadata reads,
the unauthenticated challenge endpoint and full-chain verification make this service
unsuitable for direct Internet exposure.
