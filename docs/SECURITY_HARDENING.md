# Post-QA security hardening

The integrated prototype was tested independently from its existing CI results. These changes address reproducible failures, not all conceivable attacks.

| Original finding | Current behavior |
| --- | --- |
| Scout used accurate quote to hide risk via false category, misleading summary, or selective omission | Known lexical flags evaluated directly from source quote regardless of supplied category; verified memo retains only verbatim evidence and deterministic interpretation; missing known source flags cause retry/refusal |
| Signed memo mutations passed even with altered evidence | Strict full typed memo equality, including complete evidence, participant identity, offsets, receipts, omissions, flags and summary; transactional rejection |
| Autonomous teammate discovery required explicit partner IDs | `GET /api/v1/tasks/{id}/team` ranks eligible independent Verifier/Synthesizer pairs by trust and available capacity, rejects no eligible pair, and the signed demo obtains partner IDs from that network plan; execution revalidates and records the plan |
| Offline or same-owner participants could complete tasks | Check liveness, capacity, valid leases and independent ownership across audit roles; previous Scout reservation is counted correctly |
| Identical reviews boosted credit; unsigned receipts granted credit | Signed receipts required, reviewed task stake at least 100 units, duplicate verified review rejected, old duplicates excluded by recomputation |
| One-unit distinct-owner micro-task trust farming | Built-in attack regression now checks zero scores. Explicit trusted seed list cannot silently bootstrap disconnected agents. Higher-stake collusion remains possible; further trust weight and diversity work is out of scope |
| Signed bad work had no consequence | Once per attributable participant/task, verified failed evidence reduces reputation by 1000 bp and forfeits up to configured minor penalty from free collateral, records defect and history; recomputation cannot restore the penalty without explicit rehabilitation |
| Task exceeded time budget and freeze waited for execution to finish | Monotonic task deadline, bounded pure adapter worker, authenticated freeze intent and cooperative cancellation at publication boundary; partial stage artifacts rolled back, task marked FAILED. Freeze and completion are linearized |

## How to verify

```bash
make verify-phase4
make test-phase6 security-suite bench-phase6 reset-demo
make test-ui build-ui
```

The new regression cases cover legitimate signed work, nine altered memo fields, offline verifier, same-owner roles, bad work reputation/stake changes, duplicate signed review, unsigned review zero credit, absent trust anchors, execution timeout, authenticated in-flight freeze and rejected unauthorized freeze. Review `scripts/run_attacks.py` and the phase 3/4 tests for runnable synthetic scenarios.

## Honest limits

This is a single-process local prototype. A cancelled pure adapter computation can continue until its own bounded timeout, but its outputs cannot commit to the network. Multi-process distributed cancellation, higher-stake multi-owner collusion, external notarization of ledger heads, and independent external live LLM/container/browser verification remain outside this patch. Lexical policy rules are not complete legal-semantic verification; unknown and ambiguous legal risks remain outside the deterministic prototype. Operator-signed kill and freeze paths govern local writes; no real contacts, money or public posting are used by the synthetic demos.
