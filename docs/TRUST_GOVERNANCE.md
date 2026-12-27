# Trust, Slashing, and Operator Governance

Phase 4 establishes verifiable peer reputation via receipt-backed EigenTrust-lite,
atomic collateral slashing with accountable lifecycle transitions, authenticated
operator emergency controls, and deterministic historical trace replay.

## EigenTrust-lite & Sybil defense flow

```mermaid
flowchart TD
    Review["POST /api/v1/governance/reviews (Signed ReviewSubmission)"] --> SelfCheck{"reviewer == subject?"}
    SelfCheck -- Yes --> RejSelf["Weight = 0.0 (SELF_REVIEW)"]
    SelfCheck -- No --> RcptCheck{"Verified co-task Receipt exists?"}
    RcptCheck -- No --> RejUnver["Weight = 0.0 (UNVERIFIED_PAIR)"]
    RcptCheck -- Yes --> OwnerCheck{"Same owner_id?"}
    OwnerCheck -- Yes --> RejOwner["Apply penalty (SELF_CLUSTER_PENALTY)"]
    OwnerCheck -- No --> AcceptEdge["Record verified edge weight"]
    AcceptEdge --> Recompute["POST /api/v1/governance/recompute-trust"]
    Recompute --> PowerIter["Damped power iteration (alpha = 0.85, max 200 iters, NaN/Inf guards)"]
    PowerIter --> Persist["Update Agent.reputation, insert ReputationHistory, append TRUST_RECOMPUTED"]
```

## Slashing, kill switch, and network freeze

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: Registered
    ACTIVE --> PROBATION: MINOR slash (defects >= 1, concurrency = 1)
    PROBATION --> QUARANTINED: Repeat or MAJOR slash (leases revoked)
    ACTIVE --> QUARANTINED: MAJOR slash (leases revoked)
    ACTIVE --> REVOKED: CRITICAL slash or kill switch (epoch += 1, bids cancelled)
    PROBATION --> REVOKED: CRITICAL slash or kill switch (epoch += 1, bids cancelled)
    QUARANTINED --> REVOKED: CRITICAL slash or kill switch (epoch += 1, bids cancelled)
```

- **Collateral Invariant**: Both database `CheckConstraint`s and `backend/services/slashing.py` enforce `0 <= stake_locked <= stake_total` across every lock, release, and slash. When slashing reduces `stake_total` below active `stake_locked`, excess locked collateral is released atomically via `STAKE_RELEASED` before applying `STAKE_SLASHED`.
- **Operator Authentication (`aegismesh.operator.v1`)**: Operator principals enroll their Ed25519 public key via `scripts/bootstrap.py operator` (`operator_principals` table). No hardcoded secrets or agent envelopes can authorize `/governance/kill/{agent_id}`, `/governance/freeze-network`, `/governance/unfreeze-network`, `/governance/slash/{agent_id}`, or `/governance/recompute-trust`.
- **Network Freeze (`423 Locked`)**: When `network_governance.frozen` is `True`, all mutating non-governance HTTP `POST` routes return `423 network_frozen`, while read routes (`/health`, `/api/v1/ledger/verify`, `/api/v1/trace/{task_id}`, `/api/v1/trace/{task_id}/replay`, `/api/v1/governance/*` GETs) remain `200 OK`.
- **Trace Replay**: `GET /api/v1/trace/{task_id}/replay` validates the entire ledger chain from genesis, reconciles `TaskHistory` transitions, replays all `DiscoveryRun` snapshots, verifies all co-task `Receipt` proofs, and outputs a SHA-256 `replay_hash`.

