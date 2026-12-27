# Deterministic Ranking Model

AegisMesh Phase 2 ranks eligible candidates exclusively with integer basis-point arithmetic (`0` to `10000`, where `10000 = 100.00%`) in `backend/core/ranking.py`. Floating-point scores are never compared during candidate ordering.

## Weight configuration

Weights are validated by `backend/config.py:Weights` (`extra="forbid"`, `strict=True`). Each weight is an integer in `[0, 100]` and their sum must equal `100`:

| Component | Default weight | Config key (`AEGIS_RANKING_WEIGHTS`) |
| --- | --- | --- |
| Capability compatibility | `35` (35%) | `capability_fit` |
| Effective trust | `25` (25%) | `effective_trust` |
| Available capacity | `15` (15%) | `available_capacity` |
| Stake sufficiency | `15` (15%) | `stake_sufficiency` |
| Historical reliability | `10` (10%) | `historical_reliability` |

## Component formulas and boundaries

Every component in `Breakdown` is normalized to `[0, 10000]` using floor integer division (`//`):

1. **`capability_fit`**

   $$\text{capability\_fit} = \left\lfloor \frac{\text{matched} \times 10000}{\lvert \text{required\_capabilities} \rvert} \right\rfloor$$

   where `matched` counts entries in `task.required_capabilities` whose stored `[input_schema_hash, output_schema_hash]` exactly matches the task's schema pair. Eligible candidates always have `10000`; rejected candidates retain partial diagnostic scores.

2. **`effective_trust`**

   Reputation stored as `[0.0, 1.0]` on `Agent.reputation` is converted deterministically via `Decimal(str(value)) * 10000` (`reputation_points()`), avoiding binary float truncation (for example `0.29 -> 2900`). In Phase 2, `ProvisionalTrust` implements the `TrustPolicy` protocol:

   $$\text{effective\_trust} = \text{reputation\_points}(\text{agent.reputation}) \in [0, 10000]$$

   Phase 4 replaces `ProvisionalTrust` with receipt-backed EigenTrust-lite propagation behind the same `TrustPolicy` interface.

3. **`available_capacity`**

   $$\text{available\_capacity} = \left\lfloor \frac{\text{free\_slots} \times 10000}{\max(\text{maximum\_concurrency}, 1)} \right\rfloor$$

   where `free_slots = max(0, maximum_concurrency - active_tasks)` and `maximum_concurrency` is capped at `config.probation_concurrency` (default `1`) when `agent.status == "PROBATION"`. Zero-capacity agents safely score `0`.

4. **`stake_sufficiency`**

   Let $\text{stake} = \min(\text{bid.stake\_offered}, \text{agent.available\_stake})$ when a bid exists, or `0` otherwise.
   - If `task.minimum_stake == 0`: $\text{stake\_sufficiency} = 10000$
   - If `task.minimum_stake > 0`:

   $$\text{stake\_sufficiency} = \min\left(10000,\ \left\lfloor \frac{\text{stake} \times 5000}{\text{task.minimum\_stake}} \right\rfloor\right)$$

   Meeting the minimum stake earns `5000` bp (50%). Offering twice the minimum stake or more caps at `10000` bp so extreme stake balances cannot dominate trust or capability fit.

5. **`historical_reliability`**

   Phase 2 uses the `ProvisionalTrust` neutral prior `5000` bp (`50.00%`) for all agents, including newly registered agents with `reputation = 0`, until Phase 3/4 verified co-task receipts are introduced.

## Weighted total and tie-breaking

The final integer score is:

$$\text{score} = \left\lfloor \frac{\sum_{k} \text{parts}_k \times \text{weights}_k}{100} \right\rfloor \in [0, 10000]$$

Hard eligibility failures (`backend/core/eligibility.py:reasons`) are evaluated before ranking and receive `score = None`. High stake or high reputation can never override a missing scope, expired lease, offline heartbeat, quarantine, or revocation.

Eligible candidates are sorted by `backend/core/ranking.py:order`:

1. Higher `score` (`-score`)
2. Higher `effective_trust` (`-components.effective_trust`)
3. Higher `capability_fit` (`-components.capability_fit`)
4. Lower active `workload` (`workload`)
5. Lexicographically smaller `agent_id` (`agent_id`)

Because `evaluate()` first sorts incoming candidates by `agent_id` and hashes the sorted snapshot, shuffling input candidates produces identical rankings, scores, and `decision_hash` values.

