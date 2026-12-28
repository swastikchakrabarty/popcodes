"""Pure deterministic EigenTrust-lite reputation engine with receipt and owner-diversity checks."""

import math
from dataclasses import dataclass
from decimal import ROUND_DOWN, Decimal


@dataclass(frozen=True)
class TrustEdgeInput:
    edge_id: str
    reviewer_id: str
    subject_id: str
    rating_bp: int
    receipt_verified: bool


@dataclass(frozen=True)
class EvaluatedEdge:
    edge_id: str
    reviewer_id: str
    subject_id: str
    effective_weight: float
    effective_weight_bp: int
    verified: bool
    self_cluster_penalized: bool
    rejection_reason: str | None


@dataclass(frozen=True)
class TrustComputation:
    scores: dict[str, float]
    scores_bp: dict[str, int]
    iterations: int
    converged: bool
    evaluated_edges: list[EvaluatedEdge]
    verified_edge_count: int
    rejected_edge_count: int
    unverified_pair_count: int
    self_cluster_penalty_count: int
    agent_verified_counts: dict[str, int]
    agent_rejected_counts: dict[str, int]
    self_cluster_penalized_agents: set[str]


def _clamp_round_reputation(value: float) -> tuple[float, int]:
    if not math.isfinite(value) or value < 0.0:
        raise ValueError("Non-finite or negative trust value")
    bounded = min(1.0, max(0.0, value))
    bp = int(
        (Decimal(f"{bounded:.8f}") * Decimal(10000)).quantize(Decimal("1"), rounding=ROUND_DOWN)
    )
    bp = min(10000, max(0, bp))
    return bp / 10000.0, bp


