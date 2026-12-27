from backend.config import Weights
from backend.schemas.agents import Hash, Strict
from backend.schemas.market import Acceptance, BasisPoints, BidView, Listing, TaskSpec


class Candidate(Strict):
    profile: Listing
    key_epoch: int
    schemas: dict[str, list[str]]
    expired_scopes: list[str]
    stale_scopes: list[str]
    bid: BidView | None
    effective_trust: BasisPoints
    historical_reliability: BasisPoints


class Snapshot(Strict):
    task: TaskSpec
    creator_owner: str
    candidates: list[Candidate]
    weights: Weights
    evaluation_timestamp: int
    policy_version: str = "aegismesh.rank.v1"


class Breakdown(Strict):
    capability_fit: BasisPoints
    effective_trust: BasisPoints
    available_capacity: BasisPoints
    stake_sufficiency: BasisPoints
    historical_reliability: BasisPoints


class Evaluation(Strict):
    agent_id: str
    bid_id: str | None
    workload: int
    score: BasisPoints | None
    components: Breakdown
    rejection_reasons: list[str]


class Ranking(Strict):
    task_id: str
    selected_agent: str | None
    selected_score: int | None
    ranked_candidates: list[Evaluation]
    ranked_alternates: list[Evaluation]
    rejected_candidates: list[Evaluation]
    score_breakdowns: dict[str, Breakdown]
    rejection_reasons: dict[str, list[str]]
    evaluated_candidate_count: int
    eligible_candidate_count: int
    ranking_policy_version: str
    ranking_configuration_hash: Hash
    evaluation_timestamp: int
    snapshot_hash: Hash
    decision_hash: Hash


class Discovery(Ranking):
    discovery_id: str
    contract_terms: Acceptance | None


class Evidence(Strict):
    decision: Discovery
    snapshot: Snapshot
