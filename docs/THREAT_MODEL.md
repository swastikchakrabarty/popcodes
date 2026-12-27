# Phase 1 threat model

Protect the owner-to-key binding, scope grants, accepted nonces and ordering of audit
events. Each client, including a registered one, can submit arbitrary JSON. The operator
and local persistence layer must be trustworthy.

| Threat | Current control | Residual exposure |
| --- | --- | --- |
| Another user claims an owner ID | Out-of-band approval of the exact agent and key, signed challenge | Operator misidentification |
| Stolen or stale registration statement | Bound single-use challenge and short expiry | An observer can relay an unchanged valid submission first |
| Forged or edited envelope | Strict keys, signature, version, digest and timestamp | Stolen private key can act until disabled |
| Two submissions race | Writer lock and atomic nonce and event commit | Higher nonce can arrive first |
| Scope escalation | Explicit mapping, approved subset and live leases | Authorized payloads may still contain false claims |
| False accusations | Anonymous authentication rejections, no automatic penalties | Attackers can fill the event log |
| Lost or altered history | Triggers, continuous sequence and genesis verification | Filesystem control allows rollback or wholesale replacement |
| Sensitive data disclosure | Bounded requests, fixed errors, digests and selected metadata | IDs and timing are public, small payloads may be guessed |
| Resource exhaustion | Size and depth limits, bounded pages and lock timeout | No rate quotas or challenge pruning, verification scans the chain |

## Operational response

1. Stop accepting requests if the host, clock or database appears compromised.
2. Preserve a consistent backup, including pending WAL changes. Retain client evidence
   separately from the affected machine.
3. Compare the first invalid event and head against any independently held checkpoints.
   Treat a successful internal verification alone as insufficient after host compromise.
4. Revoke affected keys through the trusted local CLI. Reconcile restored nonce state
   and securely enroll replacements before resuming service.

See [Security](SECURITY.md) for the trust model and [the integration tests](../tests/integration)
for controlled failure cases. No test targets a remote service.