def compute_eigentrust(
    agent_ids: list[str],
    owners: dict[str, str],
    statuses: dict[str, str],
    edges: list[TrustEdgeInput],
    *,
    seed_agents: list[str] | None = None,
    alpha: float = 0.85,
    max_iterations: int = 200,
    tolerance: float = 1e-9,
    same_owner_penalty_bp: int = 0,
) -> TrustComputation:
    """Compute bounded damped EigenTrust-lite scores over verified co-task review edges."""
    if not math.isfinite(alpha) or not 0.0 < alpha < 1.0:
        raise ValueError("Damping factor alpha must be in (0, 1)")
    nodes = sorted(set(agent_ids))
    idx = {aid: i for i, aid in enumerate(nodes)}
    n = len(nodes)

    evaluated: list[EvaluatedEdge] = []
    verified_counts = dict.fromkeys(nodes, 0)
    rejected_counts = dict.fromkeys(nodes, 0)
    penalized_agents: set[str] = set()
    unverified_pair_count = 0
    self_cluster_penalty_count = 0
    raw_matrix = [[0.0] * n for _ in range(n)]
    verified_nodes: set[str] = set()

    for edge in edges:
        if edge.reviewer_id not in idx or edge.subject_id not in idx:
            continue
        if edge.reviewer_id == edge.subject_id:
            rejected_counts[edge.subject_id] += 1
            evaluated.append(
                EvaluatedEdge(
                    edge_id=edge.edge_id,
                    reviewer_id=edge.reviewer_id,
                    subject_id=edge.subject_id,
                    effective_weight=0.0,
                    effective_weight_bp=0,
                    verified=False,
                    self_cluster_penalized=False,
                    rejection_reason="SELF_REVIEW",
                )
            )
            continue
        if not edge.receipt_verified:
            unverified_pair_count += 1
            rejected_counts[edge.subject_id] += 1
            evaluated.append(
                EvaluatedEdge(
                    edge_id=edge.edge_id,
                    reviewer_id=edge.reviewer_id,
                    subject_id=edge.subject_id,
                    effective_weight=0.0,
                    effective_weight_bp=0,
                    verified=False,
                    self_cluster_penalized=False,
                    rejection_reason="UNVERIFIED_PAIR",
                )
            )
            continue
        if statuses.get(edge.reviewer_id) in {"QUARANTINED", "REVOKED"} or statuses.get(
            edge.subject_id
        ) in {"QUARANTINED", "REVOKED"}:
            rejected_counts[edge.subject_id] += 1
            evaluated.append(
                EvaluatedEdge(
                    edge_id=edge.edge_id,
                    reviewer_id=edge.reviewer_id,
                    subject_id=edge.subject_id,
                    effective_weight=0.0,
                    effective_weight_bp=0,
                    verified=False,
                    self_cluster_penalized=False,
                    rejection_reason="INACTIVE_PARTICIPANT",
                )
            )
            continue

        base = max(0, min(10000, edge.rating_bp)) / 10000.0
        same_owner = owners.get(edge.reviewer_id) == owners.get(edge.subject_id)
        if same_owner:
            self_cluster_penalty_count += 1
            penalized_agents.add(edge.subject_id)
            penalized_agents.add(edge.reviewer_id)
            weight = base * (max(0, min(10000, same_owner_penalty_bp)) / 10000.0)
            weight_bp = int(round(weight * 10000))
            if weight > 0.0:
                verified_counts[edge.subject_id] += 1
                raw_matrix[idx[edge.reviewer_id]][idx[edge.subject_id]] += weight
                verified_nodes.add(edge.reviewer_id)
                verified_nodes.add(edge.subject_id)
            else:
                rejected_counts[edge.subject_id] += 1
            evaluated.append(
                EvaluatedEdge(
                    edge_id=edge.edge_id,
                    reviewer_id=edge.reviewer_id,
                    subject_id=edge.subject_id,
                    effective_weight=weight,
                    effective_weight_bp=weight_bp,
                    verified=weight > 0.0,
                    self_cluster_penalized=True,
                    rejection_reason="SELF_CLUSTER_PENALTY",
                )
            )
            continue

        verified_counts[edge.subject_id] += 1
        raw_matrix[idx[edge.reviewer_id]][idx[edge.subject_id]] += base
        if base > 0.0:
            verified_nodes.add(edge.reviewer_id)
            verified_nodes.add(edge.subject_id)
        evaluated.append(
            EvaluatedEdge(
                edge_id=edge.edge_id,
                reviewer_id=edge.reviewer_id,
                subject_id=edge.subject_id,
                effective_weight=base,
                effective_weight_bp=int(round(base * 10000)),
                verified=True,
                self_cluster_penalized=False,
                rejection_reason=None,
            )
        )

    verified_edge_count = sum(1 for e in evaluated if e.verified)
    rejected_edge_count = len(evaluated) - verified_edge_count

    if not verified_nodes or n == 0:
        return TrustComputation(
            scores=dict.fromkeys(nodes, 0.0),
            scores_bp=dict.fromkeys(nodes, 0),
            iterations=0,
            converged=True,
            evaluated_edges=evaluated,
            verified_edge_count=verified_edge_count,
            rejected_edge_count=rejected_edge_count,
            unverified_pair_count=unverified_pair_count,
            self_cluster_penalty_count=self_cluster_penalty_count,
            agent_verified_counts=verified_counts,
            agent_rejected_counts=rejected_counts,
            self_cluster_penalized_agents=penalized_agents,
        )

    # Seed prior only distributes across active verified/seed nodes so Sybils get 0.0.
    eligible_seeds = [
        aid
        for aid in (seed_agents or [])
        if aid in verified_nodes and statuses.get(aid) not in {"QUARANTINED", "REVOKED"}
    ]
    if not eligible_seeds and seed_agents is None:
        eligible_seeds = sorted(verified_nodes)
    prior = [0.0] * n
    seed_mass = 1.0 / len(eligible_seeds) if eligible_seeds else 0.0
    for aid in eligible_seeds:
        prior[idx[aid]] = seed_mass

    # Row-normalize; dangling verified nodes fall back to prior to preserve unit mass.
    c_matrix = [[0.0] * n for _ in range(n)]
    for i, aid in enumerate(nodes):
        row_sum = sum(raw_matrix[i])
        if row_sum > 0.0:
            c_matrix[i] = [val / row_sum for val in raw_matrix[i]]
        elif aid in verified_nodes:
            c_matrix[i] = list(prior)

    vec = list(prior)
    converged = False
    iterations = 0
    for step in range(1, max_iterations + 1):
        iterations = step
        next_vec = [0.0] * n
        for j in range(n):
            incoming = sum(c_matrix[i][j] * vec[i] for i in range(n))
            val = (1.0 - alpha) * prior[j] + alpha * incoming
            if not math.isfinite(val) or val < 0.0:
                raise ValueError("Non-finite trust computation result")
            next_vec[j] = val
        diff = sum(abs(next_vec[j] - vec[j]) for j in range(n))
        vec = next_vec
        if diff < tolerance:
            converged = True
            break

    max_score = max(vec) if vec else 0.0
    scores: dict[str, float] = {}
    scores_bp: dict[str, int] = {}
    for i, aid in enumerate(nodes):
        if (
            aid not in verified_nodes
            or max_score <= 0.0
            or statuses.get(aid) in {"QUARANTINED", "REVOKED"}
        ):
            scores[aid] = 0.0
            scores_bp[aid] = 0
            continue
        norm, bp = _clamp_round_reputation(vec[i] / max_score)
        scores[aid] = norm
        scores_bp[aid] = bp

    return TrustComputation(
        scores=scores,
        scores_bp=scores_bp,
        iterations=iterations,
        converged=converged,
        evaluated_edges=evaluated,
        verified_edge_count=verified_edge_count,
        rejected_edge_count=rejected_edge_count,
        unverified_pair_count=unverified_pair_count,
        self_cluster_penalty_count=self_cluster_penalty_count,
        agent_verified_counts=verified_counts,
        agent_rejected_counts=rejected_counts,
        self_cluster_penalized_agents=penalized_agents,
    )
